// Twinr native In-App Purchase helpers (RESTOS Android/iOS apps built with Twinr).
// Docs: https://help.twinr.dev/monetisation/in-app-purchase-iap

export type PaidPlan = 'basic' | 'pro' | 'premium'

// Twinr-generated product IDs (Twinr 1.13)
export const TWINR_PRODUCT_IDS = { basic: 'TWIAP233', pro: 'TWIAP18', premium: 'TWIAP458' } as const

export const APP_STORE_URL = 'https://apps.apple.com/app/restos/id6756174815'
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.restora1.app'

type TwinrPurchaseFn = (productId: string) => unknown
type TwinrIdentifyFn = (info: { user_id: string; email?: string }) => unknown

type FlutterInAppWebView = {
  callHandler?: (handlerName: string, ...args: unknown[]) => unknown
}

type TwinrWindow = Window & {
  twinr_iap_purchase?: TwinrPurchaseFn
  twinr_identify?: TwinrIdentifyFn
  flutter_inappwebview?: FlutterInAppWebView
}

// Twinr injects these as top-level `const` bindings, which are NOT attached to `window`.
declare const twinr_iap_purchase: TwinrPurchaseFn | undefined
declare const twinr_identify: TwinrIdentifyFn | undefined

function getFlutterBridge(): FlutterInAppWebView | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    const bridge = (window as TwinrWindow).flutter_inappwebview
    if (bridge && typeof bridge.callHandler === 'function') return bridge
  } catch {
    /* ignore */
  }
  return undefined
}

/** Safe lookup of Twinr's lexical `twinr_iap_purchase` (top-level const, not on window). */
function getLexicalTwinrIapPurchase(): TwinrPurchaseFn | undefined {
  try {
    if (typeof twinr_iap_purchase === 'function') return twinr_iap_purchase
  } catch {
    // ReferenceError when the injected binding is missing or the snippet failed to parse
  }
  return undefined
}

function getWindowTwinrIapPurchase(): TwinrPurchaseFn | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    const fn = (window as TwinrWindow).twinr_iap_purchase
    if (typeof fn === 'function') return fn
  } catch {
    /* ignore */
  }
  return undefined
}

function getLexicalTwinrIdentify(): TwinrIdentifyFn | undefined {
  try {
    if (typeof twinr_identify === 'function') return twinr_identify
  } catch {
    /* ignore */
  }
  return undefined
}

function getWindowTwinrIdentify(): TwinrIdentifyFn | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    const fn = (window as TwinrWindow).twinr_identify
    if (typeof fn === 'function') return fn
  } catch {
    /* ignore */
  }
  return undefined
}

function hasTwinrUserAgent(): boolean {
  try {
    return /twnr_mobile_app_agent/i.test(navigator.userAgent || '')
  } catch {
    return false
  }
}

/**
 * True when RESTOS runs inside the Twinr mobile app.
 * Build 26 exposes `window.flutter_inappwebview.callHandler` even when
 * `window.twinr_iap_purchase` is missing (injected as a top-level const)
 * and the custom Twinr User-Agent is off.
 */
export function isTwinrApp(): boolean {
  if (typeof window === 'undefined') return false
  if (getFlutterBridge()) return true
  if (getLexicalTwinrIapPurchase()) return true
  if (getWindowTwinrIapPurchase()) return true
  return hasTwinrUserAgent()
}

async function invokeNativeHandler(productId: string): Promise<boolean> {
  const bridge = getFlutterBridge()
  if (!bridge?.callHandler) return false
  try {
    await Promise.resolve(bridge.callHandler('iapPurchase', productId))
    return true
  } catch (err) {
    console.warn('[Twinr IAP] flutter_inappwebview.callHandler(iapPurchase) failed:', err)
    return false
  }
}

async function invokePurchaseFn(fn: TwinrPurchaseFn | undefined, productId: string): Promise<boolean> {
  if (!fn) return false
  try {
    await Promise.resolve(fn(productId))
    return true
  } catch (err) {
    console.warn('[Twinr IAP] twinr_iap_purchase failed:', err)
    return false
  }
}

function openTwinrPurchaseUrl(productId: string): void {
  const url = 'inapppurchase://twinr.dev?product_id=' + productId
  try {
    window.location.href = url
  } catch (err) {
    console.warn('[Twinr IAP] Could not open native purchase URL:', err)
    try {
      window.location.assign(url)
    } catch (assignErr) {
      console.warn('[Twinr IAP] location.assign fallback failed:', assignErr)
    }
  }
}

/** Tells Twinr who is signed in, so the purchase webhook can attribute the purchase. */
export async function identifyTwinrUser(user?: { id?: string; email?: string | null }): Promise<void> {
  if (!user?.id || typeof window === 'undefined') return
  const payload = { user_id: user.id, email: user.email ?? undefined }
  const identify = getWindowTwinrIdentify() ?? getLexicalTwinrIdentify()
  if (!identify) return
  try {
    await Promise.resolve(identify(payload))
  } catch (err) {
    console.warn('[Twinr IAP] twinr_identify failed:', err)
  }
}

/**
 * Starts the native store purchase flow for a plan.
 * Tries the Flutter JS bridge first (build 26), then Twinr's JS helpers,
 * then the `inapppurchase://` URL scheme. Never throws to the caller.
 */
export async function startTwinrPurchase(
  plan: PaidPlan,
  user?: { id?: string; email?: string | null },
): Promise<void> {
  const productId = TWINR_PRODUCT_IDS[plan]

  try {
    await identifyTwinrUser(user)
  } catch (err) {
    console.warn('[Twinr IAP] identify before purchase failed:', err)
  }

  if (await invokeNativeHandler(productId)) return
  if (await invokePurchaseFn(getLexicalTwinrIapPurchase(), productId)) return
  if (await invokePurchaseFn(getWindowTwinrIapPurchase(), productId)) return

  openTwinrPurchaseUrl(productId)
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
