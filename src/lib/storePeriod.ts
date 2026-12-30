export type StorePeriodRow = {
  subscription_type?: string | null
  store_platform?: string | null
  purchase_token?: string | null
  original_transaction_id?: string | null
  current_period_end?: string | null
}

export function isLifetimePremiumPeriod(row: StorePeriodRow | null | undefined): boolean {
  if (!row || row.subscription_type !== 'premium') return false
  if (row.store_platform || row.purchase_token || row.original_transaction_id) return false
  if (!row.current_period_end) return false
  const year = new Date(row.current_period_end).getUTCFullYear()
  return Number.isFinite(year) && year >= 2090
}

export function isStoreManagedPaidRow(row: StorePeriodRow | null | undefined): boolean {
  if (!row) return false
  const plan = (row.subscription_type || 'free').toLowerCase()
  if (plan === 'free') return false
  return Boolean(row.store_platform || row.purchase_token || row.original_transaction_id)
}

/**
 * Paid store subscriptions keep the store period. The frontend must not slide
 * current_period_end forward when a paid period has elapsed.
 */
export function shouldExtendPeriodOnExpiry(row: StorePeriodRow | null | undefined): boolean {
  if (!row) return true
  if (isLifetimePremiumPeriod(row)) return false
  if (isStoreManagedPaidRow(row)) return false
  return (row.subscription_type || 'free') === 'free'
}
