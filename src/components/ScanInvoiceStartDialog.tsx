import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScanInvoiceButton } from '@/components/InvoiceScanFlow';
import { SampleInvoiceCta } from '@/components/SampleInvoiceCta';
import { useLanguage } from '@/lib/i18n';

interface ScanInvoiceStartDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScanRealInvoice: () => void;
  onTrySampleInvoice: () => void;
}

export function ScanInvoiceStartDialog({
  open,
  onOpenChange,
  onScanRealInvoice,
  onTrySampleInvoice,
}: ScanInvoiceStartDialogProps) {
  const { t } = useLanguage();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl p-5 sm:p-6"
        data-testid="scan-invoice-start-dialog"
      >
        <DialogHeader className="space-y-2 text-left">
          <DialogTitle className="text-lg font-bold sm:text-xl">
            {t('sampleInvoice.scanModalTitle')}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t('scanInvoiceHowItWorks')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 pt-1">
          <ScanInvoiceButton
            label={t('scanInvoice')}
            onClick={onScanRealInvoice}
            fullWidth
          />
          <SampleInvoiceCta onClick={onTrySampleInvoice} />
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 text-center">
            {t('sampleInvoice.scanModalHint')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default ScanInvoiceStartDialog;
