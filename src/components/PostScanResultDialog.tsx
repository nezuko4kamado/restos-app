import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { PostScanSummaryCard } from '@/components/PostScanSummaryCard';
import { useLanguage } from '@/lib/i18n';
import { formatPrice } from '@/lib/currency';
import type { InvoicePriceComparison } from '@/lib/invoicePriceComparison';

export interface PostScanLineItem {
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface PostScanResultDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  comparison: InvoicePriceComparison | null;
  items: PostScanLineItem[];
  supplierName?: string;
  invoiceNumber?: string;
  total?: number;
  currency?: string;
  plan?: string | null;
  remainingScans?: number | null;
  onUpgrade: () => void;
}

export function PostScanResultDialog({
  open,
  onOpenChange,
  comparison,
  items,
  supplierName,
  invoiceNumber,
  total,
  currency = 'EUR',
  plan,
  remainingScans,
  onUpgrade,
}: PostScanResultDialogProps) {
  const { t } = useLanguage();

  if (!comparison) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[92vh] w-[calc(100%-1rem)] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl p-0 [&>button.absolute]:hidden"
        data-testid="post-scan-result-dialog"
      >
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <DialogHeader className="mb-4 space-y-1 text-left">
            <DialogTitle className="text-lg font-extrabold sm:text-xl">
              {t('postScan.resultTitle')}
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-600 dark:text-slate-300">
              {supplierName || t('postScan.savedHint')}
            </DialogDescription>
          </DialogHeader>

          <PostScanSummaryCard
            comparison={comparison}
            currency={currency}
            plan={plan}
            remainingScans={remainingScans}
            onUpgrade={onUpgrade}
          />

          {(invoiceNumber || typeof total === 'number') && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              {invoiceNumber && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {t('invoiceNumber')}
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-800 dark:text-slate-100">
                    {invoiceNumber}
                  </p>
                </div>
              )}
              {typeof total === 'number' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {t('postScan.total')}
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-800 dark:text-slate-100">
                    {formatPrice(total, currency)}
                  </p>
                </div>
              )}
            </div>
          )}

          {items.length > 0 && (
            <div className="mt-4 space-y-2" data-testid="post-scan-line-items">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t('postScan.itemsTitle')}
              </p>
              {items.map((item, index) => (
                <div
                  key={`${item.name}-${index}`}
                  className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {t('postScan.qty', { quantity: item.quantity })} · {formatPrice(item.unitPrice, currency)}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-bold text-slate-800 dark:text-slate-100">
                      {formatPrice(item.lineTotal, currency)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-950">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            data-testid="post-scan-close"
            className="min-h-[44px] w-full rounded-xl font-semibold"
          >
            {t('close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default PostScanResultDialog;
