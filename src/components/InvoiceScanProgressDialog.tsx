import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogOverlay } from '@/components/ui/dialog';

interface InvoiceScanProgressDialogProps {
  open: boolean;
  language: string;
  currentPage: number;
  totalPages: number;
  processingSupplier: string;
  processingProductCount: number;
}

const scanCardClass =
  'relative overflow-hidden rounded-xl p-4 sm:p-5 border border-white/20 shadow-xl w-full max-w-full min-w-0 box-border';

const scanValueClass =
  'font-black bg-clip-text text-transparent line-clamp-2 [overflow-wrap:anywhere]';

export function InvoiceScanProgressDialog({
  open,
  language,
  currentPage,
  totalPages,
  processingSupplier,
  processingProductCount,
}: InvoiceScanProgressDialogProps) {
  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogOverlay className="!bg-transparent backdrop-blur-sm" />
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-md min-w-0 overflow-hidden box-border !bg-transparent !backdrop-blur-2xl !border-2 !border-white/30 dark:!border-white/10 !shadow-[0_8px_32px_0_rgba(31,38,135,0.37)]"
        style={{
          backdropFilter: 'blur(25px) saturate(200%)',
          WebkitBackdropFilter: 'blur(25px) saturate(200%)',
          backgroundColor: 'rgba(255, 255, 255, 0.1)',
        }}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="min-w-0 max-w-full">
          <DialogTitle className="flex items-center gap-2 sm:gap-3 text-base sm:text-lg font-semibold min-w-0">
            <div className="relative shrink-0">
              <div className="absolute inset-0 rounded-full bg-blue-500/30 blur-lg animate-pulse"></div>
              <div className="relative animate-spin rounded-full h-6 w-6 sm:h-7 sm:w-7 border-3 border-transparent border-t-blue-500 border-r-blue-500 shadow-lg"></div>
            </div>
            <span className="bg-gradient-to-r from-blue-600 via-purple-600 to-blue-600 bg-clip-text text-transparent font-bold text-sm sm:text-base min-w-0">
              {language === 'it' ? 'Analisi fattura in corso...' : 'Analyzing invoice...'}
            </span>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 sm:space-y-4 py-4 sm:py-6 min-w-0 w-full max-w-full">
          {totalPages > 1 && (
            <div
              className={scanCardClass}
              style={{
                background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(168, 85, 247, 0.15) 100%)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
              }}
            >
              <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                <div className="text-2xl sm:text-3xl drop-shadow-lg shrink-0">📄</div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-400 uppercase tracking-wider font-semibold">
                    {language === 'it' ? 'Pagina' : 'Page'}
                  </p>
                  <p className={`text-xl sm:text-2xl bg-gradient-to-r from-blue-600 to-purple-600 ${scanValueClass}`}>
                    {currentPage}/{totalPages}
                  </p>
                </div>
              </div>
            </div>
          )}

          {processingSupplier && (
            <div
              className={`${scanCardClass} animate-in fade-in slide-in-from-bottom-3 duration-500`}
              style={{
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(5, 150, 105, 0.15) 100%)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
              }}
            >
              <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                <div className="text-2xl sm:text-3xl drop-shadow-lg shrink-0">🏢</div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-400 uppercase tracking-wider font-semibold">
                    {language === 'it' ? 'Fornitore' : 'Supplier'}
                  </p>
                  <p className={`text-lg sm:text-xl bg-gradient-to-r from-green-600 to-emerald-600 ${scanValueClass}`}>
                    {processingSupplier}
                  </p>
                </div>
              </div>
            </div>
          )}

          {processingProductCount > 0 && (
            <div
              className={`${scanCardClass} animate-in fade-in slide-in-from-bottom-3 duration-500`}
              style={{
                background: 'linear-gradient(135deg, rgba(251, 146, 60, 0.15) 0%, rgba(245, 158, 11, 0.15) 100%)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
              }}
            >
              <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                <div className="text-2xl sm:text-3xl drop-shadow-lg shrink-0">📦</div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-400 uppercase tracking-wider font-semibold">
                    {language === 'it' ? 'Prodotti estratti' : 'Products extracted'}
                  </p>
                  <p className={`text-xl sm:text-2xl bg-gradient-to-r from-orange-600 to-amber-600 ${scanValueClass}`}>
                    {processingProductCount}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
