// claim-iap-purchase — lets the signed-in RESTOS user claim a pending Twinr IAP purchase.
// Called by the web app with POST { claim_token } and the user's Supabase JWT (verify_jwt: true).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { shouldDeferIosTwinrDowngrade } from '../_shared/storeSubscriptionMatch.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Plan = 'basic' | 'pro' | 'premium'

function getPlanLimits(plan: Plan) {
  switch (plan) {
    case 'premium': return { products_limit: -1, invoices_limit: -1, scans_limit: -1 }
    case 'pro': return { products_limit: 800, invoices_limit: 50, scans_limit: 50 }
    case 'basic': return { products_limit: 300, invoices_limit: 20, scans_limit: 20 }
  }
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

const TOKEN_RE = /^[0-9a-f]{64}$/

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return reply(405, { success: false, error: 'method_not_allowed' })

  const authHeader = req.headers.get('Authorization') ?? ''
  const jwt = authHeader.replace(/^Bearer\s+/i, '')
  if (!jwt) return reply(401, { success: false, error: 'not_authenticated' })

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  const { data: userData, error: userErr } = await admin.auth.getUser(jwt)
  const user = userData?.user
  if (userErr || !user) return reply(401, { success: false, error: 'not_authenticated' })

  let claimToken = ''
  try {
    const body = await req.json()
    claimToken = String(body?.claim_token ?? '').trim().toLowerCase()
  } catch {
    return reply(400, { success: false, error: 'invalid_json' })
  }
  if (!TOKEN_RE.test(claimToken)) return reply(400, { success: false, error: 'invalid_claim_token' })

  const nowIso = new Date().toISOString()
  const { data: claimed, error: claimErr } = await admin
    .from('pending_iap_claims')
    .update({ claimed_by: user.id, claimed_at: nowIso })
    .eq('claim_token', claimToken)
    .is('claimed_by', null)
    .gt('expires_at', nowIso)
    .select('id, plan, platform, store_product_id, twinr_product_id, original_transaction_id, purchase_token')

  if (claimErr) {
    console.error('[claim-iap] claim update failed', claimErr.message)
    return reply(500, { success: false, error: 'db_error' })
  }

  const row = claimed?.[0]
  if (!row) {
    const { data: existing } = await admin
      .from('pending_iap_claims')
      .select('id, plan, claimed_by')
      .eq('claim_token', claimToken)
      .maybeSingle()
    if (existing && existing.claimed_by === user.id) {
      return reply(200, { success: true, plan: existing.plan, already_claimed: true })
    }
    console.warn('[claim-iap] claim not available', JSON.stringify({ user_id: user.id, found: !!existing }))
    return reply(404, { success: false, error: 'claim_not_available' })
  }

  const plan = String(row.plan) as Plan
  if (!['basic', 'pro', 'premium'].includes(plan)) {
    return reply(500, { success: false, error: 'invalid_plan' })
  }

  const { data: existingSub } = await admin
    .from('user_subscriptions')
    .select('user_id, subscription_type, store_platform, store_product_id, purchase_token, original_transaction_id, status, current_period_end')
    .eq('user_id', user.id)
    .maybeSingle()

  if (shouldDeferIosTwinrDowngrade(existingSub, plan, row.platform)) {
    const keptPlan = existingSub?.subscription_type ?? plan
    console.log('[claim-iap] deferred iOS downgrade until Apple renewal', JSON.stringify({
      user_id: user.id, from: existingSub?.subscription_type ?? null, reported: plan, kept: keptPlan,
    }))
    await admin.from('user_subscriptions').update({
      last_store_event_at: nowIso,
      last_store_event_type: 'TWINR_IOS_DOWNGRADE_DEFERRED',
    }).eq('user_id', user.id)
    return reply(200, { success: true, plan: keptPlan, deferred: true })
  }

  const limits = getPlanLimits(plan)
  const now = new Date()
  const periodEnd = new Date(now)
  periodEnd.setMonth(periodEnd.getMonth() + 1)

  const storeTracking = {
    store_platform: row.platform || null,
    store_product_id: row.store_product_id || row.twinr_product_id || null,
    ...(row.original_transaction_id ? { original_transaction_id: row.original_transaction_id } : {}),
    ...(row.purchase_token ? { purchase_token: row.purchase_token } : {}),
    auto_renew_status: true,
    last_store_event_at: now.toISOString(),
    last_store_event_type: 'TWINR_CLAIMED_PURCHASE',
  }

  const fields = {
    subscription_type: plan,
    status: 'active',
    current_period_start: now.toISOString(),
    current_period_end: periodEnd.toISOString(),
    cancel_at_period_end: false,
    canceled_at: null,
    ...limits,
    ...storeTracking,
  }

  const { error: subErr } = existingSub
    ? await admin.from('user_subscriptions').update(fields).eq('user_id', user.id)
    : await admin.from('user_subscriptions').insert({ user_id: user.id, ...fields })

  if (subErr) {
    console.error('[claim-iap] subscription write failed, releasing claim', subErr.message)
    await admin.from('pending_iap_claims').update({ claimed_by: null, claimed_at: null }).eq('id', row.id)
    return reply(500, { success: false, error: 'db_error' })
  }

  const { error: syncErr } = await admin
    .from('subscriptions')
    .upsert({
      user_id: user.id,
      plan_type: plan,
      status: 'active',
      current_period_start: now.toISOString(),
      current_period_end: periodEnd.toISOString(),
      cancel_at_period_end: false,
      ...storeTracking,
    }, { onConflict: 'user_id' })
  if (syncErr) {
    console.warn('[claim-iap] subscriptions sync warning', syncErr.message)
  }

  console.log('[claim-iap] claimed', JSON.stringify({
    user_id: user.id, from: existingSub?.subscription_type ?? null, to: plan, platform: row.platform,
    has_original_tx_id: !!row.original_transaction_id, has_purchase_token: !!row.purchase_token,
  }))
  return reply(200, { success: true, plan })
})
