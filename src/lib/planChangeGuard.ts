import { PLAN_LIMITS } from '@/lib/subscriptionService'

export type PaidPlan = 'basic' | 'pro' | 'premium'
export type PlanName = 'free' | PaidPlan

export const PLAN_RANK: Record<string, number> = {
  free: 0,
  basic: 1,
  pro: 2,
  premium: 3,
}

export const STORE_PRODUCT_BY_PLAN: Record<PaidPlan, string> = {
  basic: 'restos_basic_monthly',
  pro: 'restos_pro_monthly',
  premium: 'restos_premium_monthly',
}

export const GOOGLE_PLAY_PACKAGE = 'com.restora1.app'

export const LIFETIME_PERIOD_END_YEAR = 2090

export type PlanChangeSubscription = {
  subscription_type: string
  status?: string | null
  current_period_end?: string | null
  cancel_at_period_end?: boolean | null
  store_platform?: string | null
  store_product_id?: string | null
  purchase_token?: string | null
  original_transaction_id?: string | null
  products_saved?: number | null
  scans_used?: number | null
  invoices_this_month?: number | null
}

export type PlanChangeClient = {
  isTwinrApp: boolean
  isIos: boolean
}

export type PlanChangeDecision =
  | { action: 'noop' }
  | { action: 'purchase' }
  | { action: 'web_store_prompt' }
  | { action: 'lifetime_full_access' }
  | {
      action: 'block_store_change'
      store: 'android' | 'ios'
      playUrl: string
    }
  | {
      action: 'confirm_ios_change'
      direction: 'upgrade' | 'downgrade'
      overLimit: boolean
    }

export function planRank(plan: string | null | undefined): number {
  return PLAN_RANK[(plan || 'free').toLowerCase()] ?? 0
}

export function isPaidPlan(plan: string | null | undefined): plan is PaidPlan {
  return plan === 'basic' || plan === 'pro' || plan === 'premium'
}

export function isIosClient(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent, maxTouchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return true
  return false
}

export function isLifetimePremiumAccount(sub: PlanChangeSubscription | null | undefined): boolean {
  if (!sub) return false
  if (sub.subscription_type !== 'premium') return false
  if (sub.store_platform || sub.purchase_token || sub.original_transaction_id) return false
  if (!sub.current_period_end) return false
  const year = new Date(sub.current_period_end).getUTCFullYear()
  return Number.isFinite(year) && year >= LIFETIME_PERIOD_END_YEAR
}

export function isStoreManagedSubscription(sub: PlanChangeSubscription | null | undefined): boolean {
  if (!sub) return false
  return Boolean(sub.store_platform || sub.purchase_token || sub.original_transaction_id)
}

/** Paid store access that is still open, including canceled-but-not-yet-expired. */
export function isActiveStoreSubscription(
  sub: PlanChangeSubscription | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!sub || !isPaidPlan(sub.subscription_type)) return false
  if (!isStoreManagedSubscription(sub)) return false
  if (sub.current_period_end) {
    const end = new Date(sub.current_period_end).getTime()
    if (Number.isFinite(end) && end <= now.getTime()) return false
  }
  const status = (sub.status || 'active').toLowerCase()
  if (status === 'canceled' || status === 'cancelled' || status === 'expired') {
    return Boolean(sub.current_period_end && new Date(sub.current_period_end).getTime() > now.getTime())
  }
  return true
}

export function resolveStoreProductId(sub: PlanChangeSubscription): string {
  const raw = (sub.store_product_id || '').trim()
  if (raw) return raw.split(':')[0]
  if (isPaidPlan(sub.subscription_type)) return STORE_PRODUCT_BY_PLAN[sub.subscription_type]
  return STORE_PRODUCT_BY_PLAN.premium
}

export function googlePlaySubscriptionsUrl(storeProductId: string): string {
  const sku = encodeURIComponent(storeProductId)
  return `https://play.google.com/store/account/subscriptions?sku=${sku}&package=${GOOGLE_PLAY_PACKAGE}`
}

export function usageExceedsPlanLimits(
  sub: PlanChangeSubscription,
  targetPlan: PaidPlan,
): boolean {
  const limits = PLAN_LIMITS[targetPlan]
  const products = sub.products_saved ?? 0
  const scans = sub.scans_used ?? 0
  const invoices = sub.invoices_this_month ?? 0
  if (limits.products !== -1 && products > limits.products) return true
  if (limits.scans !== -1 && scans > limits.scans) return true
  if (limits.invoices !== -1 && invoices > limits.invoices) return true
  return false
}

export function decidePlanChange(
  sub: PlanChangeSubscription | null | undefined,
  targetPlan: string,
  client: PlanChangeClient,
  now: Date = new Date(),
): PlanChangeDecision {
  const target = (targetPlan || '').toLowerCase()
  if (!isPaidPlan(target)) return { action: 'noop' }
  if (!sub) {
    return client.isTwinrApp ? { action: 'purchase' } : { action: 'web_store_prompt' }
  }
  if (sub.subscription_type === target) return { action: 'noop' }
  if (isLifetimePremiumAccount(sub)) return { action: 'lifetime_full_access' }

  if (isActiveStoreSubscription(sub, now)) {
    const platform = (sub.store_platform || '').toLowerCase()
    const iosStore = platform === 'ios' || (!platform && Boolean(sub.original_transaction_id) && !sub.purchase_token)
    if (client.isTwinrApp && client.isIos && iosStore) {
      const direction = planRank(target) > planRank(sub.subscription_type) ? 'upgrade' : 'downgrade'
      return {
        action: 'confirm_ios_change',
        direction,
        overLimit: direction === 'downgrade' && usageExceedsPlanLimits(sub, target),
      }
    }
    const store: 'android' | 'ios' = iosStore ? 'ios' : 'android'
    return {
      action: 'block_store_change',
      store,
      playUrl: googlePlaySubscriptionsUrl(resolveStoreProductId(sub)),
    }
  }

  return client.isTwinrApp ? { action: 'purchase' } : { action: 'web_store_prompt' }
}
