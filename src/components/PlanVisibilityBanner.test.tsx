import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LanguageProvider } from '@/lib/i18n'
import { PlanVisibilityBanner } from './PlanVisibilityBanner'
import type { PlanVisibilitySummary } from '@/lib/planVisibility'

const summary: PlanVisibilitySummary = {
  subscription_type: 'basic',
  products_limit: 300,
  invoices_limit: 20,
  invoices_visibility_limit: -1,
  is_unlimited: false,
  products_total: 420,
  products_visible: 300,
  products_hidden: 120,
  invoices_total: 25,
  invoices_visible: 25,
  invoices_hidden: 0,
  invoices_this_month: 4,
}

describe('PlanVisibilityBanner', () => {
  it('shows the Italian hidden-items message and opens the plans page', async () => {
    localStorage.setItem('language', 'it')
    const onOpenPlans = vi.fn()
    render(
      <LanguageProvider>
        <PlanVisibilityBanner summary={summary} onOpenPlans={onOpenPlans} />
      </LanguageProvider>,
    )

    expect(screen.getByTestId('plan-visibility-banner')).toHaveTextContent(
      '120 prodotti sono nascosti con il piano Basic. Passa a un piano superiore per sbloccarli.',
    )
    expect(screen.getByTestId('plan-visibility-banner')).not.toHaveTextContent('fatture')

    await userEvent.click(screen.getByRole('button', { name: 'Vedi i piani' }))
    expect(onOpenPlans).toHaveBeenCalledTimes(1)
  })

  it('shows only the non-zero hidden invoice count on Free', () => {
    localStorage.setItem('language', 'it')
    render(
      <LanguageProvider>
        <PlanVisibilityBanner
          summary={{
            ...summary,
            subscription_type: 'free',
            products_limit: 150,
            invoices_limit: 10,
            invoices_visibility_limit: 10,
            products_total: 20,
            products_visible: 20,
            products_hidden: 0,
            invoices_total: 14,
            invoices_visible: 10,
            invoices_hidden: 4,
          }}
          onOpenPlans={() => undefined}
        />
      </LanguageProvider>,
    )
    expect(screen.getByTestId('plan-visibility-banner')).toHaveTextContent(
      '4 fatture sono nascoste con il piano Gratuito. Passa a un piano superiore per sbloccarli.',
    )
    expect(screen.getByTestId('plan-visibility-banner')).not.toHaveTextContent('prodotti')
  })

  it('stays hidden for unlimited plans', () => {
    render(
      <LanguageProvider>
        <PlanVisibilityBanner
          summary={{ ...summary, is_unlimited: true, products_hidden: 0, invoices_hidden: 0 }}
          onOpenPlans={() => undefined}
        />
      </LanguageProvider>,
    )
    expect(screen.queryByTestId('plan-visibility-banner')).toBeNull()
  })
})
