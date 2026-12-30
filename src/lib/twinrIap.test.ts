import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  APP_STORE_URL,
  captureIapReturnFromUrl,
  clearPendingIapReturn,
  getPendingIapReturn,
  GOOGLE_PLAY_URL,
  isTwinrApp,
  startTwinrPurchase,
  TWINR_PRODUCT_IDS,
} from './twinrIap'

const ORIGINAL_UA = window.navigator.userAgent
const ORIGINAL_LOCATION = window.location

type TwinrTestWindow = Window & {
  twinr_iap_purchase?: unknown
  twinr_identify?: unknown
  flutter_inappwebview?: unknown
}

function clearWindowTwinrBindings() {
  const w = window as TwinrTestWindow
  delete w.twinr_iap_purchase
  delete w.twinr_identify
  delete w.flutter_inappwebview
}

function mockLocation() {
  const locationMock = { href: 'http://localhost:3000/', search: '', assign: vi.fn() }
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: locationMock,
  })
  return locationMock
}

describe('Twinr IAP helpers', () => {
  afterEach(() => {
    clearPendingIapReturn()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: ORIGINAL_UA,
    })
    clearWindowTwinrBindings()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: ORIGINAL_LOCATION,
    })
  })

  it('maps paid plans to the Twinr 1.13 product IDs', () => {
    expect(TWINR_PRODUCT_IDS).toEqual({
      basic: 'TWIAP233',
      pro: 'TWIAP18',
      premium: 'TWIAP458',
    })
  })

  it('exposes the official App Store and Google Play listing URLs', () => {
    expect(APP_STORE_URL).toBe('https://apps.apple.com/app/restos/id6756174815')
    expect(GOOGLE_PLAY_URL).toBe('https://play.google.com/store/apps/details?id=com.restora1.app')
    expect(APP_STORE_URL).not.toContain('restos-app.vercel.app')
    expect(GOOGLE_PLAY_URL).not.toContain('restos-app.vercel.app')
  })

  it('detects the Twinr app from the JS bridge or the mobile user agent', () => {
    expect(isTwinrApp()).toBe(false)

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 twnr_mobile_app_agent',
    })
    expect(isTwinrApp()).toBe(true)
  })

  it('detects Twinr from window.flutter_inappwebview.callHandler', () => {
    ;(window as TwinrTestWindow).flutter_inappwebview = {
      callHandler: vi.fn(),
    }
    expect(isTwinrApp()).toBe(true)
  })

  it('captures iap_claim return parameters and strips them from the URL', () => {
    window.history.replaceState({}, '', '/?iap_claim=ABC123&plan=pro&keep=1')
    captureIapReturnFromUrl()

    expect(getPendingIapReturn()).toEqual({
      claimToken: 'abc123',
      success: false,
      plan: 'pro',
    })
    expect(window.location.search).toBe('?keep=1')
  })

  it('starts a native purchase with the mapped Twinr product ID', () => {
    const purchase = vi.fn()
    const identify = vi.fn()
    ;(window as TwinrTestWindow).twinr_iap_purchase = purchase
    ;(window as TwinrTestWindow).twinr_identify = identify

    const result = startTwinrPurchase('premium', { id: 'user-1', email: 'chef@restos.app' })

    expect(result).toEqual({ ok: true, method: 'twinr_iap_purchase' })
    expect(identify).toHaveBeenCalledWith({ user_id: 'user-1', email: 'chef@restos.app' })
    expect(purchase).toHaveBeenCalledWith('TWIAP458')
  })

  it('prefers documented twinr_iap_purchase over the Flutter bridge', () => {
    const purchase = vi.fn()
    const callHandler = vi.fn().mockResolvedValue(true)
    ;(window as TwinrTestWindow).twinr_iap_purchase = purchase
    ;(window as TwinrTestWindow).flutter_inappwebview = { callHandler }

    const result = startTwinrPurchase('basic')

    expect(result).toEqual({ ok: true, method: 'twinr_iap_purchase' })
    expect(purchase).toHaveBeenCalledWith('TWIAP233')
    expect(callHandler).not.toHaveBeenCalled()
  })

  it('does not treat a silent Flutter iapPurchase handler as a started purchase', () => {
    const callHandler = vi.fn().mockResolvedValue(null)
    ;(window as TwinrTestWindow).flutter_inappwebview = { callHandler }
    const locationMock = mockLocation()

    const result = startTwinrPurchase('basic')

    expect(callHandler).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, method: 'inapppurchase_url' })
    expect(locationMock.href).toBe('inapppurchase://twinr.dev?product_id=TWIAP233')
  })

  it('falls back to the inapppurchase:// URL when JS handlers are unavailable', () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 twnr_mobile_app_agent',
    })
    const locationMock = mockLocation()

    const result = startTwinrPurchase('premium')

    expect(result).toEqual({ ok: true, method: 'inapppurchase_url' })
    expect(locationMock.href).toBe('inapppurchase://twinr.dev?product_id=TWIAP458')
  })

  it('falls back to inapppurchase:// when twinr_iap_purchase throws', () => {
    const purchase = vi.fn(() => {
      throw new Error('bridge missing')
    })
    ;(window as TwinrTestWindow).twinr_iap_purchase = purchase
    const locationMock = mockLocation()

    const result = startTwinrPurchase('pro')

    expect(purchase).toHaveBeenCalledWith('TWIAP18')
    expect(result).toEqual({ ok: true, method: 'inapppurchase_url' })
    expect(locationMock.href).toBe('inapppurchase://twinr.dev?product_id=TWIAP18')
  })

  it('starts the purchase even if identify never resolves', () => {
    const purchase = vi.fn()
    const identify = vi.fn(() => new Promise(() => undefined))
    ;(window as TwinrTestWindow).twinr_iap_purchase = purchase
    ;(window as TwinrTestWindow).twinr_identify = identify

    const result = startTwinrPurchase('premium', { id: 'user-1', email: 'chef@restos.app' })

    expect(identify).toHaveBeenCalled()
    expect(purchase).toHaveBeenCalledWith('TWIAP458')
    expect(result.ok).toBe(true)
  })

  it('never invokes Stripe Checkout from the Twinr purchase helper or plans UI', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const purchase = vi.fn()
    ;(window as TwinrTestWindow).twinr_iap_purchase = purchase

    startTwinrPurchase('basic', { id: 'user-1', email: 'chef@restos.app' })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(purchase).toHaveBeenCalledWith('TWIAP233')
    const helperSource = readFileSync(resolve(__dirname, 'twinrIap.ts'), 'utf8')
    const plansSource = readFileSync(resolve(__dirname, '../components/SubscriptionManager.tsx'), 'utf8')
    expect(helperSource).not.toMatch(/create-checkout-session|stripe\.com|checkout\.stripe/)
    expect(helperSource).not.toMatch(/callHandler\(['"]iapPurchase['"]/)
    expect(plansSource).not.toMatch(/create-checkout-session|create-portal-session/)
    expect(plansSource).toContain('APP_STORE_URL')
    expect(plansSource).toContain('GOOGLE_PLAY_URL')
    expect(plansSource).toContain('errorPurchaseStart')
    expect(plansSource).toContain('TWINR_PURCHASE_START_TIMEOUT_MS')
  })
})

describe('Twinr lexical twinr_iap_purchase binding', () => {
  it('detects and invokes a top-level const that is not attached to window', () => {
    const purchase = vi.fn()
    ;(globalThis as { __twinrPurchaseSpy?: typeof purchase }).__twinrPurchaseSpy = purchase
    vm.runInThisContext(`
      const twinr_iap_purchase = (...args) => globalThis.__twinrPurchaseSpy(...args);
    `)

    expect((window as TwinrTestWindow).twinr_iap_purchase).toBeUndefined()
    expect(isTwinrApp()).toBe(true)

    const result = startTwinrPurchase('pro', { id: 'user-2', email: 'chef@restos.app' })
    expect(result).toEqual({ ok: true, method: 'twinr_iap_purchase' })
    expect(purchase).toHaveBeenCalledWith('TWIAP18')
  })
})
