import { describe, expect, it } from 'vitest'
import {
  shouldApplyStoreLifecycleEvent,
  shouldDeferIosTwinrDowngrade,
} from '../../supabase/functions/_shared/storeSubscriptionMatch'

const currentAndroid = {
  store_platform: 'android',
  purchase_token: 'token-current',
  original_transaction_id: null,
  subscription_type: 'premium',
  status: 'active',
  current_period_end: '2027-01-20T00:00:00.000Z',
}

const currentIos = {
  store_platform: 'ios',
  purchase_token: null,
  original_transaction_id: 'orig-current',
  subscription_type: 'premium',
  status: 'active',
  current_period_end: '2027-01-20T00:00:00.000Z',
}

describe('store subscription event matching', () => {
  it('applies a Google renew when the purchase token is the current one', () => {
    expect(
      shouldApplyStoreLifecycleEvent(currentAndroid, {
        platform: 'android',
        purchase_token: 'token-current',
      }),
    ).toEqual({ apply: true, reason: 'purchase_token_match' })
  })

  it('ignores a Google expire/cancel for an older purchase token', () => {
    expect(
      shouldApplyStoreLifecycleEvent(currentAndroid, {
        platform: 'android',
        purchase_token: 'token-old',
      }),
    ).toEqual({ apply: false, reason: 'purchase_token_mismatch' })
  })

  it('applies a Google event when the linked purchase token matches the current token', () => {
    expect(
      shouldApplyStoreLifecycleEvent(currentAndroid, {
        platform: 'android',
        purchase_token: 'token-new',
        linked_purchase_token: 'token-current',
      }),
    ).toEqual({ apply: true, reason: 'purchase_token_match' })
  })

  it('allows a newer Google purchase to replace the current subscription', () => {
    expect(
      shouldApplyStoreLifecycleEvent(currentAndroid, {
        platform: 'android',
        purchase_token: 'token-new',
        is_new_purchase: true,
      }),
    ).toEqual({ apply: true, reason: 'new_purchase_replaces_current' })
  })

  it('ignores an Apple expire for a different original transaction', () => {
    expect(
      shouldApplyStoreLifecycleEvent(currentIos, {
        platform: 'ios',
        original_transaction_id: 'orig-old',
      }),
    ).toEqual({ apply: false, reason: 'original_transaction_id_mismatch' })
  })

  it('applies an Apple renew for the current original transaction', () => {
    expect(
      shouldApplyStoreLifecycleEvent(currentIos, {
        platform: 'ios',
        original_transaction_id: 'orig-current',
      }),
    ).toEqual({ apply: true, reason: 'original_transaction_id_match' })
  })

  it('ignores a cross-platform event against the current store', () => {
    expect(
      shouldApplyStoreLifecycleEvent(currentAndroid, {
        platform: 'ios',
        original_transaction_id: 'orig-current',
      }),
    ).toEqual({ apply: false, reason: 'platform_mismatch' })
  })

  it('defers a Twinr iOS webhook that reports a lower plan while Apple is still active', () => {
    expect(shouldDeferIosTwinrDowngrade(currentIos, 'basic', 'ios', new Date('2026-12-30T00:00:00.000Z'))).toBe(true)
  })

  it('does not defer an iOS upgrade or an Android purchase', () => {
    expect(shouldDeferIosTwinrDowngrade(currentIos, 'premium', 'ios')).toBe(false)
    expect(shouldDeferIosTwinrDowngrade(currentAndroid, 'basic', 'android')).toBe(false)
    expect(
      shouldDeferIosTwinrDowngrade(
        { ...currentIos, subscription_type: 'basic' },
        'premium',
        'ios',
      ),
    ).toBe(false)
  })
})
