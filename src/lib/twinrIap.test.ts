import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  captureIapReturnFromUrl,
  clearPendingIapReturn,
  getPendingIapReturn,
  isTwinrApp,
  startTwinrPurchase,
  TWINR_PRODUCT_IDS,
} from './twinrIap'

const ORIGINAL_UA = window.navigator.userAgent

describe('Twinr IAP helpers', () => {
  afterEach(() => {
    clearPendingIapReturn()
    vi.unstubAllGlobals()
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: ORIGINAL_UA,
    })
    delete (window as Window & { twinr_iap_purchase?: unknown }).twinr_iap_purchase
    delete (window as Window & { twinr_identify?: unknown }).twinr_identify
  })

  it('maps paid plans to the Twinr 1.13 product IDs', () => {
    expect(TWINR_PRODUCT_IDS).toEqual({
      basic: 'TWIAP233',
      pro: 'TWIAP18',
      premium: 'TWIAP458',
    })
  })

  it('detects the Twinr app from the JS bridge or the mobile user agent', () => {
    expect(isTwinrApp()).toBe(false)

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 twnr_mobile_app_agent',
    })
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
    ;(window as Window & { twinr_iap_purchase?: typeof purchase }).twinr_iap_purchase = purchase
    ;(window as Window & { twinr_identify?: typeof identify }).twinr_identify = identify

    await startTwinrPurchase('premium', { id: 'user-1', email: 'chef@restos.app' })

    expect(identify).toHaveBeenCalledWith({ user_id: 'user-1', email: 'chef@restos.app' })
    expect(purchase).toHaveBeenCalledWith('TWIAP458')
  })
})
