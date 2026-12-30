// google-iap-notifications — Google Play Real-Time Developer Notifications (RTDN) webhook for RESTOS.
// Receives Cloud Pub/Sub push POST messages, optionally verifies purchase state via Google Play Developer API v2
// when GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is configured, updates public.user_subscriptions & public.subscriptions,
// and logs every notification to public.iap_webhook_events (idempotent by Pub/Sub messageId).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { shouldApplyStoreLifecycleEvent } from '../_shared/storeSubscriptionMatch.ts'

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const DEFAULT_PACKAGE_NAME = 'com.restora1.app'

type Plan = 'basic' | 'pro' | 'premium'

function getPlanLimits(plan: Plan | 'free') {
  switch (plan) {
    case 'premium': return { products_limit: -1, invoices_limit: -1, scans_limit: -1 }
    case 'pro': return { products_limit: 800, invoices_limit: 50, scans_limit: 50 }
    case 'basic': return { products_limit: 300, invoices_limit: 20, scans_limit: 20 }
    case 'free':
    default: return { products_limit: 150, invoices_limit: 10, scans_limit: 10 }
  }
}

const PRODUCT_TO_PLAN: Record<string, Plan> = {
  TWIAP233: 'basic',
  TWIAP18: 'pro',
  TWIAP458: 'premium',
  restos_basic_monthly: 'basic',
  restos_pro_monthly: 'pro',
  restos_premium_monthly: 'premium',
}

function resolvePlan(productId: string | undefined | null): Plan | null {
  const raw = (productId || '').trim()
  if (!raw) return null
  const base = raw.split(':')[0]
  if (PRODUCT_TO_PLAN[raw]) return PRODUCT_TO_PLAN[raw]
  if (PRODUCT_TO_PLAN[base]) return PRODUCT_TO_PLAN[base]
  try {
    const envRaw = Deno.env.get('GOOGLE_PRODUCT_MAP')
    if (envRaw) {
      const m = JSON.parse(envRaw) as Record<string, string>
      const hit = (m[raw] || m[base] || '').toLowerCase()
      if (hit === 'basic' || hit === 'pro' || hit === 'premium') return hit
    }
  } catch { /* ignore */ }
  const lower = raw.toLowerCase()
  if (lower.includes('premium')) return 'premium'
  if (/(^|[^a-z])pro([^a-z]|$)/.test(lower)) return 'pro'
  if (lower.includes('basic')) return 'basic'
  return null
}

const GOOGLE_NOTIFICATION_NAMES: Record<number, string> = {
  1: 'SUBSCRIPTION_RECOVERED',
  2: 'SUBSCRIPTION_RENEWED',
  3: 'SUBSCRIPTION_CANCELED',
  4: 'SUBSCRIPTION_PURCHASED',
  5: 'SUBSCRIPTION_ON_HOLD',
  6: 'SUBSCRIPTION_IN_GRACE_PERIOD',
  7: 'SUBSCRIPTION_RESTARTED',
  8: 'SUBSCRIPTION_PRICE_CHANGE_CONFIRMED',
  9: 'SUBSCRIPTION_DEFERRED',
  10: 'SUBSCRIPTION_PAUSED',
  11: 'SUBSCRIPTION_PAUSE_SCHEDULE_CHANGED',
  12: 'SUBSCRIPTION_REVOKED',
  13: 'SUBSCRIPTION_EXPIRED',
  20: 'SUBSCRIPTION_PENDING_PURCHASE_CANCELED',
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function b64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function pemToPkcs8Bytes(pem: string): Uint8Array {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  const bin = atob(clean)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

interface GoogleSubscriptionV2Info {
  subscriptionState?: string
  linkedPurchaseToken?: string
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string }
  lineItems?: Array<{
    productId?: string
    expiryTime?: string
    autoRenewingPlan?: { autoRenewEnabled?: boolean }
  }>
}

// Verifies subscription status directly against Google Play Developer API v2 when service account JSON is configured.
async function fetchGooglePlaySubscriptionV2(
  packageName: string,
  purchaseToken: string,
): Promise<{ configured: boolean; data: GoogleSubscriptionV2Info | null; error?: string }> {
  const saRaw = Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON')
  if (!saRaw) return { configured: false, data: null }

  let sa: { client_email?: string; private_key?: string; token_uri?: string }
  try {
    sa = JSON.parse(saRaw)
    if (!sa.client_email || !sa.private_key) throw new Error('missing_sa_fields')
  } catch (e) {
    return { configured: true, data: null, error: `invalid_service_account_json:${String(e)}` }
  }

  try {
    const nowSec = Math.floor(Date.now() / 1000)
    const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token'
    const header = b64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    const claimSet = b64UrlEncode(JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    }))
    const signingInput = `${header}.${claimSet}`
    const key = await crypto.subtle.importKey(
      'pkcs8',
      pemToPkcs8Bytes(sa.private_key),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const sigBuf = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      key,
      new TextEncoder().encode(signingInput),
    )
    const assertion = `${signingInput}.${b64UrlEncode(new Uint8Array(sigBuf))}`

    const tokenRes = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    })
    if (!tokenRes.ok) {
      return { configured: true, data: null, error: `oauth_token_http_${tokenRes.status}` }
    }
    const tokenJson = await tokenRes.json() as { access_token?: string }
    if (!tokenJson.access_token) {
      return { configured: true, data: null, error: 'oauth_missing_access_token' }
    }

    const apiUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`
    const apiRes = await fetch(apiUrl, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    })
    if (!apiRes.ok) {
      return { configured: true, data: null, error: `play_api_http_${apiRes.status}` }
    }
    const data = await apiRes.json() as GoogleSubscriptionV2Info
    return { configured: true, data }
  } catch (err) {
    return { configured: true, data: null, error: err instanceof Error ? err.message : String(err) }
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req: Request) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return reply(200, {
      ok: true,
      service: 'google-iap-notifications',
      play_api_configured: !!Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON'),
    })
  }
  if (req.method !== 'POST') {
    return reply(405, { ok: false, error: 'method_not_allowed' })
  }

  // Optional Pub/Sub push verification token (enforced when GOOGLE_PUBSUB_VERIFICATION_TOKEN is set)
  const expectedToken = Deno.env.get('GOOGLE_PUBSUB_VERIFICATION_TOKEN')
  if (expectedToken) {
    const url = new URL(req.url)
    const given = url.searchParams.get('token') || req.headers.get('x-goog-verification-token') || ''
    if (given !== expectedToken) {
      console.warn('[google-iap] rejected: bad verification token')
      return reply(401, { ok: false, error: 'unauthorized' })
    }
  }

  let envelope: { message?: { data?: string; messageId?: string; publishTime?: string }; subscription?: string }
  try {
    const text = await req.text()
    envelope = text ? JSON.parse(text) : {}
  } catch {
    return reply(400, { ok: false, error: 'invalid_json' })
  }

  const dataB64 = typeof envelope?.message?.data === 'string' ? envelope.message.data.trim() : ''
  if (!dataB64) {
    return reply(400, { ok: false, error: 'missing_pubsub_message_data' })
  }

  let rtdn: {
    version?: string
    packageName?: string
    eventTimeMillis?: string
    testNotification?: { version?: string }
    subscriptionNotification?: {
      version?: string
      notificationType?: number
      purchaseToken?: string
      subscriptionId?: string
    }
  }
  try {
    const decoded = atob(dataB64)
    rtdn = JSON.parse(decoded)
    if (!rtdn || typeof rtdn !== 'object') throw new Error('not_object')
  } catch {
    return reply(400, { ok: false, error: 'invalid_base64_rtdn_payload' })
  }

  const packageName = String(rtdn.packageName || '').trim()
  const expectedPkg = Deno.env.get('GOOGLE_PLAY_PACKAGE_NAME') || DEFAULT_PACKAGE_NAME
  if (packageName && expectedPkg && packageName !== expectedPkg) {
    console.warn('[google-iap] packageName mismatch:', packageName)
    return reply(400, { ok: false, error: 'package_name_mismatch' })
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  const eventId = String(envelope.message?.messageId || '').trim() || await sha256Hex(dataB64)

  // Idempotency check
  const { data: dup } = await admin
    .from('iap_webhook_events')
    .select('id, status')
    .eq('platform', 'android')
    .eq('event_id', eventId)
    .maybeSingle()

  if (dup) {
    console.log('[google-iap] duplicate Pub/Sub message skipped:', eventId)
    return reply(200, { ok: true, duplicate: true, event_id: eventId })
  }

  const subNotif = rtdn.subscriptionNotification
  const notifCode = Number(subNotif?.notificationType ?? 0)
  const eventType = rtdn.testNotification
    ? 'TEST_NOTIFICATION'
    : (GOOGLE_NOTIFICATION_NAMES[notifCode] || `SUBSCRIPTION_EVENT_${notifCode}`)
  const purchaseToken = String(subNotif?.purchaseToken || '').trim()
  const tokenHash = purchaseToken ? await sha256Hex(purchaseToken) : null
  let productId = String(subNotif?.subscriptionId || '').trim() || null

  async function logEvent(status: string, userId: string | null, detail?: string, extra?: Record<string, unknown>) {
    const { error } = await admin.from('iap_webhook_events').insert({
      platform: 'android',
      event_id: eventId,
      event_type: eventType,
      environment: 'Production',
      user_id: userId,
      store_product_id: productId,
      purchase_token_hash: tokenHash,
      status,
      detail: detail || null,
      raw_payload: {
        messageId: envelope.message?.messageId ?? null,
        publishTime: envelope.message?.publishTime ?? null,
        packageName,
        eventTimeMillis: rtdn.eventTimeMillis ?? null,
        notificationType: notifCode || null,
        subscriptionId: productId,
        ...(extra || {}),
      },
    })
    if (error) console.warn('[google-iap] audit log warning:', error.message)
  }

  if (rtdn.testNotification) {
    await logEvent('processed', null, 'google_test_notification')
    return reply(200, { ok: true, test: true, event_id: eventId })
  }

  if (!subNotif || !purchaseToken) {
    await logEvent('ignored', null, 'non_subscription_or_missing_token')
    return reply(200, { ok: true, ignored: true, event_id: eventId })
  }

  // Optional authoritative verification via Google Play Developer API v2
  const playCheck = await fetchGooglePlaySubscriptionV2(packageName || expectedPkg, purchaseToken)
  if (!playCheck.configured) {
    console.warn('[google-iap] GOOGLE_PLAY_SERVICE_ACCOUNT_JSON not configured; using RTDN payload directly')
  } else if (playCheck.error) {
    console.warn('[google-iap] Google Play API verification warning:', playCheck.error)
  }

  const lineItem = playCheck.data?.lineItems?.[0]
  if (lineItem?.productId) productId = lineItem.productId
  const apiExpiryIso = lineItem?.expiryTime ? new Date(lineItem.expiryTime).toISOString() : null
  const apiAutoRenew = lineItem?.autoRenewingPlan?.autoRenewEnabled
  const linkedToken = playCheck.data?.linkedPurchaseToken || null
  const extAccountId = playCheck.data?.externalAccountIdentifiers?.obfuscatedExternalAccountId || ''

  // Match user by purchase_token, linkedPurchaseToken, pending_iap_claims, or obfuscatedExternalAccountId
  let userId: string | null = null
  const tokensToSearch = [purchaseToken, ...(linkedToken ? [linkedToken] : [])]

  for (const tok of tokensToSearch) {
    if (userId) break
    const { data: us } = await admin
      .from('user_subscriptions')
      .select('user_id')
      .eq('purchase_token', tok)
      .maybeSingle()
    if (us?.user_id) { userId = us.user_id; break }

    const { data: s } = await admin
      .from('subscriptions')
      .select('user_id')
      .eq('purchase_token', tok)
      .maybeSingle()
    if (s?.user_id) { userId = s.user_id; break }

    const tokHash = tok === purchaseToken ? tokenHash : await sha256Hex(tok)
    const { data: claim } = await admin
      .from('pending_iap_claims')
      .select('claimed_by')
      .eq('purchase_token_hash', tokHash)
      .not('claimed_by', 'is', null)
      .order('claimed_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (claim?.claimed_by) { userId = claim.claimed_by; break }
  }

  if (!userId && UUID_RE.test(extAccountId)) {
    const { data } = await admin.auth.admin.getUserById(extAccountId.toLowerCase())
    if (data?.user) userId = data.user.id
  }

  if (!userId) {
    console.warn('[google-iap] unmatched user', JSON.stringify({ eventType, productId, token_hash_16: tokenHash?.slice(0, 16) }))
    await logEvent('unmatched', null, 'no_matching_user_for_purchase_token', { play_api_configured: playCheck.configured })
    return reply(200, { ok: true, matched: false, event_id: eventId })
  }

  const { data: currentSub } = await admin
    .from('user_subscriptions')
    .select('store_platform, store_product_id, purchase_token, original_transaction_id, subscription_type, status, current_period_end')
    .eq('user_id', userId)
    .maybeSingle()

  const match = shouldApplyStoreLifecycleEvent(currentSub, {
    platform: 'android',
    purchase_token: purchaseToken,
    linked_purchase_token: linkedToken,
    is_new_purchase: notifCode === 4,
  })
  if (!match.apply) {
    console.log('[google-iap] ignored non-current subscription event', JSON.stringify({
      eventId, eventType, userId, reason: match.reason,
    }))
    await logEvent('ignored', userId, match.reason, {
      play_api_configured: playCheck.configured,
      play_api_state: playCheck.data?.subscriptionState ?? null,
    })
    return reply(200, { ok: true, ignored: true, reason: match.reason, event_id: eventId })
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const fallbackEnd = new Date(now)
  fallbackEnd.setMonth(fallbackEnd.getMonth() + 1)
  const periodEnd = apiExpiryIso || fallbackEnd.toISOString()

  const ACTIVE_CODES = new Set([1, 2, 4, 7]) // RECOVERED, RENEWED, PURCHASED, RESTARTED
  const EXPIRE_CODES = new Set([12, 13])     // REVOKED, EXPIRED

  let detail = 'no_state_change'

  if (ACTIVE_CODES.has(notifCode)) {
    const plan = resolvePlan(productId)
    if (!plan) {
      await logEvent('error', userId, `unknown_product_id:${productId}`)
      return reply(200, { ok: false, error: 'unknown_product' })
    }
    const limits = getPlanLimits(plan)
    const autoRenew = apiAutoRenew !== undefined ? apiAutoRenew : true
    const commonStore = {
      store_platform: 'android',
      store_product_id: productId,
      purchase_token: purchaseToken,
      auto_renew_status: autoRenew,
      last_store_event_at: nowIso,
      last_store_event_type: eventType,
    }

    const { error: uErr } = await admin.from('user_subscriptions').upsert({
      user_id: userId,
      subscription_type: plan,
      status: 'active',
      current_period_start: nowIso,
      current_period_end: periodEnd,
      cancel_at_period_end: !autoRenew,
      canceled_at: autoRenew ? null : nowIso,
      ...limits,
      ...commonStore,
    }, { onConflict: 'user_id' })

    if (uErr) {
      console.error('[google-iap] user_subscriptions upsert failed:', uErr.message)
      await logEvent('error', userId, uErr.message)
      return reply(500, { ok: false, error: 'db_error' })
    }

    await admin.from('subscriptions').upsert({
      user_id: userId,
      plan_type: plan,
      status: 'active',
      current_period_start: nowIso,
      current_period_end: periodEnd,
      cancel_at_period_end: !autoRenew,
      ...commonStore,
    }, { onConflict: 'user_id' })

    detail = `activated:${plan}`
  } else if (notifCode === 3) {
    // SUBSCRIPTION_CANCELED: auto-renew disabled, keep access until period end
    const patch = {
      auto_renew_status: false,
      cancel_at_period_end: true,
      ...(apiExpiryIso ? { current_period_end: apiExpiryIso } : {}),
      last_store_event_at: nowIso,
      last_store_event_type: eventType,
    }
    await admin.from('user_subscriptions').update({ ...patch, canceled_at: nowIso }).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = 'auto_renew_disabled'
  } else if (notifCode === 5) {
    // SUBSCRIPTION_ON_HOLD
    const patch = { status: 'past_due', last_store_event_at: nowIso, last_store_event_type: eventType }
    await admin.from('user_subscriptions').update(patch).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = 'marked_past_due_on_hold'
  } else if (notifCode === 6) {
    // SUBSCRIPTION_IN_GRACE_PERIOD: keep active while Google retries payment
    const patch = { last_store_event_at: nowIso, last_store_event_type: eventType }
    await admin.from('user_subscriptions').update(patch).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = 'in_grace_period'
  } else if (EXPIRE_CODES.has(notifCode)) {
    const freeLimits = getPlanLimits('free')
    const commonStore = {
      store_platform: 'android',
      purchase_token: purchaseToken,
      auto_renew_status: false,
      cancel_at_period_end: false,
      last_store_event_at: nowIso,
      last_store_event_type: eventType,
    }
    await admin.from('user_subscriptions').update({
      subscription_type: 'free',
      status: 'canceled',
      canceled_at: nowIso,
      ...(apiExpiryIso ? { current_period_end: apiExpiryIso } : {}),
      ...freeLimits,
      ...commonStore,
    }).eq('user_id', userId)
    await admin.from('subscriptions').update({
      plan_type: 'free',
      status: 'canceled',
      ...(apiExpiryIso ? { current_period_end: apiExpiryIso } : {}),
      ...commonStore,
    }).eq('user_id', userId)
    detail = `reverted_to_free:${eventType}`
  } else {
    const patch = {
      ...(apiExpiryIso ? { current_period_end: apiExpiryIso } : {}),
      last_store_event_at: nowIso,
      last_store_event_type: eventType,
    }
    await admin.from('user_subscriptions').update(patch).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = `recorded:${eventType}`
  }

  await logEvent('processed', userId, detail, {
    play_api_configured: playCheck.configured,
    play_api_state: playCheck.data?.subscriptionState ?? null,
    play_api_error: playCheck.error ?? null,
  })
  console.log('[google-iap] processed', JSON.stringify({ eventId, eventType, userId, detail }))
  return reply(200, { ok: true, event_id: eventId, detail })
})
