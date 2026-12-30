// twinr-iap-webhook — Twinr "Response submission URL" for RESTOS native In-App Purchases.
// Receives POST JSON from Twinr after a store purchase and upgrades public.user_subscriptions
// and public.subscriptions, capturing Apple/Google transaction identifiers for automatic renewal/cancellation tracking.
//
// Twinr payload (docs https://help.twinr.dev/monetisation/in-app-purchase-iap):
// { twinr_product_id, store_product_id, platform: "android"|"ios", purchase_token, success, user_info }
// Reply: HTTP 200 (+ optional {"load_url": "..."}). Any other status makes the app show "Purchase Failed".

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { shouldDeferIosTwinrDowngrade } from '../_shared/storeSubscriptionMatch.ts'

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const APP_URL = 'https://restos-app.vercel.app'

type Plan = 'basic' | 'pro' | 'premium'

// Same limits as stripe-webhook / sync-user-subscription / src/lib/subscriptionService.ts
function getPlanLimits(plan: Plan) {
  switch (plan) {
    case 'premium': return { products_limit: -1, invoices_limit: -1, scans_limit: -1 }
    case 'pro': return { products_limit: 800, invoices_limit: 50, scans_limit: 50 }
    case 'basic': return { products_limit: 300, invoices_limit: 20, scans_limit: 20 }
  }
}

const STORE_PRODUCT_TO_PLAN: Record<string, Plan> = {
  restos_basic_monthly: 'basic',
  restos_pro_monthly: 'pro',
  restos_premium_monthly: 'premium',
}

// Twinr-generated product IDs (Twinr 1.13)
const TWINR_PRODUCT_TO_PLAN: Record<string, Plan> = {
  TWIAP233: 'basic',
  TWIAP18: 'pro',
  TWIAP458: 'premium',
}

function envMap(name: string): Record<string, Plan> {
  try {
    const raw = Deno.env.get(name)
    if (!raw) return {}
    const obj = JSON.parse(raw)
    const out: Record<string, Plan> = {}
    for (const [k, v] of Object.entries(obj)) {
      const p = String(v).toLowerCase()
      if (p === 'basic' || p === 'pro' || p === 'premium') out[k.trim()] = p
    }
    return out
  } catch {
    console.warn(`[twinr-iap] Invalid JSON in ${name}`)
    return {}
  }
}

function resolvePlan(storeProductId: string, twinrProductId: string): Plan | null {
  const store = (storeProductId || '').trim()
  const twinr = (twinrProductId || '').trim()
  // Google Play subscriptions may arrive as "<productId>:<basePlanId>"
  const storeBase = store.split(':')[0]
  if (STORE_PRODUCT_TO_PLAN[store]) return STORE_PRODUCT_TO_PLAN[store]
  if (STORE_PRODUCT_TO_PLAN[storeBase]) return STORE_PRODUCT_TO_PLAN[storeBase]
  const extraStore = envMap('TWINR_STORE_PRODUCT_MAP')
  if (extraStore[store] || extraStore[storeBase]) return extraStore[store] || extraStore[storeBase]
  if (twinr && TWINR_PRODUCT_TO_PLAN[twinr]) return TWINR_PRODUCT_TO_PLAN[twinr]
  if (store && TWINR_PRODUCT_TO_PLAN[store]) return TWINR_PRODUCT_TO_PLAN[store]
  const twinrMap = envMap('TWINR_PRODUCT_MAP') // {"<twinr id>": "basic"|"pro"|"premium"}
  if (twinr && twinrMap[twinr]) return twinrMap[twinr]
  // Name fallback (e.g. "restos_pro_monthly", "RESTOS Pro Monthly")
  for (const id of [store, twinr].map((s) => s.toLowerCase())) {
    if (!id) continue
    if (id.includes('premium')) return 'premium'
    if (/(^|[^a-z])pro([^a-z]|$)/.test(id)) return 'pro'
    if (id.includes('basic')) return 'basic'
  }
  return null
}

function isTrue(v: unknown): boolean {
  return v === true || v === 'true' || v === 1 || v === '1'
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// user_info may be a string (email / uuid / JSON) or an object ({user_id|id|email}).
function extractIdentity(userInfo: unknown): { uuid?: string; email?: string } {
  if (userInfo == null) return {}
  if (typeof userInfo === 'object') {
    const o = userInfo as Record<string, unknown>
    const id = String(o.user_id ?? o.id ?? o.uid ?? '').trim()
    const email = String(o.email ?? '').trim().toLowerCase()
    return { uuid: UUID_RE.test(id) ? id.toLowerCase() : undefined, email: email.includes('@') ? email : undefined }
  }
  const s = String(userInfo).trim()
  if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return {}
  if (s.startsWith('{')) {
    try { return extractIdentity(JSON.parse(s)) } catch { /* fallthrough */ }
  }
  if (UUID_RE.test(s)) return { uuid: s.toLowerCase() }
  if (s.includes('@')) return { email: s.toLowerCase() }
  return {}
}

function decodeJwsPayloadUnsafe(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
    const decoded = atob(b64 + pad)
    const obj = JSON.parse(decoded)
    return obj && typeof obj === 'object' ? obj : null
  } catch {
    return null
  }
}

function firstNonEmpty(...vals: unknown[]): string | null {
  for (const v of vals) {
    if (v == null) continue
    const s = String(v).trim()
    if (s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined') return s
  }
  return null
}

// Extract Apple originalTransactionId/transactionId and Google purchaseToken/orderId from Twinr payload.
function extractStoreIdentifiers(
  payload: Record<string, unknown>,
  platform: string,
  purchaseToken: string,
): { originalTransactionId: string | null; purchaseTokenClean: string | null } {
  const nested = (payload.transaction && typeof payload.transaction === 'object')
    ? payload.transaction as Record<string, unknown>
    : (payload.receipt_data && typeof payload.receipt_data === 'object')
      ? payload.receipt_data as Record<string, unknown>
      : {}

  let originalTransactionId = firstNonEmpty(
    payload.original_transaction_id,
    payload.originalTransactionId,
    nested.original_transaction_id,
    nested.originalTransactionId,
    payload.transaction_id,
    payload.transactionId,
    nested.transaction_id,
    nested.transactionId,
  )

  const purchaseTokenClean = firstNonEmpty(
    purchaseToken,
    payload.purchaseToken,
    nested.purchase_token,
    nested.purchaseToken,
    payload.order_id,
    payload.orderId,
    nested.order_id,
    nested.orderId,
  )

  if (platform === 'ios' && !originalTransactionId && purchaseToken) {
    // StoreKit 2 JWS transaction payload carries originalTransactionId / transactionId
    const jws = decodeJwsPayloadUnsafe(purchaseToken)
    if (jws) {
      originalTransactionId = firstNonEmpty(jws.originalTransactionId, jws.transactionId)
    } else if (/^\d{8,24}$/.test(purchaseToken.trim())) {
      // Twinr on iOS sometimes sends the numeric Apple transactionId directly as purchase_token
      originalTransactionId = purchaseToken.trim()
    }
  }

  return { originalTransactionId, purchaseTokenClean }
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return reply(200, { ok: true, service: 'twinr-iap-webhook' })
  }
  if (req.method !== 'POST') return reply(405, { success: false, error: 'method_not_allowed' })

  // Optional shared secret: only enforced when TWINR_IAP_WEBHOOK_SECRET is configured.
  const secret = Deno.env.get('TWINR_IAP_WEBHOOK_SECRET')
  if (secret) {
    const url = new URL(req.url)
    const given = url.searchParams.get('key') || req.headers.get('x-twinr-secret') || ''
    if (given !== secret) {
      console.warn('[twinr-iap] rejected: bad secret')
      return reply(401, { success: false, error: 'unauthorized' })
    }
  }

  let payload: Record<string, unknown>
  try {
    const text = await req.text()
    payload = text ? JSON.parse(text) : {}
    if (!payload || typeof payload !== 'object') payload = {}
  } catch {
    console.warn('[twinr-iap] invalid JSON body')
    return reply(400, { success: false, error: 'invalid_json' })
  }

  const twinrProductId = String(payload.twinr_product_id ?? '')
  const storeProductId = String(payload.store_product_id ?? '')
  const platform = String(payload.platform ?? '').toLowerCase()
  const purchaseToken = typeof payload.purchase_token === 'string' ? payload.purchase_token : ''
  const action = String(payload.action ?? '')
  const tokenHash = purchaseToken ? (await sha256Hex(purchaseToken)).slice(0, 16) : ''
  const identity = extractIdentity(payload.user_info)
  const { originalTransactionId, purchaseTokenClean } = extractStoreIdentifiers(payload, platform, purchaseToken)
  const effectiveProductId = (storeProductId || twinrProductId || '').trim() || null

  console.log('[twinr-iap] received', JSON.stringify({
    twinr_product_id: twinrProductId,
    store_product_id: storeProductId,
    platform,
    action,
    success: payload.success,
    has_purchase_token: !!purchaseTokenClean,
    has_original_tx_id: !!originalTransactionId,
    purchase_token_sha256_16: tokenHash,
    user_info_kind: payload.user_info == null ? 'null' : typeof payload.user_info,
    user_info_has_uuid: !!identity.uuid,
    user_info_has_email: !!identity.email,
    keys: Object.keys(payload),
  }))

  if (action === 'restore') {
    return reply(200, { success: true, handled: 'restore' })
  }

  if (!isTrue(payload.success)) {
    return reply(400, { success: false, error: 'purchase_not_successful' })
  }

  const plan = resolvePlan(storeProductId, twinrProductId)
  if (!plan) {
    console.error('[twinr-iap] unknown product', storeProductId, twinrProductId)
    return reply(200, { success: false, error: 'unknown_product' })
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  let userId: string | null = null
  if (identity.uuid) {
    const { data } = await admin.auth.admin.getUserById(identity.uuid)
    if (data?.user) userId = data.user.id
  }
  if (!userId && identity.email) {
    const target = identity.email
    for (let page = 1; page <= 50 && !userId; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
      if (error) { console.error('[twinr-iap] listUsers error', error.message); break }
      const users = data?.users ?? []
      const hit = users.find((u) => (u.email ?? '').toLowerCase() === target)
      if (hit) userId = hit.id
      if (users.length < 1000) break
    }
  }

  if (!userId) {
    const fullHash = purchaseTokenClean ? await sha256Hex(purchaseTokenClean) : ''

    if (fullHash) {
      const { data: prior } = await admin
        .from('pending_iap_claims')
        .select('claim_token, plan, claimed_by, expires_at')
        .eq('purchase_token_hash', fullHash)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (prior?.claim_token && (prior.claimed_by || new Date(prior.expires_at) > new Date())) {
        console.log('[twinr-iap] reusing pending claim for purchase token', tokenHash)
        return reply(200, {
          success: true,
          plan: prior.plan,
          load_url: `${APP_URL}/?iap_claim=${prior.claim_token}&plan=${prior.plan}`,
        })
      }
    }

    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    const claimToken = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')

    const { error: claimErr } = await admin.from('pending_iap_claims').insert({
      claim_token: claimToken,
      plan,
      platform: platform || null,
      store_product_id: effectiveProductId,
      twinr_product_id: twinrProductId || null,
      purchase_token_hash: fullHash || null,
      original_transaction_id: originalTransactionId,
      purchase_token: purchaseTokenClean,
    })
    if (claimErr) {
      console.error('[twinr-iap] pending claim insert failed', claimErr.message)
      return reply(200, { success: false, error: 'claim_create_failed' })
    }
    console.log('[twinr-iap] pending claim created', JSON.stringify({
      plan, platform, store_product_id: effectiveProductId, twinr_product_id: twinrProductId,
      has_original_tx_id: !!originalTransactionId, purchase_token_sha256_16: tokenHash,
    }))
    return reply(200, {
      success: true,
      plan,
      load_url: `${APP_URL}/?iap_claim=${claimToken}&plan=${plan}`,
    })
  }

  const { data: existing } = await admin
    .from('user_subscriptions')
    .select('user_id, subscription_type, stripe_subscription_id, store_platform, store_product_id, purchase_token, original_transaction_id, status, current_period_end')
    .eq('user_id', userId)
    .maybeSingle()

  if (shouldDeferIosTwinrDowngrade(existing, plan, platform)) {
    const keptPlan = existing?.subscription_type ?? plan
    console.log('[twinr-iap] deferred iOS downgrade until Apple renewal', JSON.stringify({
      user_id: userId, from: existing?.subscription_type ?? null, reported: plan, kept: keptPlan,
    }))
    await admin.from('user_subscriptions').update({
      last_store_event_at: new Date().toISOString(),
      last_store_event_type: 'TWINR_IOS_DOWNGRADE_DEFERRED',
    }).eq('user_id', userId)
    return reply(200, {
      success: true,
      plan: keptPlan,
      deferred: true,
      load_url: `${APP_URL}/app?iap=success&plan=${keptPlan}`,
    })
  }

  const limits = getPlanLimits(plan)
  const now = new Date()
  const periodEnd = new Date(now)
  periodEnd.setMonth(periodEnd.getMonth() + 1)

  const storeTracking = {
    store_platform: platform || null,
    store_product_id: effectiveProductId,
    ...(originalTransactionId ? { original_transaction_id: originalTransactionId } : {}),
    ...(purchaseTokenClean ? { purchase_token: purchaseTokenClean } : {}),
    auto_renew_status: true,
    last_store_event_at: now.toISOString(),
    last_store_event_type: 'TWINR_INITIAL_PURCHASE',
  }

  const userSubFields = {
    subscription_type: plan,
    status: 'active',
    current_period_start: now.toISOString(),
    current_period_end: periodEnd.toISOString(),
    cancel_at_period_end: false,
    canceled_at: null,
    ...limits,
    ...storeTracking,
  }

  let dbError: { message: string } | null = null
  if (existing) {
    const { error } = await admin.from('user_subscriptions').update(userSubFields).eq('user_id', userId)
    dbError = error
  } else {
    const { error } = await admin.from('user_subscriptions').insert({ user_id: userId, ...userSubFields })
    dbError = error
  }

  if (dbError) {
    console.error('[twinr-iap] user_subscriptions write failed', dbError.message)
    return reply(500, { success: false, error: 'db_error' })
  }

  // Keep public.subscriptions in sync as well
  const subFields = {
    user_id: userId,
    plan_type: plan,
    status: 'active',
    current_period_start: now.toISOString(),
    current_period_end: periodEnd.toISOString(),
    cancel_at_period_end: false,
    ...storeTracking,
  }
  const { error: subSyncErr } = await admin
    .from('subscriptions')
    .upsert(subFields, { onConflict: 'user_id' })
  if (subSyncErr) {
    console.warn('[twinr-iap] subscriptions sync warning', subSyncErr.message)
  }

  console.log('[twinr-iap] upgraded', JSON.stringify({
    user_id: userId, from: existing?.subscription_type ?? null, to: plan, platform,
    has_original_tx_id: !!originalTransactionId, has_purchase_token: !!purchaseTokenClean,
    had_stripe_subscription: !!existing?.stripe_subscription_id, purchase_token_sha256_16: tokenHash,
  }))

  return reply(200, {
    success: true,
    plan,
    load_url: `${APP_URL}/app?iap=success&plan=${plan}`,
  })
})
