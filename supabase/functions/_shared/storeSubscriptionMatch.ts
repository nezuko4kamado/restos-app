export type PaidPlan = 'basic' | 'pro' | 'premium'

export const PLAN_RANK: Record<string, number> = {
  free: 0,
  basic: 1,
  pro: 2,
  premium: 3,
}

export type CurrentStoreSubscription = {
  store_platform?: string | null
  store_product_id?: string | null
  purchase_token?: string | null
  original_transaction_id?: string | null
  subscription_type?: string | null
  status?: string | null
  current_period_end?: string | null
}

export type StoreLifecycleEvent = {
  platform: 'android' | 'ios'
  purchase_token?: string | null
  linked_purchase_token?: string | null
  original_transaction_id?: string | null
  /** Google SUBSCRIPTION_PURCHASED or Apple SUBSCRIBED / upgrade purchase. */
  is_new_purchase?: boolean
}

export type StoreMatchResult = {
  apply: boolean
  reason: string
}

function nonempty(value: string | null | undefined): string | null {
  const trimmed = (value || '').trim()
  return trimmed ? trimmed : null
}

export function planRank(plan: string | null | undefined): number {
  return PLAN_RANK[(plan || 'free').toLowerCase()] ?? 0
}

export function isActivePaidStoreSubscription(
  current: CurrentStoreSubscription | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!current) return false
  const plan = (current.subscription_type || 'free').toLowerCase()
  if (plan !== 'basic' && plan !== 'pro' && plan !== 'premium') return false
  if (current.current_period_end) {
    const end = new Date(current.current_period_end).getTime()
    if (Number.isFinite(end) && end <= now.getTime()) return false
  }
  return true
}

/**
 * Store lifecycle events (renew / cancel / expire / recover) may change the
 * user's plan only when they belong to the subscription currently stored on
 * the user row. A brand-new purchase may replace an older one.
 */
export function shouldApplyStoreLifecycleEvent(
  current: CurrentStoreSubscription | null | undefined,
  event: StoreLifecycleEvent,
): StoreMatchResult {
  if (event.is_new_purchase) {
    return { apply: true, reason: 'new_purchase_replaces_current' }
  }

  if (!current) {
    return { apply: false, reason: 'no_current_subscription_row' }
  }

  const currentPlatform = nonempty(current.store_platform)?.toLowerCase() ?? null
  if (currentPlatform && currentPlatform !== event.platform) {
    return { apply: false, reason: 'platform_mismatch' }
  }

  if (event.platform === 'android') {
    const currentToken = nonempty(current.purchase_token)
    const eventTokens = [event.purchase_token, event.linked_purchase_token]
      .map((token) => nonempty(token))
      .filter((token): token is string => Boolean(token))

    if (!currentToken) {
      if (currentPlatform === 'android' || !currentPlatform) {
        return { apply: true, reason: 'android_missing_current_token_same_platform' }
      }
      return { apply: false, reason: 'missing_current_purchase_token' }
    }
    if (eventTokens.includes(currentToken)) {
      return { apply: true, reason: 'purchase_token_match' }
    }
    return { apply: false, reason: 'purchase_token_mismatch' }
  }

  const currentOrig = nonempty(current.original_transaction_id)
  const eventOrig = nonempty(event.original_transaction_id)
  if (!currentOrig) {
    if (currentPlatform === 'ios' || !currentPlatform) {
      return { apply: true, reason: 'ios_missing_current_original_tx_same_platform' }
    }
    return { apply: false, reason: 'missing_current_original_transaction_id' }
  }
  if (eventOrig && eventOrig === currentOrig) {
    return { apply: true, reason: 'original_transaction_id_match' }
  }
  return { apply: false, reason: 'original_transaction_id_mismatch' }
}

/**
 * Apple applies downgrades at the next renewal. A Twinr success webhook that
 * reports a lower plan while an Apple subscription in the same group is still
 * active must not switch the stored plan immediately.
 */
export function shouldDeferIosTwinrDowngrade(
  current: CurrentStoreSubscription | null | undefined,
  incomingPlan: string,
  platform: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if ((platform || '').toLowerCase() !== 'ios') return false
  if (!isActivePaidStoreSubscription(current, now)) return false
  const currentPlatform = nonempty(current?.store_platform)?.toLowerCase()
  if (currentPlatform && currentPlatform !== 'ios') return false
  return planRank(incomingPlan) < planRank(current?.subscription_type)
}
