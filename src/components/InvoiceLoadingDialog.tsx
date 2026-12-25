import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { X, FileText, Zap } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';

interface InvoiceLoadingDialogProps {
  isOpen: boolean;
  onClose: () => void;
  progress?: number;
  status?: string;
  currentFile?: string;
  totalFiles?: number;
  currentFileIndex?: number;
  isDone?: boolean;
  currentPage?: number;
  totalPages?: number;
  productsFound?: number;
  currentState?: 'extracting' | 'analyzing' | 'saving' | 'completed' | string;
  supplierName?: string;
}

function progressFromLegacyState(
  currentState?: string,
  currentPage?: number,
  totalPages?: number,
): number {
  if (currentState === 'completed') return 100;
  if (currentState === 'saving') return 80;
  if (currentState === 'analyzing') return 55;
  if (currentPage && totalPages && totalPages > 0) {
    return Math.max(10, Math.round((currentPage / totalPages) * 40));
  }
  return 15;
}

export function InvoiceLoadingDialog({
  isOpen,
  onClose,
  progress,
  status,
  currentFile,
  totalFiles = 1,
  currentFileIndex = 1,
  isDone = false,
  currentPage,
  totalPages,
  productsFound,
  currentState,
  supplierName,
}: InvoiceLoadingDialogProps) {
  const { t } = useLanguage();
  const resolvedProgress = typeof progress === 'number'
    ? progress
    : progressFromLegacyState(currentState, currentPage, totalPages);
  const resolvedStatus = status
    || (currentState === 'extracting' ? t('invoiceLoadingDialog.extracting')
      : currentState === 'analyzing' ? t('invoiceLoadingDialog.analyzing')
      : currentState === 'saving' ? t('invoiceLoadingDialog.saving')
      : currentState === 'completed' ? t('invoiceLoadingDialog.complete')
      : t('invoiceLoadingDialog.starting'));
  const resolvedTotalFiles = totalPages && totalPages > 0 ? totalPages : totalFiles;
  const resolvedFileIndex = currentPage && currentPage > 0 ? currentPage : currentFileIndex;
  const [displayProgress, setDisplayProgress] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setDisplayProgress(prev => {
        const diff = resolvedProgress - prev;
        if (Math.abs(diff) < 1) {
          return resolvedProgress;
        }
        return prev + diff * 0.3;
      });
    }, 50);

    return () => clearInterval(interval);
  }, [resolvedProgress]);

  useEffect(() => {
    if (!isOpen) {
      setDisplayProgress(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const roundedProgress = Math.round(displayProgress);
  const isCompleted = isDone || currentState === 'completed' || roundedProgress >= 100;
  const safeStatus = resolvedStatus || '';
  const hasError = safeStatus.toLowerCase().includes('error');

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            {t('invoiceLoadingDialog.title')}
            {resolvedTotalFiles > 1 && (
              <span className="text-sm text-muted-foreground">
                ({resolvedFileIndex}/{resolvedTotalFiles})
              </span>
            )}
          </DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4">
          {(currentFile || supplierName) && (
            <div className="text-sm text-muted-foreground">
              {currentFile && (
                <div>
                  <span className="font-medium">{t('invoiceLoadingDialog.file')}:</span> {currentFile}
                </div>
              )}
              {supplierName && (
                <div>
                  <span className="font-medium">{t('supplier')}:</span> {supplierName}
                </div>
              )}
              {typeof productsFound === 'number' && productsFound > 0 && (
                <div>
                  {productsFound} {t('products')}
                </div>
              )}
            </div>
          )}
          
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('invoiceLoadingDialog.progress')}</span>
              <span className="font-medium">{roundedProgress}%</span>
            </div>
            <Progress 
              value={displayProgress} 
              className="w-full h-2"
            />
          </div>
          
          <div className="flex items-center gap-2 text-sm">
            {!isCompleted && <Zap className="h-4 w-4 animate-pulse text-blue-500" />}
            <span className={isCompleted ? "text-green-600 font-medium" : "text-muted-foreground"}>
              {safeStatus || t('invoiceLoadingDialog.starting')}
            </span>
          </div>
          
          <div className="grid grid-cols-4 gap-2 text-xs">
            <div className={`text-center p-2 rounded ${roundedProgress >= 25 ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>
              {t('invoiceLoadingDialog.preparing')}
            </div>
            <div className={`text-center p-2 rounded ${roundedProgress >= 50 ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>
              {t('invoiceLoadingDialog.ocr')}
            </div>
            <div className={`text-center p-2 rounded ${roundedProgress >= 75 ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>
              {t('invoiceLoadingDialog.processing')}
            </div>
            <div className={`text-center p-2 rounded ${roundedProgress >= 100 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
              {t('invoiceLoadingDialog.complete')}
            </div>
          </div>
          
          {(isCompleted || hasError) && (
            <div className="flex justify-end pt-2">
              <Button onClick={onClose} size="sm" className="min-h-[44px]">
                <X className="h-4 w-4 mr-2" />
                {t('invoiceLoadingDialog.close')}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
