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
  is_unlimited: false,
  products_total: 420,
  products_visible: 300,
  products_hidden: 120,
  invoices_total: 25,
  invoices_visible: 20,
  invoices_hidden: 5,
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
      '120 prodotti e 5 fatture sono nascosti con il piano Piano Basic. Passa a un piano superiore per sbloccarli.',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Vedi i piani' }))
    expect(onOpenPlans).toHaveBeenCalledTimes(1)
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
