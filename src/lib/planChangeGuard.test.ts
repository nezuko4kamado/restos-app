import { describe, expect, it } from 'vitest'
import {
  decidePlanChange,
  googlePlaySubscriptionsUrl,
  isActiveStoreSubscription,
  isLifetimePremiumAccount,
  usageExceedsPlanLimits,
} from './planChangeGuard'

const NOW = new Date('2026-12-30T12:00:00.000Z')
const FUTURE = '2027-01-20T12:00:00.000Z'
const PAST = '2026-12-01T12:00:00.000Z'

const androidPremium = {
  subscription_type: 'premium',
  status: 'active',
  current_period_end: FUTURE,
  store_platform: 'android',
  store_product_id: 'restos_premium_monthly',
  purchase_token: 'token-premium',
  products_saved: 400,
  scans_used: 12,
  invoices_this_month: 8,
}

describe('plan change guard', () => {
  it('lets a free user buy a paid plan in the Twinr app', () => {
    expect(
      decidePlanChange(
        { subscription_type: 'free', status: 'active' },
        'basic',
        { isTwinrApp: true, isIos: false },
        NOW,
      ),
    ).toEqual({ action: 'purchase' })
  })

  it('sends a free web user to the store download prompt', () => {
    expect(
      decidePlanChange(
        { subscription_type: 'free', status: 'active' },
        'pro',
        { isTwinrApp: false, isIos: false },
        NOW,
      ),
    ).toEqual({ action: 'web_store_prompt' })
  })

  it('blocks Android premium to basic while the Play subscription is still active', () => {
    const decision = decidePlanChange(
      androidPremium,
      'basic',
      { isTwinrApp: true, isIos: false },
      NOW,
    )
    expect(decision.action).toBe('block_store_change')
    if (decision.action === 'block_store_change') {
      expect(decision.store).toBe('android')
      expect(decision.playUrl).toBe(
        'https://play.google.com/store/account/subscriptions?sku=restos_premium_monthly&package=com.restora1.app',
      )
    }
  })

  it('still blocks a canceled Android plan until the paid period ends', () => {
    expect(
      isActiveStoreSubscription(
        { ...androidPremium, cancel_at_period_end: true, status: 'active' },
        NOW,
      ),
    ).toBe(true)
    const decision = decidePlanChange(
      { ...androidPremium, cancel_at_period_end: true },
      'basic',
      { isTwinrApp: true, isIos: false },
      NOW,
    )
    expect(decision.action).toBe('block_store_change')
  })

  it('allows a new purchase after the Android period has expired', () => {
    expect(
      decidePlanChange(
        { ...androidPremium, current_period_end: PAST, status: 'canceled' },
        'basic',
        { isTwinrApp: true, isIos: false },
        NOW,
      ),
    ).toEqual({ action: 'purchase' })
  })

  it('blocks a web visitor who already has an active store subscription', () => {
    const decision = decidePlanChange(
      androidPremium,
      'basic',
      { isTwinrApp: false, isIos: false },
      NOW,
    )
    expect(decision.action).toBe('block_store_change')
  })

  it('lets iOS change plan through Apple and marks a downgrade', () => {
    const decision = decidePlanChange(
      {
        ...androidPremium,
        store_platform: 'ios',
        purchase_token: null,
        original_transaction_id: '1000000123',
      },
      'basic',
      { isTwinrApp: true, isIos: true },
      NOW,
    )
    expect(decision).toEqual({
      action: 'confirm_ios_change',
      direction: 'downgrade',
      overLimit: true,
    })
  })

  it('lets iOS upgrade immediately through Apple', () => {
    const decision = decidePlanChange(
      {
        subscription_type: 'basic',
        status: 'active',
        current_period_end: FUTURE,
        store_platform: 'ios',
        original_transaction_id: '1000000123',
        products_saved: 10,
      },
      'premium',
      { isTwinrApp: true, isIos: true },
      NOW,
    )
    expect(decision).toEqual({
      action: 'confirm_ios_change',
      direction: 'upgrade',
      overLimit: false,
    })
  })

  it('blocks an iOS device from starting a second purchase when the active store is Google Play', () => {
    const decision = decidePlanChange(
      androidPremium,
      'basic',
      { isTwinrApp: true, isIos: true },
      NOW,
    )
    expect(decision.action).toBe('block_store_change')
  })

  it('treats lifetime premium as already fully unlocked', () => {
    const lifetime = {
      subscription_type: 'premium',
      status: 'active',
      current_period_end: '2099-12-31T23:59:59.000Z',
    }
    expect(isLifetimePremiumAccount(lifetime)).toBe(true)
    expect(
      decidePlanChange(lifetime, 'basic', { isTwinrApp: true, isIos: false }, NOW),
    ).toEqual({ action: 'lifetime_full_access' })
  })

  it('builds the Google Play subscriptions URL for the current SKU', () => {
    expect(googlePlaySubscriptionsUrl('restos_pro_monthly')).toBe(
      'https://play.google.com/store/account/subscriptions?sku=restos_pro_monthly&package=com.restora1.app',
    )
  })

  it('detects usage above the lower plan limits', () => {
    expect(usageExceedsPlanLimits(androidPremium, 'basic')).toBe(true)
    expect(usageExceedsPlanLimits({ ...androidPremium, products_saved: 20 }, 'premium')).toBe(false)
  })
})
