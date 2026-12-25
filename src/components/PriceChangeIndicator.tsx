import { TrendingUp, TrendingDown, AlertTriangle } from 'lucide-react';
import type { Product } from '@/types';
import { getProductPriceChange } from '@/lib/productPriceChange';
import { formatPrice } from '@/lib/currency';
import { useLanguage } from '@/lib/i18n';

interface PriceChangeIndicatorProps {
  product: Product;
  thresholdPercent?: number;
  currency?: string;
}

export default function PriceChangeIndicator({
  product,
  thresholdPercent = 0,
  currency = 'EUR',
}: PriceChangeIndicatorProps) {
  const { t } = useLanguage();
  const change = getProductPriceChange(product, thresholdPercent);
  const anomalous = getProductPriceChange(product, 0);

  if (!change && !anomalous?.isAnomalous) return null;

  const previousPriceLabel = change
    ? t('previousInvoicePrice', { price: formatPrice(change.previousPrice, currency) })
    : '';

  return (
    <span className="inline-flex items-center gap-1 flex-wrap max-w-full">
      {change && (
        <span
          className={`inline-flex items-center gap-0.5 max-w-full text-[10px] sm:text-xs font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap ${
            change.isIncrease
              ? 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400'
              : 'bg-green-50 text-green-600 dark:bg-green-900/30 dark:text-green-400'
          }`}
          title={previousPriceLabel}
        >
          {change.isIncrease ? (
            <TrendingUp className="h-3 w-3 shrink-0" />
          ) : (
            <TrendingDown className="h-3 w-3 shrink-0" />
          )}
          {change.isIncrease ? '+' : ''}
          {(Number(change.changePercent) || 0).toFixed(1)}%
          <span className="font-medium opacity-90">({previousPriceLabel})</span>
        </span>
      )}
      {anomalous?.isAnomalous && (
        <span
          className="inline-flex items-center gap-0.5 text-[10px] sm:text-xs font-semibold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 whitespace-nowrap"
          title={t('anomalousPriceChange')}
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          {t('anomalousPriceChange')}
        </span>
      )}
    </span>
  );
}
