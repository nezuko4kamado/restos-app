import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '@/lib/i18n'
import { SubscriptionManager } from './SubscriptionManager'

const invoke = vi.fn()
const getUser = vi.fn()

vi.mock('@/hooks/useSettings', () => ({
  useSettings: () => ({ settings: { defaultCurrency: 'EUR' } }),
}))

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: (...args: unknown[]) => getUser(...args),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: null, error: { message: 'none', code: 'PGRST116' } }),
          maybeSingle: async () => ({ data: null, error: null }),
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

describe('SubscriptionManager billing', () => {
  beforeEach(() => {
    invoke.mockReset()
    getUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'chef@restos.app' } } })
    localStorage.setItem('language', 'en')
    delete (window as Window & { flutter_inappwebview?: unknown }).flutter_inappwebview
    delete (window as Window & { twinr_iap_purchase?: unknown }).twinr_iap_purchase
  })

  it('opens the App Store / Google Play prompt and never calls Stripe Checkout', async () => {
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

    expect(await screen.findByTestId('store-subscribe-dialog')).toBeInTheDocument()
    expect(screen.getByTestId('app-store-link')).toHaveAttribute(
      'href',
      'https://apps.apple.com/app/restos/id6756174815',
    )
    expect(screen.getByTestId('google-play-link')).toHaveAttribute(
      'href',
      'https://play.google.com/store/apps/details?id=com.restora1.app',
    )
    expect(invoke).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /manage billing/i })).not.toBeInTheDocument()
  })

  it('starts Twinr native IAP from the Flutter bridge and never calls Stripe Checkout', async () => {
    const callHandler = vi.fn().mockResolvedValue(true)
    ;(window as Window & { flutter_inappwebview?: { callHandler: typeof callHandler } }).flutter_inappwebview = {
      callHandler,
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

    await waitFor(() => {
      expect(callHandler).toHaveBeenCalledWith('iapPurchase', 'TWIAP233')
    })
    expect(screen.queryByTestId('store-subscribe-dialog')).not.toBeInTheDocument()
    expect(invoke).not.toHaveBeenCalled()
  })
})
