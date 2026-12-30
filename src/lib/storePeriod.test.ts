import { describe, expect, it } from 'vitest'
import { shouldExtendPeriodOnExpiry } from './storePeriod'

describe('store period expiry', () => {
  it('still lets a free plan roll to the end of the month', () => {
    expect(shouldExtendPeriodOnExpiry({ subscription_type: 'free' })).toBe(true)
  })

  it('does not extend an expired paid Google Play period', () => {
    expect(
      shouldExtendPeriodOnExpiry({
        subscription_type: 'premium',
        store_platform: 'android',
        purchase_token: 'token-1',
        current_period_end: '2026-12-01T00:00:00.000Z',
      }),
    ).toBe(false)
  })

  it('does not extend an expired paid App Store period', () => {
    expect(
      shouldExtendPeriodOnExpiry({
        subscription_type: 'pro',
        store_platform: 'ios',
        original_transaction_id: '1001',
      }),
    ).toBe(false)
  })

  it('does not rewrite a lifetime premium period', () => {
    expect(
      shouldExtendPeriodOnExpiry({
        subscription_type: 'premium',
        current_period_end: '2099-12-31T23:59:59.000Z',
      }),
    ).toBe(false)
  })
})
