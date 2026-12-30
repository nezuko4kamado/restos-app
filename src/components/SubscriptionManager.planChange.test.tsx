import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '@/lib/i18n'
import { SubscriptionManager } from './SubscriptionManager'

const invoke = vi.fn()
const getUser = vi.fn()
const toast = vi.fn()
const subscriptionRow = {
  current: null as Record<string, unknown> | null,
}

vi.mock('@/hooks/useSettings', () => ({
  useSettings: () => ({ settings: { defaultCurrency: 'EUR' } }),
}))

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast }),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: (...args: unknown[]) => getUser(...args),
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => {
            if (table === 'user_subscriptions' && subscriptionRow.current) {
              return { data: subscriptionRow.current, error: null }
            }
            return { data: null, error: { message: 'none', code: 'PGRST116' } }
          },
          maybeSingle: async () => ({ data: subscriptionRow.current, error: null }),
          gte: () => ({
            lte: async () => ({ count: 0, error: null }),
          }),
        }),
      }),
      insert: () => ({
        select: () => ({
          single: async () => ({ data: null, error: { message: 'skip' } }),
        }),
      }),
      update: () => ({
        eq: async () => ({ error: null }),
      }),
    }),
    functions: {
      invoke: (...args: unknown[]) => invoke(...args),
    },
  },
}))

const FUTURE = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString()

describe('SubscriptionManager plan-change blocking', () => {
  beforeEach(() => {
    invoke.mockReset()
    toast.mockReset()
    getUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'chef@restos.app' } } })
    localStorage.setItem('language', 'en')
    subscriptionRow.current = null
    delete (window as Window & { flutter_inappwebview?: unknown }).flutter_inappwebview
    delete (window as Window & { twinr_iap_purchase?: unknown }).twinr_iap_purchase
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Linux; Android 14) twnr_mobile_app_agent',
    })
  })

  afterEach(() => {
    subscriptionRow.current = null
  })

  it('does not start a second Google Play purchase when Premium is still active', async () => {
    const purchase = vi.fn()
    ;(window as Window & { twinr_iap_purchase?: typeof purchase }).twinr_iap_purchase = purchase
    subscriptionRow.current = {
      id: 'sub-1',
      subscription_type: 'premium',
      status: 'active',
      scans_used: 4,
      scans_limit: -1,
      products_saved: 40,
      products_limit: -1,
      invoices_this_month: 3,
      invoices_limit: -1,
      stripe_customer_id: null,
      current_period_end: FUTURE,
      cancel_at_period_end: false,
      store_platform: 'android',
      store_product_id: 'restos_premium_monthly',
      purchase_token: 'token-premium',
    }

    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <SubscriptionManager />
      </LanguageProvider>,
    )

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Get Started' }).length).toBeGreaterThan(0)
    })

    await user.click(screen.getAllByRole('button', { name: 'Get Started' })[0])

    expect(await screen.findByTestId('plan-change-dialog')).toBeInTheDocument()
    expect(screen.getByText(/cancel the current plan in Google Play/i)).toBeInTheDocument()
    expect(screen.getByTestId('google-play-subscriptions-link')).toHaveAttribute(
      'href',
      'https://play.google.com/store/account/subscriptions?sku=restos_premium_monthly&package=com.restora1.app',
    )
    expect(purchase).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('shows the lifetime full-access message instead of starting a store purchase', async () => {
    const purchase = vi.fn()
    ;(window as Window & { twinr_iap_purchase?: typeof purchase }).twinr_iap_purchase = purchase
    subscriptionRow.current = {
      id: 'sub-life',
      subscription_type: 'premium',
      status: 'active',
      scans_used: 0,
      scans_limit: -1,
      products_saved: 2,
      products_limit: -1,
      invoices_this_month: 0,
      invoices_limit: -1,
      stripe_customer_id: null,
      current_period_end: '2099-12-31T23:59:59.000Z',
      cancel_at_period_end: false,
      store_platform: null,
      store_product_id: null,
      purchase_token: null,
    }

    const user = userEvent.setup()
    render(
      <LanguageProvider>
        <SubscriptionManager />
      </LanguageProvider>,
    )

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Get Started' }).length).toBeGreaterThan(0)
    })

    await user.click(screen.getAllByRole('button', { name: 'Get Started' })[0])

    expect(await screen.findByTestId('plan-change-dialog')).toBeInTheDocument()
    expect(screen.getByText(/already have full access/i)).toBeInTheDocument()
    expect(purchase).not.toHaveBeenCalled()
  })
})
