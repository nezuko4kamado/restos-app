// Twinr native In-App Purchase helpers (RESTOS Android/iOS apps built with Twinr).
// Docs: https://help.twinr.dev/monetisation/in-app-purchase-iap

export type PaidPlan = 'basic' | 'pro' | 'premium'

// Twinr-generated product IDs (Twinr 1.13)
export const TWINR_PRODUCT_IDS = { basic: 'TWIAP233', pro: 'TWIAP18', premium: 'TWIAP458' } as const

type TwinrWindow = Window & {
  twinr_iap_purchase?: (productId: string) => unknown
  twinr_identify?: (info: { user_id: string; email?: string }) => unknown
}

/** True when RESTOS runs inside the Twinr mobile app (never use Stripe Checkout there). */
export function isTwinrApp(): boolean {
  if (typeof window === 'undefined') return false
  const w = window as TwinrWindow
  if (typeof w.twinr_iap_purchase === 'function') return true
  try {
    return /twnr_mobile_app_agent/i.test(navigator.userAgent || '')
  } catch {
    return false
  }
}

/** Tells Twinr who is signed in, so the purchase webhook can attribute the purchase. */
export async function identifyTwinrUser(user?: { id?: string; email?: string | null }): Promise<void> {
  if (!user?.id || typeof window === 'undefined') return
  const w = window as TwinrWindow
  if (typeof w.twinr_identify !== 'function') return
  try {
    await Promise.resolve(w.twinr_identify({ user_id: user.id, email: user.email ?? undefined }))
  } catch (err) {
    console.warn('[Twinr IAP] twinr_identify failed:', err)
  }
}

/** Starts the native store purchase flow for a plan. */
export async function startTwinrPurchase(
  plan: PaidPlan,
  user?: { id?: string; email?: string | null },
): Promise<void> {
  const w = window as TwinrWindow
  const productId = TWINR_PRODUCT_IDS[plan]

  await identifyTwinrUser(user)

  if (typeof w.twinr_iap_purchase === 'function') {
    w.twinr_iap_purchase(productId)
    return
  }
  window.location.href = 'inapppurchase://twinr.dev?product_id=' + productId
}

// ── Return from a Twinr purchase ────────────────────────────────────────────
// The webhook answers Twinr with load_url "https://restos-app.vercel.app/?iap_claim=<token>&plan=<plan>"
// (or "/app?iap=success&plan=<plan>" when the user was identified directly).
// Logged-in visitors of "/" are redirected to "/app" with <Navigate to="/app">, which drops the
// query string, so we capture the parameters synchronously when this module is first imported
// (before React renders) and keep them in sessionStorage until they are handled.

export interface IapReturn {
  claimToken: string | null
  success: boolean
  plan: string | null
}

const STORAGE_KEY = 'restos_iap_return'
export const IAP_RETURN_EVENT = 'restos:iap-return'
export const SUBSCRIPTION_REFRESH_EVENT = 'restos:subscription-refresh'

function readStored(): IapReturn | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as IapReturn) : null
  } catch {
    return null
  }
}

export function getPendingIapReturn(): IapReturn | null {
  return readStored()
}

export function clearPendingIapReturn(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

/** Captures ?iap_claim= / ?iap=success from the current URL and strips them from the address bar. */
export function captureIapReturnFromUrl(): void {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    const claimToken = url.searchParams.get('iap_claim')
    const success = url.searchParams.get('iap') === 'success'
    if (!claimToken && !success) return

    const plan = url.searchParams.get('plan')
    const value: IapReturn = {
      claimToken: claimToken ? claimToken.trim().toLowerCase() : null,
      success,
      plan,
    }
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    } catch {
      /* ignore */
    }

    url.searchParams.delete('iap_claim')
    url.searchParams.delete('iap')
    url.searchParams.delete('plan')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    window.dispatchEvent(new Event(IAP_RETURN_EVENT))
  } catch (err) {
    console.warn('[Twinr IAP] Could not read return parameters:', err)
  }
}

captureIapReturnFromUrl()
