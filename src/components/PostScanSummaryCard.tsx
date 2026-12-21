import { ArrowUp, CheckCircle2, Sparkles, TrendingDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/lib/i18n';
import { formatPrice } from '@/lib/currency';
import type { InvoicePriceComparison } from '@/lib/invoicePriceComparison';
import { shouldShowPostScanUpgradeCta } from '@/lib/postScanUpgradeCta';

interface PostScanSummaryCardProps {
  comparison: InvoicePriceComparison;
  currency?: string;
  plan?: string | null;
  remainingScans?: number | null;
  onUpgrade?: () => void;
}

function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function PostScanSummaryCard({
  comparison,
  currency = 'EUR',
  plan,
  remainingScans,
  onUpgrade,
}: PostScanSummaryCardProps) {
  const { t } = useLanguage();
  const showUpgradeCta = shouldShowPostScanUpgradeCta({
    plan,
    increasedCount: comparison.increasedCount,
    remainingScans,
  });
  const upgradeCopy =
    comparison.increasedCount > 0
      ? t('postScan.upgradeCta')
      : t('postScan.upgradeCtaLowScans');

  return (
    <div className="space-y-3" data-testid="post-scan-summary-card">
      {comparison.status === 'hikes' && (
        <div
          className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 dark:border-red-900/50 dark:bg-red-950/30"
          data-testid="post-scan-hikes-banner"
        >
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-red-700 dark:text-red-300">
                {comparison.increasedCount === 1
                  ? t('postScan.increasesDetectedOne')
                  : t('postScan.increasesDetected', { count: comparison.increasedCount })}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-red-700/90 dark:text-red-200 sm:text-sm">
                {t('postScan.increasesCost', {
                  amount: formatPrice(comparison.totalExtraCostOnOrder, currency),
                })}
              </p>
            </div>
          </div>

          {comparison.topIncreases.length > 0 && (
            <ul className="mt-3 space-y-2" data-testid="post-scan-top-increases">
              {comparison.topIncreases.map((item) => (
                <li
                  key={`${item.name}-${item.previousUnitPrice}-${item.newUnitPrice}`}
                  className="rounded-lg border border-red-200/80 bg-white/70 px-3 py-2 dark:border-red-900/40 dark:bg-slate-950/30"
                >
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {item.name}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-red-600">
                    <span className="inline-flex items-center gap-1">
                      <ArrowUp className="h-3.5 w-3.5" />
                      +{formatPercent(item.pctIncrease)}%
                    </span>
                    <span className="font-medium text-slate-500">
                      {formatPrice(item.previousUnitPrice, currency)} → {formatPrice(item.newUnitPrice, currency)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {comparison.status === 'baseline' && (
        <div
          className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-3 dark:border-sky-900/50 dark:bg-sky-950/30"
          data-testid="post-scan-baseline-banner"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
            <div>
              <p className="text-sm font-bold text-sky-800 dark:text-sky-200">
                {t('postScan.baselineTitle')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-sky-800/90 dark:text-sky-100 sm:text-sm">
                {t('postScan.baselineBody')}
              </p>
            </div>
          </div>
        </div>
      )}

      {comparison.status === 'stable' && (
        <div
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 dark:border-emerald-900/50 dark:bg-emerald-950/30"
          data-testid="post-scan-stable-banner"
        >
          <div className="flex items-start gap-2">
            <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">
                {t('postScan.stableTitle')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-emerald-800/90 dark:text-emerald-100 sm:text-sm">
                {t('postScan.stableBody')}
              </p>
              {comparison.totalSavingsOnOrder > 0 && (
                <p className="mt-1 text-xs leading-relaxed text-emerald-800 dark:text-emerald-100 sm:text-sm">
                  {t('postScan.savingsBody', {
                    amount: formatPrice(comparison.totalSavingsOnOrder, currency),
                  })}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {showUpgradeCta && (
        <div
          className="rounded-xl border border-purple-200 bg-purple-50 px-3 py-3 dark:border-purple-900/50 dark:bg-purple-950/30"
          data-testid="post-scan-upgrade-cta"
        >
          <p className="text-xs leading-relaxed text-purple-950 dark:text-purple-100 sm:text-sm">
            {upgradeCopy}
          </p>
          <Button
            type="button"
            onClick={onUpgrade}
            className="mt-2 min-h-[44px] w-full rounded-xl bg-gradient-to-r from-purple-600 via-fuchsia-600 to-pink-600 font-bold text-white hover:from-purple-700 hover:via-fuchsia-700 hover:to-pink-700"
            data-testid="post-scan-upgrade-button"
          >
            {t('postScan.upgradeButton')}
          </Button>
        </div>
      )}
    </div>
  );
}

export default PostScanSummaryCard;
