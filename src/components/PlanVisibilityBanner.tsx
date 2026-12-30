import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/lib/i18n'
import { planDisplayNameKey, type PlanVisibilitySummary } from '@/lib/planVisibility'

type PlanVisibilityBannerProps = {
  summary: PlanVisibilitySummary | null
  onOpenPlans: () => void
}

export function PlanVisibilityBanner({ summary, onOpenPlans }: PlanVisibilityBannerProps) {
  const { t } = useLanguage()

  if (!summary || summary.is_unlimited) return null
  if (summary.products_hidden <= 0 && summary.invoices_hidden <= 0) return null

  const plan = t(planDisplayNameKey(summary.subscription_type))
  const products = summary.products_hidden
  const invoices = summary.invoices_hidden

  let message = t('planVisibility.hiddenBoth', { products, invoices, plan })
  if (products > 0 && invoices <= 0) {
    message = t('planVisibility.hiddenProducts', { products, plan })
  } else if (invoices > 0 && products <= 0) {
    message = t('planVisibility.hiddenInvoices', { invoices, plan })
  }

  return (
    <div
      role="status"
      data-testid="plan-visibility-banner"
      className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-sm dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-50"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" />
          <p className="text-sm leading-5">{message}</p>
        </div>
        <Button
          type="button"
          onClick={onOpenPlans}
          className="min-h-[44px] shrink-0 bg-amber-600 text-white hover:bg-amber-700"
        >
          {t('planVisibility.upgradeCta')}
        </Button>
      </div>
    </div>
  )
}
