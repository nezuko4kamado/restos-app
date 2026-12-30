// apple-iap-notifications — App Store Server Notifications v2 webhook for RESTOS.
// Verifies Apple x5c certificate chain anchored to Apple Root CA - G3 + ES256 JWS signature,
// handles renewals, upgrades/downgrades, auto-renew changes, billing retries, expirations, and revocations,
// updates public.user_subscriptions and public.subscriptions, and logs to public.iap_webhook_events.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import * as x509 from 'https://esm.sh/@peculiar/x509@1.14.0'
import { shouldApplyStoreLifecycleEvent } from '../_shared/storeSubscriptionMatch.ts'

const JSON_HEADERS = { 'Content-Type': 'application/json' }

// Official Apple Root CA - G3 DER SHA-256 fingerprint (https://www.apple.com/certificateauthority/AppleRootCA-G3.cer)
const APPLE_ROOT_CA_G3_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179'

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
  const id = (productId || '').trim()
  if (!id) return null
  if (PRODUCT_TO_PLAN[id]) return PRODUCT_TO_PLAN[id]
  try {
    const raw = Deno.env.get('APPLE_PRODUCT_MAP')
    if (raw) {
      const m = JSON.parse(raw) as Record<string, string>
      const hit = (m[id] || '').toLowerCase()
      if (hit === 'basic' || hit === 'pro' || hit === 'premium') return hit
    }
  } catch { /* ignore invalid env */ }
  const lower = id.toLowerCase()
  if (lower.includes('premium')) return 'premium'
  if (/(^|[^a-z])pro([^a-z]|$)/.test(lower)) return 'pro'
  if (lower.includes('basic')) return 'basic'
  return null
}

function b64UrlToBytes(input: string): Uint8Array {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/')
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
  const bin = atob(b64 + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function b64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '')
  const bin = atob(clean)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

// Verifies an Apple App Store Server Notifications v2 JWS (x5c cert chain + Apple Root CA G3 + ES256 signature).
async function verifyAppleJws<T = Record<string, unknown>>(jws: string): Promise<T> {
  if (typeof jws !== 'string') throw new Error('jws_not_string')
  const parts = jws.split('.')
  if (parts.length !== 3) throw new Error('jws_malformed')

  const [headerB64, payloadB64, sigB64] = parts
  let header: { alg?: string; x5c?: string[] }
  try {
    header = JSON.parse(new TextDecoder().decode(b64UrlToBytes(headerB64)))
  } catch {
    throw new Error('jws_invalid_header')
  }

  if (header.alg !== 'ES256') throw new Error(`jws_unsupported_alg:${header.alg ?? 'none'}`)
  if (!Array.isArray(header.x5c) || header.x5c.length < 2) throw new Error('jws_missing_x5c')

  // Parse certificates from x5c (DER base64)
  const certBytes = header.x5c.map((c) => b64ToBytes(c))
  const certs = certBytes.map((b) => new x509.X509Certificate(b))

  // Verify root certificate matches Apple Root CA - G3
  const rootBytes = certBytes[certBytes.length - 1]
  const rootFp = await sha256HexBytes(rootBytes)
  if (rootFp !== APPLE_ROOT_CA_G3_SHA256) {
    throw new Error('x5c_untrusted_root')
  }

  // Verify validity window and chain signatures (leaf -> intermediate -> ... -> root)
  const now = new Date()
  for (let i = 0; i < certs.length; i++) {
    const cert = certs[i]
    if (now < cert.notBefore || now > cert.notAfter) {
      throw new Error(`x5c_cert_expired_or_not_yet_valid:${i}`)
    }
    if (i < certs.length - 1) {
      const issuer = certs[i + 1]
      const ok = await cert.verify({ publicKey: issuer.publicKey, signatureOnly: true })
      if (!ok) throw new Error(`x5c_chain_verify_failed:${i}`)
    }
  }

  // Verify JWS ES256 signature using leaf certificate public key
  const leafCryptoKey = await certs[0].publicKey.export(
    { name: 'ECDSA', namedCurve: 'P-256' },
    ['verify'],
  )
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  const signature = b64UrlToBytes(sigB64)
  const validSig = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    leafCryptoKey,
    signature,
    signingInput,
  )
  if (!validSig) throw new Error('jws_invalid_signature')

  try {
    return JSON.parse(new TextDecoder().decode(b64UrlToBytes(payloadB64))) as T
  } catch {
    throw new Error('jws_invalid_payload')
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function msToIso(ms: unknown): string | null {
  const n = Number(ms)
  if (!Number.isFinite(n) || n <= 0) return null
  return new Date(n).toISOString()
}

interface AppleNotificationPayload {
  notificationType?: string
  subtype?: string
  notificationUUID?: string
  version?: string
  signedDate?: number
  data?: {
    appAppleId?: number
    bundleId?: string
    environment?: string
    signedTransactionInfo?: string
    signedRenewalInfo?: string
  }
}

interface AppleTransactionInfo {
  originalTransactionId?: string
  transactionId?: string
  productId?: string
  bundleId?: string
  purchaseDate?: number
  originalPurchaseDate?: number
  expiresDate?: number
  revocationDate?: number
  appAccountToken?: string
  environment?: string
}

interface AppleRenewalInfo {
  originalTransactionId?: string
  autoRenewProductId?: string
  productId?: string
  autoRenewStatus?: number // 1 = on, 0 = off
  expirationIntent?: number
  gracePeriodExpiresDate?: number
  isInBillingRetryPeriod?: boolean
}

Deno.serve(async (req: Request) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return reply(200, { ok: true, service: 'apple-iap-notifications', version: 'v2' })
  }
  if (req.method !== 'POST') {
    return reply(405, { ok: false, error: 'method_not_allowed' })
  }

  let body: Record<string, unknown>
  try {
    const text = await req.text()
    body = text ? JSON.parse(text) : {}
  } catch {
    return reply(400, { ok: false, error: 'invalid_json' })
  }

  const signedPayload = typeof body?.signedPayload === 'string' ? body.signedPayload.trim() : ''
  if (!signedPayload) {
    return reply(400, { ok: false, error: 'missing_signed_payload' })
  }

  let notification: AppleNotificationPayload
  try {
    notification = await verifyAppleJws<AppleNotificationPayload>(signedPayload)
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'verification_failed'
    console.warn('[apple-iap] JWS verification failed:', reason)
    return reply(401, { ok: false, error: 'invalid_signature', detail: reason })
  }

  const notificationType = String(notification.notificationType || 'UNKNOWN')
  const subtype = notification.subtype ? String(notification.subtype) : null
  const notificationUUID = String(notification.notificationUUID || '')
  const environment = String(notification.data?.environment || 'Unknown')
  const expectedBundleId = Deno.env.get('APPLE_BUNDLE_ID')

  if (expectedBundleId && notification.data?.bundleId && notification.data.bundleId !== expectedBundleId) {
    console.warn('[apple-iap] bundleId mismatch:', notification.data.bundleId)
    return reply(400, { ok: false, error: 'bundle_id_mismatch' })
  }

  let txInfo: AppleTransactionInfo | null = null
  let renewalInfo: AppleRenewalInfo | null = null
  try {
    if (notification.data?.signedTransactionInfo) {
      txInfo = await verifyAppleJws<AppleTransactionInfo>(notification.data.signedTransactionInfo)
    }
    if (notification.data?.signedRenewalInfo) {
      renewalInfo = await verifyAppleJws<AppleRenewalInfo>(notification.data.signedRenewalInfo)
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'nested_jws_failed'
    console.warn('[apple-iap] nested JWS verification failed:', reason)
    return reply(401, { ok: false, error: 'invalid_nested_signature', detail: reason })
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  const eventId = notificationUUID || await sha256HexBytes(new TextEncoder().encode(signedPayload))

  // Idempotency check
  const { data: dup } = await admin
    .from('iap_webhook_events')
    .select('id, status')
    .eq('platform', 'ios')
    .eq('event_id', eventId)
    .maybeSingle()

  if (dup) {
    console.log('[apple-iap] duplicate notification skipped:', eventId, notificationType)
    return reply(200, { ok: true, duplicate: true, event_id: eventId })
  }

  const origTxId = String(txInfo?.originalTransactionId || renewalInfo?.originalTransactionId || '').trim() || null
  const productId = String(txInfo?.productId || renewalInfo?.productId || '').trim() || null
  const appAccountToken = String(txInfo?.appAccountToken || '').trim()

  async function logEvent(status: string, userId: string | null, detail?: string) {
    const { error } = await admin.from('iap_webhook_events').insert({
      platform: 'ios',
      event_id: eventId,
      event_type: notificationType,
      subtype,
      environment,
      user_id: userId,
      store_product_id: productId,
      original_transaction_id: origTxId,
      status,
      detail: detail || null,
      raw_payload: {
        notificationType,
        subtype,
        notificationUUID,
        environment,
        bundleId: notification.data?.bundleId ?? null,
        transaction: txInfo,
        renewal: renewalInfo,
      },
    })
    if (error) console.warn('[apple-iap] audit log warning:', error.message)
  }

  if (notificationType === 'TEST') {
    await logEvent('processed', null, 'apple_test_notification')
    return reply(200, { ok: true, test: true, event_id: eventId })
  }

  // Match user via originalTransactionId or appAccountToken
  let userId: string | null = null
  if (origTxId) {
    const { data: us } = await admin
      .from('user_subscriptions')
      .select('user_id')
      .eq('original_transaction_id', origTxId)
      .maybeSingle()
    if (us?.user_id) userId = us.user_id

    if (!userId) {
      const { data: s } = await admin
        .from('subscriptions')
        .select('user_id')
        .eq('original_transaction_id', origTxId)
        .maybeSingle()
      if (s?.user_id) userId = s.user_id
    }

    if (!userId) {
      const { data: claim } = await admin
        .from('pending_iap_claims')
        .select('claimed_by')
        .eq('original_transaction_id', origTxId)
        .not('claimed_by', 'is', null)
        .order('claimed_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (claim?.claimed_by) userId = claim.claimed_by
    }
  }

  if (!userId && UUID_RE.test(appAccountToken)) {
    const { data } = await admin.auth.admin.getUserById(appAccountToken.toLowerCase())
    if (data?.user) userId = data.user.id
  }

  if (!userId) {
    console.warn('[apple-iap] unmatched user', JSON.stringify({ notificationType, subtype, origTxId, productId }))
    await logEvent('unmatched', null, 'no_matching_user_for_original_transaction_id')
    return reply(200, { ok: true, matched: false, event_id: eventId })
  }

  const { data: currentSub } = await admin
    .from('user_subscriptions')
    .select('store_platform, store_product_id, purchase_token, original_transaction_id, subscription_type, status, current_period_end')
    .eq('user_id', userId)
    .maybeSingle()

  const isNewPurchase = notificationType === 'SUBSCRIBED'
    || (notificationType === 'DID_CHANGE_RENEWAL_PREF' && subtype === 'UPGRADE')
  const match = shouldApplyStoreLifecycleEvent(currentSub, {
    platform: 'ios',
    original_transaction_id: origTxId,
    is_new_purchase: isNewPurchase,
  })
  if (!match.apply) {
    console.log('[apple-iap] ignored non-current subscription event', JSON.stringify({
      eventId, notificationType, userId, reason: match.reason,
    }))
    await logEvent('ignored', userId, match.reason)
    return reply(200, { ok: true, ignored: true, reason: match.reason, event_id: eventId })
  }

  const nowIso = new Date().toISOString()
  const eventLabel = subtype ? `${notificationType}:${subtype}` : notificationType
  const periodStart = msToIso(txInfo?.purchaseDate) ?? nowIso
  const periodEnd = msToIso(txInfo?.expiresDate)
  const autoRenewBool = renewalInfo?.autoRenewStatus != null ? renewalInfo.autoRenewStatus === 1 : undefined

  const ACTIVE_EVENTS = new Set([
    'SUBSCRIBED',
    'DID_RENEW',
    'OFFER_REDEEMED',
    'RENEWAL_EXTENDED',
    'RENEWAL_EXTENSION',
  ])
  const EXPIRE_EVENTS = new Set([
    'EXPIRED',
    'REVOKE',
    'GRACE_PERIOD_EXPIRED',
    'REFUND',
  ])

  let detail = 'no_state_change'

  if (ACTIVE_EVENTS.has(notificationType) || (notificationType === 'DID_CHANGE_RENEWAL_PREF' && subtype === 'UPGRADE')) {
    const plan = resolvePlan(productId)
    if (!plan) {
      await logEvent('error', userId, `unknown_product_id:${productId}`)
      return reply(200, { ok: false, error: 'unknown_product' })
    }
    const limits = getPlanLimits(plan)
    const cancelAtEnd = autoRenewBool === false

    const commonStore = {
      store_platform: 'ios',
      store_product_id: productId,
      ...(origTxId ? { original_transaction_id: origTxId } : {}),
      ...(autoRenewBool !== undefined ? { auto_renew_status: autoRenewBool } : { auto_renew_status: true }),
      last_store_event_at: nowIso,
      last_store_event_type: eventLabel,
    }

    const userSubPatch: Record<string, unknown> = {
      subscription_type: plan,
      status: 'active',
      current_period_start: periodStart,
      ...(periodEnd ? { current_period_end: periodEnd } : {}),
      cancel_at_period_end: cancelAtEnd,
      canceled_at: cancelAtEnd ? nowIso : null,
      ...limits,
      ...commonStore,
    }

    const { error: uErr } = await admin
      .from('user_subscriptions')
      .upsert({ user_id: userId, ...userSubPatch }, { onConflict: 'user_id' })
    if (uErr) {
      console.error('[apple-iap] user_subscriptions upsert failed:', uErr.message)
      await logEvent('error', userId, uErr.message)
      return reply(500, { ok: false, error: 'db_error' })
    }

    await admin.from('subscriptions').upsert({
      user_id: userId,
      plan_type: plan,
      status: 'active',
      current_period_start: periodStart,
      ...(periodEnd ? { current_period_end: periodEnd } : {}),
      cancel_at_period_end: cancelAtEnd,
      ...commonStore,
    }, { onConflict: 'user_id' })

    detail = `activated:${plan}`
  } else if (notificationType === 'DID_CHANGE_RENEWAL_STATUS') {
    const enabled = subtype === 'AUTO_RENEW_ENABLED' || autoRenewBool === true
    const patch = {
      auto_renew_status: enabled,
      cancel_at_period_end: !enabled,
      last_store_event_at: nowIso,
      last_store_event_type: eventLabel,
    }
    await admin.from('user_subscriptions').update({
      ...patch,
      canceled_at: enabled ? null : nowIso,
    }).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = enabled ? 'auto_renew_enabled' : 'auto_renew_disabled'
  } else if (notificationType === 'DID_CHANGE_RENEWAL_PREF') {
    // Downgrade or pref change takes effect on next renewal; keep current access intact
    const patch = {
      ...(autoRenewBool !== undefined ? { auto_renew_status: autoRenewBool } : {}),
      last_store_event_at: nowIso,
      last_store_event_type: eventLabel,
    }
    await admin.from('user_subscriptions').update(patch).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = `renewal_pref_noted:${subtype ?? 'none'}`
  } else if (notificationType === 'DID_FAIL_TO_RENEW') {
    const inGrace = subtype === 'GRACE_PERIOD'
    const patch = {
      ...(inGrace ? {} : { status: 'past_due' }),
      last_store_event_at: nowIso,
      last_store_event_type: eventLabel,
    }
    await admin.from('user_subscriptions').update(patch).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = inGrace ? 'billing_retry_grace_period' : 'marked_past_due'
  } else if (EXPIRE_EVENTS.has(notificationType)) {
    const freeLimits = getPlanLimits('free')
    const commonStore = {
      store_platform: 'ios',
      ...(origTxId ? { original_transaction_id: origTxId } : {}),
      auto_renew_status: false,
      cancel_at_period_end: false,
      last_store_event_at: nowIso,
      last_store_event_type: eventLabel,
    }
    await admin.from('user_subscriptions').update({
      subscription_type: 'free',
      status: 'canceled',
      canceled_at: nowIso,
      ...(periodEnd ? { current_period_end: periodEnd } : {}),
      ...freeLimits,
      ...commonStore,
    }).eq('user_id', userId)
    await admin.from('subscriptions').update({
      plan_type: 'free',
      status: 'canceled',
      ...(periodEnd ? { current_period_end: periodEnd } : {}),
      ...commonStore,
    }).eq('user_id', userId)
    detail = `reverted_to_free:${notificationType}`
  } else {
    const patch = {
      last_store_event_at: nowIso,
      last_store_event_type: eventLabel,
    }
    await admin.from('user_subscriptions').update(patch).eq('user_id', userId)
    await admin.from('subscriptions').update(patch).eq('user_id', userId)
    detail = `recorded:${eventLabel}`
  }

  await logEvent('processed', userId, detail)
  console.log('[apple-iap] processed', JSON.stringify({ eventId, eventLabel, userId, detail }))
  return reply(200, { ok: true, event_id: eventId, detail })
})
