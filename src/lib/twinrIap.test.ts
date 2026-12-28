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

  it('starts a native purchase with the mapped Twinr product ID', async () => {
    const purchase = vi.fn()
    const identify = vi.fn()
    ;(window as TwinrTestWindow).twinr_iap_purchase = purchase
    ;(window as TwinrTestWindow).twinr_identify = identify

    await startTwinrPurchase('premium', { id: 'user-1', email: 'chef@restos.app' })

    expect(identify).toHaveBeenCalledWith({ user_id: 'user-1', email: 'chef@restos.app' })
    expect(purchase).toHaveBeenCalledWith('TWIAP458')
  })

  it('invokes flutter_inappwebview.callHandler("iapPurchase", productId)', async () => {
    const callHandler = vi.fn().mockResolvedValue(true)
    const identify = vi.fn()
    ;(window as TwinrTestWindow).flutter_inappwebview = { callHandler }
    ;(window as TwinrTestWindow).twinr_identify = identify

    await startTwinrPurchase('basic', { id: 'user-1', email: 'chef@restos.app' })

    expect(identify).toHaveBeenCalledWith({ user_id: 'user-1', email: 'chef@restos.app' })
    expect(callHandler).toHaveBeenCalledWith('iapPurchase', 'TWIAP233')
  })

  it('falls back to the inapppurchase:// URL when JS handlers are unavailable', async () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 twnr_mobile_app_agent',
    })

    const locationMock = { href: 'http://localhost:3000/', assign: vi.fn() }
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: locationMock,
    })

    await startTwinrPurchase('premium')

    expect(locationMock.href).toBe('inapppurchase://twinr.dev?product_id=TWIAP458')
  })

  it('falls back to inapppurchase:// when the Flutter handler throws', async () => {
    const callHandler = vi.fn().mockRejectedValue(new Error('handler missing'))
    ;(window as TwinrTestWindow).flutter_inappwebview = { callHandler }

    const locationMock = { href: 'http://localhost:3000/', assign: vi.fn() }
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: locationMock,
    })

    await expect(startTwinrPurchase('basic')).resolves.toBeUndefined()
    expect(callHandler).toHaveBeenCalledWith('iapPurchase', 'TWIAP233')
    expect(locationMock.href).toBe('inapppurchase://twinr.dev?product_id=TWIAP233')
  })

  it('never invokes Stripe Checkout from the Twinr purchase helper or plans UI', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const callHandler = vi.fn().mockResolvedValue(true)
    ;(window as TwinrTestWindow).flutter_inappwebview = { callHandler }

    await startTwinrPurchase('basic', { id: 'user-1', email: 'chef@restos.app' })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(callHandler).toHaveBeenCalledWith('iapPurchase', 'TWIAP233')
    const helperSource = readFileSync(resolve(__dirname, 'twinrIap.ts'), 'utf8')
    const plansSource = readFileSync(resolve(__dirname, '../components/SubscriptionManager.tsx'), 'utf8')
    expect(helperSource).not.toMatch(/create-checkout-session|stripe\.com|checkout\.stripe/)
    expect(plansSource).not.toMatch(/create-checkout-session|create-portal-session/)
    expect(plansSource).toContain('APP_STORE_URL')
    expect(plansSource).toContain('GOOGLE_PLAY_URL')
  })
})

describe('Twinr lexical twinr_iap_purchase binding', () => {
  it('detects and invokes a top-level const that is not attached to window', async () => {
    const purchase = vi.fn()
    ;(globalThis as { __twinrPurchaseSpy?: typeof purchase }).__twinrPurchaseSpy = purchase
    vm.runInThisContext(`
      const twinr_iap_purchase = (...args) => globalThis.__twinrPurchaseSpy(...args);
    `)

    expect((window as TwinrTestWindow).twinr_iap_purchase).toBeUndefined()
    expect(isTwinrApp()).toBe(true)

    await startTwinrPurchase('pro', { id: 'user-2', email: 'chef@restos.app' })
    expect(purchase).toHaveBeenCalledWith('TWIAP18')
  })
})
