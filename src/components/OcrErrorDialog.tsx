import { AlertTriangle, Camera, RefreshCw } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/lib/i18n';

interface OcrErrorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
}

export function OcrErrorDialog({ open, onOpenChange, onRetry }: OcrErrorDialogProps) {
  const { t } = useLanguage();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-md rounded-2xl p-5 sm:p-6"
        data-testid="ocr-error-dialog"
      >
        <DialogHeader className="space-y-3 text-left">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <DialogTitle className="text-lg font-bold leading-snug sm:text-xl">
            {t('ocrError.title')}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t('ocrError.message')}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100">
          {t('ocrError.tip')}
        </div>

        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {t('ocrError.quotaSafe')}
        </p>

        <div className="flex flex-col gap-2 pt-1">
          <Button
            type="button"
            onClick={onRetry}
            className="min-h-[48px] w-full rounded-xl bg-gradient-to-r from-purple-600 via-fuchsia-600 to-pink-600 font-bold text-white hover:from-purple-700 hover:via-fuchsia-700 hover:to-pink-700"
            data-testid="ocr-error-retry"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            {t('ocrError.retry')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onRetry}
            className="min-h-[48px] w-full rounded-xl font-semibold"
            data-testid="ocr-error-another-photo"
          >
            <Camera className="mr-2 h-4 w-4" />
            {t('ocrError.tryAnotherPhoto')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default OcrErrorDialog;
