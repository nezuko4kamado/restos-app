import { FileSearch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useLanguage } from '@/lib/i18n';

interface SampleInvoiceCtaProps {
  onClick: () => void;
  className?: string;
  fullWidth?: boolean;
}

export function SampleInvoiceCta({ onClick, className, fullWidth = true }: SampleInvoiceCtaProps) {
  const { t } = useLanguage();

  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      data-testid="sample-invoice-cta"
      className={cn(
        'gap-2 min-h-[44px] rounded-xl font-semibold',
        'border-2 border-purple-200 bg-white/80 text-purple-800',
        'hover:bg-purple-50 hover:text-purple-900 hover:border-purple-300',
        'dark:border-purple-800 dark:bg-slate-900/60 dark:text-purple-200 dark:hover:bg-purple-950/40',
        fullWidth ? 'w-full' : 'w-full sm:w-auto',
        className
      )}
    >
      <FileSearch className="h-4 w-4" />
      {t('sampleInvoice.tryCta')}
    </Button>
  );
}

export default SampleInvoiceCta;
