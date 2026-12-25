import { TrendingUp, TrendingDown, AlertTriangle } from 'lucide-react';
import type { Product } from '@/types';
import { getProductPriceChange } from '@/lib/productPriceChange';
import { useLanguage } from '@/lib/i18n';

interface PriceChangeIndicatorProps {
  product: Product;
  thresholdPercent?: number;
}

export default function PriceChangeIndicator({ product, thresholdPercent = 0 }: PriceChangeIndicatorProps) {
  const { t } = useLanguage();
  const change = getProductPriceChange(product, thresholdPercent);
  const anomalous = getProductPriceChange(product, 0);

  if (!change && !anomalous?.isAnomalous) return null;

  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {change && (
        <span
          className={`inline-flex items-center gap-0.5 text-[10px] sm:text-xs font-semibold px-1.5 py-0.5 rounded-full ${
            change.isIncrease
              ? 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400'
              : 'bg-green-50 text-green-600 dark:bg-green-900/30 dark:text-green-400'
          }`}
        >
          {change.isIncrease ? (
            <TrendingUp className="h-3 w-3" />
          ) : (
            <TrendingDown className="h-3 w-3" />
          )}
          {change.isIncrease ? '+' : ''}
          {(Number(change.changePercent) || 0).toFixed(1)}%
        </span>
      )}
      {anomalous?.isAnomalous && (
        <span
          className="inline-flex items-center gap-0.5 text-[10px] sm:text-xs font-semibold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
          title={t('anomalousPriceChange')}
        >
          <AlertTriangle className="h-3 w-3" />
          {t('anomalousPriceChange')}
        </span>
      )}
    </span>
  );
}
