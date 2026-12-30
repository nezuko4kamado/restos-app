import { supabase, isSupabaseConfigured, getCurrentUser } from './supabase'
import { getLimitsForPlan } from './subscriptionService'
import { isLifetimePremiumAccount } from './planChangeGuard'

export type PlanVisibilitySummary = {
  subscription_type: string
  products_limit: number
  invoices_limit: number
  invoices_visibility_limit: number
  is_unlimited: boolean
  products_total: number
  products_visible: number
  products_hidden: number
  invoices_total: number
  invoices_visible: number
  invoices_hidden: number
  invoices_this_month: number
}

type RecencyProduct = {
  id: string
  updated_at?: string | null
  last_price_change?: string | null
  created_at?: string | null
}

type RecencyInvoice = {
  id: string
  created_at?: string | null
  date?: string | null
}

let summaryCache: { at: number; value: PlanVisibilitySummary } | null = null
const SUMMARY_CACHE_MS = 4000

export function invalidatePlanVisibilityCache() {
  summaryCache = null
}

const EMPTY_SUMMARY: PlanVisibilitySummary = {
  subscription_type: 'premium',
  products_limit: -1,
  invoices_limit: -1,
  invoices_visibility_limit: -1,
  is_unlimited: true,
  products_total: 0,
  products_visible: 0,
  products_hidden: 0,
  invoices_total: 0,
  invoices_visible: 0,
  invoices_hidden: 0,
  invoices_this_month: 0,
}

function timestampValue(value?: string | null): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function productRecencyMs(product: RecencyProduct): number {
  return Math.max(
    timestampValue(product.updated_at),
    timestampValue(product.last_price_change),
    timestampValue(product.created_at),
  )
}

export function invoiceRecencyMs(invoice: RecencyInvoice): number {
  return Math.max(timestampValue(invoice.created_at), timestampValue(invoice.date))
}

export function selectVisibleProducts<T extends RecencyProduct>(products: T[], limit: number): T[] {
  if (limit === -1 || products.length <= limit) return products
  return [...products]
    .sort((a, b) => {
      const delta = productRecencyMs(b) - productRecencyMs(a)
      if (delta !== 0) return delta
      return b.id.localeCompare(a.id)
    })
    .slice(0, Math.max(limit, 0))
}

export function selectVisibleInvoices<T extends RecencyInvoice>(invoices: T[], limit: number): T[] {
  if (limit === -1 || invoices.length <= limit) return invoices
  return [...invoices]
    .sort((a, b) => {
      const createdDelta = timestampValue(b.created_at) - timestampValue(a.created_at)
      if (createdDelta !== 0) return createdDelta
      const dateDelta = timestampValue(b.date) - timestampValue(a.date)
      if (dateDelta !== 0) return dateDelta
      return b.id.localeCompare(a.id)
    })
    .slice(0, Math.max(limit, 0))
}

export function invoiceVisibilityLimitForPlan(plan?: string | null): number {
  const normalized = (plan || 'free').toLowerCase()
  return normalized === 'free' ? 10 : -1
}

export function hiddenCountsFromTotals(
  productsTotal: number,
  invoicesTotal: number,
  productsLimit: number,
  invoicesVisibilityLimit: number,
): Pick<PlanVisibilitySummary, 'products_visible' | 'products_hidden' | 'invoices_visible' | 'invoices_hidden'> {
  const productsVisible = productsLimit === -1 ? productsTotal : Math.min(productsTotal, Math.max(productsLimit, 0))
  const invoicesVisible = invoicesVisibilityLimit === -1
    ? invoicesTotal
    : Math.min(invoicesTotal, Math.max(invoicesVisibilityLimit, 0))
  return {
    products_visible: productsVisible,
    products_hidden: Math.max(productsTotal - productsVisible, 0),
    invoices_visible: invoicesVisible,
    invoices_hidden: Math.max(invoicesTotal - invoicesVisible, 0),
  }
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function parsePlanVisibilitySummary(data: unknown): PlanVisibilitySummary | null {
  if (!data || typeof data !== 'object') return null
  const row = data as Record<string, unknown>
  const subscription_type = String(row.subscription_type || 'free')
  const invoices_total = asNumber(row.invoices_total)
  const invoices_visibility_limit = row.invoices_visibility_limit === undefined
    ? invoiceVisibilityLimitForPlan(subscription_type)
    : asNumber(row.invoices_visibility_limit, -1)
  const invoicesVisible = invoices_visibility_limit === -1
    ? invoices_total
    : asNumber(row.invoices_visible)
  return {
    subscription_type,
    products_limit: asNumber(row.products_limit, 150),
    invoices_limit: asNumber(row.invoices_limit, 10),
    invoices_visibility_limit,
    is_unlimited: Boolean(row.is_unlimited),
    products_total: asNumber(row.products_total),
    products_visible: asNumber(row.products_visible),
    products_hidden: asNumber(row.products_hidden),
    invoices_total,
    invoices_visible: invoicesVisible,
    invoices_hidden: invoices_visibility_limit === -1 ? 0 : asNumber(row.invoices_hidden),
    invoices_this_month: asNumber(row.invoices_this_month),
  }
}

async function fetchSubscriptionPlan(): Promise<{
  subscription_type: string
  current_period_end?: string | null
  products_limit?: number | null
  invoices_limit?: number | null
} | null> {
  let user: { id: string } | null = null
  try {
    user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null
  } catch {
    user = (await supabase.auth.getUser()).data.user
  }
  if (!user) return null
  const { data } = await supabase
    .from('user_subscriptions')
    .select('subscription_type, current_period_end, products_limit, invoices_limit')
    .eq('user_id', user.id)
    .maybeSingle()
  return data
}

export async function fetchPlanVisibilitySummary(): Promise<PlanVisibilitySummary> {
  try {
    if (typeof isSupabaseConfigured === 'function' && !isSupabaseConfigured()) return EMPTY_SUMMARY
  } catch {
    // Vitest mocks may omit this export; continue with the live client.
  }
  if (summaryCache && Date.now() - summaryCache.at < SUMMARY_CACHE_MS) {
    return summaryCache.value
  }

  let summary: PlanVisibilitySummary
  try {
    const rpc = supabase?.rpc?.bind(supabase)
    if (!rpc) throw new Error('rpc unavailable')
    const { data, error } = await rpc('get_plan_visibility_summary')
    if (!error) {
      const parsed = parsePlanVisibilitySummary(data)
      if (parsed) {
        summaryCache = { at: Date.now(), value: parsed }
        return parsed
      }
    }
  } catch (error) {
    console.warn('[planVisibility] RPC unavailable, using client fallback:', error)
  }

  try {
    summary = await computePlanVisibilitySummaryFallback()
  } catch (error) {
    console.warn('[planVisibility] Fallback summary failed:', error)
    summary = EMPTY_SUMMARY
  }
  summaryCache = { at: Date.now(), value: summary }
  return summary
}

async function computePlanVisibilitySummaryFallback(): Promise<PlanVisibilitySummary> {
  let user: { id: string } | null = null
  try {
    user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null
  } catch {
    user = null
  }
  if (!user) {
    const { data } = await supabase.auth.getUser()
    user = data.user
  }
  if (!user) return EMPTY_SUMMARY

  const subscription = await fetchSubscriptionPlan()
  const lifetime = isLifetimePremiumAccount(subscription)
  const planName = lifetime ? 'premium' : (subscription?.subscription_type || 'free')
  const planLimits = lifetime
    ? { products: -1, invoices: -1 }
    : getLimitsForPlan(planName)
  const invoicesVisibilityLimit = lifetime ? -1 : invoiceVisibilityLimitForPlan(planName)

  const [{ count: productsTotal }, { count: invoicesTotal }, monthly] = await Promise.all([
    supabase.from('products').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
    supabase.from('app_43909_invoices').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
    supabase
      .from('app_43909_invoices')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('created_at', new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()),
  ])

  const products_total = productsTotal ?? 0
  const invoices_total = invoicesTotal ?? 0
  const hidden = hiddenCountsFromTotals(
    products_total,
    invoices_total,
    planLimits.products,
    invoicesVisibilityLimit,
  )

  return {
    subscription_type: planName,
    products_limit: planLimits.products,
    invoices_limit: planLimits.invoices,
    invoices_visibility_limit: invoicesVisibilityLimit,
    is_unlimited: planLimits.products === -1 && invoicesVisibilityLimit === -1,
    products_total,
    invoices_total,
    invoices_this_month: monthly.count ?? 0,
    ...hidden,
  }
}

async function loadVisibleProductIds(limit: number): Promise<Set<string> | null> {
  let user: { id: string } | null = null
  try {
    user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null
  } catch {
    user = (await supabase.auth.getUser()).data.user
  }
  if (!user) return null
  const { data, error } = await supabase
    .from('products')
    .select('id, updated_at, last_price_change, created_at')
    .eq('user_id', user.id)
  if (error || !data) return null
  return new Set(selectVisibleProducts(data, limit).map((product) => product.id))
}

async function loadVisibleInvoiceIds(limit: number): Promise<Set<string> | null> {
  let user: { id: string } | null = null
  try {
    user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null
  } catch {
    user = (await supabase.auth.getUser()).data.user
  }
  if (!user) return null
  const { data, error } = await supabase
    .from('app_43909_invoices')
    .select('id, created_at, date')
    .eq('user_id', user.id)
  if (error || !data) return null
  return new Set(selectVisibleInvoices(data, limit).map((invoice) => invoice.id))
}

export async function filterProductsForCurrentPlan<T extends RecencyProduct>(products: T[]): Promise<T[]> {
  if (!products.length) return products
  const summary = await fetchPlanVisibilitySummary()
  if (summary.is_unlimited || summary.products_limit === -1 || summary.products_hidden <= 0) {
    return products
  }
  try {
    const visibleIds = await loadVisibleProductIds(summary.products_limit)
    if (visibleIds) return products.filter((product) => visibleIds.has(product.id))
  } catch (error) {
    console.warn('[planVisibility] Could not load visible product ids:', error)
  }
  return selectVisibleProducts(products, summary.products_limit)
}

export async function filterInvoicesForCurrentPlan<T extends RecencyInvoice>(invoices: T[]): Promise<T[]> {
  if (!invoices.length) return invoices
  const summary = await fetchPlanVisibilitySummary()
  if (
    summary.is_unlimited
    || summary.invoices_visibility_limit === -1
    || summary.invoices_hidden <= 0
  ) {
    return invoices
  }
  try {
    const visibleIds = await loadVisibleInvoiceIds(summary.invoices_visibility_limit)
    if (visibleIds) return invoices.filter((invoice) => visibleIds.has(invoice.id))
  } catch (error) {
    console.warn('[planVisibility] Could not load visible invoice ids:', error)
  }
  return selectVisibleInvoices(invoices, summary.invoices_visibility_limit)
}

export function planDisplayNameKey(plan: string): string {
  switch ((plan || 'free').toLowerCase()) {
    case 'basic':
      return 'planVisibility.planBasic'
    case 'pro':
      return 'planVisibility.planPro'
    case 'premium':
    case 'paid':
      return 'planVisibility.planPremium'
    default:
      return 'planVisibility.planFree'
  }
}
