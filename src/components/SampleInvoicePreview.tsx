import { useEffect, useMemo, useState } from 'react';
import { ArrowUp, Scan, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScanInvoiceButton } from '@/components/InvoiceScanFlow';
import { useLanguage } from '@/lib/i18n';
import { formatPrice } from '@/lib/currency';
import {
  SAMPLE_INVOICE_SCAN_DELAY_MS,
  getSampleInvoicePreview,
  isSamplePriceIncrease,
} from '@/lib/sampleInvoice';

interface SampleInvoicePreviewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScanRealInvoice: () => void;
}

function formatSampleDate(isoDate: string, language: string): string {
  const date = new Date(`${isoDate}T00:00:00`);
  try {
    return new Intl.DateTimeFormat(language, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return isoDate;
  }
}

export function SampleInvoicePreview({
  open,
  onOpenChange,
  onScanRealInvoice,
}: SampleInvoicePreviewProps) {
  const { t, language } = useLanguage();
  const sample = useMemo(() => getSampleInvoicePreview(), []);
  const [phase, setPhase] = useState<'scanning' | 'result'>('scanning');

  useEffect(() => {
    if (!open) {
      setPhase('scanning');
      return;
    }

    setPhase('scanning');
    const timer = window.setTimeout(() => {
      setPhase('result');
    }, SAMPLE_INVOICE_SCAN_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [open]);

  const handleClose = () => {
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[calc(100%-1rem)] max-w-lg max-h-[92vh] overflow-hidden rounded-2xl p-0 gap-0 flex flex-col [&>button.absolute]:hidden"
        data-testid="sample-invoice-preview"
      >
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 pr-4 dark:border-amber-900/60 dark:bg-amber-950/40">
          <div className="flex items-start gap-2">
            <Badge className="mt-0.5 shrink-0 bg-amber-500 text-white hover:bg-amber-500">
              {t('sampleInvoice.badge')}
            </Badge>
            <p className="text-xs sm:text-sm leading-relaxed text-amber-950 dark:text-amber-100">
              {t('sampleInvoice.banner')}
            </p>
          </div>
        </div>

        {phase === 'scanning' ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16"
            data-testid="sample-invoice-scanning"
          >
            <div className="relative">
              <div className="absolute inset-0 rounded-full bg-purple-500/30 blur-lg animate-pulse" />
              <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-pink-600 shadow-lg">
                <Scan className="h-7 w-7 text-white animate-pulse" />
              </div>
            </div>
            <DialogHeader className="space-y-2 text-center">
              <DialogTitle className="text-lg font-bold">
                {t('sampleInvoice.scanningTitle')}
              </DialogTitle>
              <DialogDescription className="text-sm text-slate-600 dark:text-slate-300">
                {t('sampleInvoice.scanningHint')}
              </DialogDescription>
            </DialogHeader>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5" data-testid="sample-invoice-result">
              <DialogHeader className="space-y-1 text-left mb-4">
                <DialogTitle className="text-lg font-extrabold sm:text-xl">
                  {t('sampleInvoice.previewTitle')}
                </DialogTitle>
                <DialogDescription className="text-sm text-slate-600 dark:text-slate-300">
                  {t(sample.supplierNameKey)}
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 gap-2 mb-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                  <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">
                    {t('invoiceNumber')}
                  </p>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1">
                    {sample.invoiceNumber}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                  <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">
                    {t('sampleInvoice.invoiceDate')}
                  </p>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1">
                    {formatSampleDate(sample.invoiceDate, language)}
                  </p>
                </div>
              </div>

              <div
                className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-3 dark:border-red-900/50 dark:bg-red-950/30"
                data-testid="sample-invoice-impact-banner"
              >
                <div className="flex items-start gap-2">
                  <Sparkles className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-red-700 dark:text-red-300">
                      {t('sampleInvoice.impactTitle', { count: sample.priceIncreaseCount })}
                    </p>
                    <p className="text-xs sm:text-sm text-red-700/90 dark:text-red-200 mt-1 leading-relaxed">
                      {t('sampleInvoice.impactBody', {
                        amount: formatPrice(sample.priceIncreaseImpact, sample.currency),
                      })}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {sample.items.map((item) => {
                  const increased = isSamplePriceIncrease(item);
                  return (
                    <div
                      key={item.id}
                      data-testid={increased ? 'sample-invoice-price-alert' : 'sample-invoice-line'}
                      className={`rounded-xl border p-3 ${
                        increased
                          ? 'border-red-200 bg-red-50/80 dark:border-red-900/50 dark:bg-red-950/20'
                          : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                            {t(item.nameKey)}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {item.quantity} {t(item.unitKey)} · {formatPrice(item.unitPrice, sample.currency)} / {t(item.unitPriceKey)}
                          </p>
                        </div>
                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100 shrink-0">
                          {formatPrice(item.lineTotal, sample.currency)}
                        </p>
                      </div>
                      {increased && (
                        <div className="mt-2 space-y-1 text-xs font-bold text-red-600">
                          <div className="flex items-center gap-1.5">
                            <ArrowUp className="h-3.5 w-3.5" />
                            <span>
                              +{item.priceChangePercent}% {t('sampleInvoice.vsPrevious')}
                            </span>
                          </div>
                          {item.previousUnitPrice != null && (
                            <p className="pl-5 font-medium text-slate-500 whitespace-nowrap">
                              {formatPrice(item.previousUnitPrice, sample.currency)} → {formatPrice(item.unitPrice, sample.currency)}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
                <span className="text-sm font-semibold">{t('sampleInvoice.total')}</span>
                <span className="text-lg font-extrabold">{formatPrice(sample.total, sample.currency)}</span>
              </div>
            </div>

            <div className="border-t border-slate-200 bg-white px-4 py-3 space-y-2 dark:border-slate-700 dark:bg-slate-950">
              <ScanInvoiceButton
                label={t('sampleInvoice.scanRealCta')}
                onClick={onScanRealInvoice}
                fullWidth
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                data-testid="sample-invoice-close"
                className="w-full min-h-[44px] rounded-xl font-semibold"
              >
                {t('close')}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default SampleInvoicePreview;
