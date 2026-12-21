import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/lib/i18n';
import { SampleInvoicePreview } from './SampleInvoicePreview';
import { SAMPLE_INVOICE_SCAN_DELAY_MS } from '@/lib/sampleInvoice';

const incrementScanCount = vi.fn();
const checkScanLimit = vi.fn();
const extractDataFromImage = vi.fn();
const supabaseFrom = vi.fn();

vi.mock('@/lib/storage', () => ({
  incrementScanCount: (...args: unknown[]) => incrementScanCount(...args),
  checkScanLimit: (...args: unknown[]) => checkScanLimit(...args),
  addSupplier: vi.fn(),
  batchAddProducts: vi.fn(),
  batchUpdateProducts: vi.fn(),
  updateSupplier: vi.fn(),
}));

vi.mock('@/lib/ocrService', () => ({
  extractDataFromImage: (...args: unknown[]) => extractDataFromImage(...args),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (...args: unknown[]) => supabaseFrom(...args),
    auth: { getSession: vi.fn() },
  },
}));

function renderPreview(onScanRealInvoice = vi.fn(), onOpenChange = vi.fn()) {
  return {
    onScanRealInvoice,
    onOpenChange,
    ...render(
      <LanguageProvider>
        <SampleInvoicePreview
          open
          onOpenChange={onOpenChange}
          onScanRealInvoice={onScanRealInvoice}
        />
      </LanguageProvider>
    ),
  };
}

describe('SampleInvoicePreview', () => {
  beforeEach(() => {
    incrementScanCount.mockReset();
    checkScanLimit.mockReset();
    extractDataFromImage.mockReset();
    supabaseFrom.mockReset();
    localStorage.setItem('language', 'en');
  });

  it('shows the sample extraction result without writing data or consuming scan quota', async () => {
    renderPreview();

    expect(screen.getByTestId('sample-invoice-scanning')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('sample-invoice-result')).toBeInTheDocument();
    }, { timeout: SAMPLE_INVOICE_SCAN_DELAY_MS + 1000 });

    expect(screen.getByText(/Sample invoice preview/i)).toBeInTheDocument();
    expect(screen.getByText('Rossi Food Distribution Ltd.')).toBeInTheDocument();
    expect(screen.getByText('FT-2026-1842')).toBeInTheDocument();
    expect(screen.getByText('Fior di Latte Mozzarella')).toBeInTheDocument();
    expect(screen.getByText('Extra Virgin Olive Oil')).toBeInTheDocument();
    expect(screen.getAllByTestId('sample-invoice-price-alert')).toHaveLength(2);
    expect(screen.getByText(/\+14%/)).toBeInTheDocument();
    expect(screen.getByText(/\+11%/)).toBeInTheDocument();

    expect(incrementScanCount).not.toHaveBeenCalled();
    expect(checkScanLimit).not.toHaveBeenCalled();
    expect(extractDataFromImage).not.toHaveBeenCalled();
    expect(supabaseFrom).not.toHaveBeenCalled();
  });

  it('closes without writing data and can start a real scan from the primary CTA', async () => {
    const user = userEvent.setup();
    const { onOpenChange, onScanRealInvoice } = renderPreview();

    await waitFor(() => {
      expect(screen.getByTestId('sample-invoice-close')).toBeInTheDocument();
    }, { timeout: SAMPLE_INVOICE_SCAN_DELAY_MS + 1000 });

    await user.click(screen.getByTestId('sample-invoice-close'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(incrementScanCount).not.toHaveBeenCalled();
    expect(extractDataFromImage).not.toHaveBeenCalled();
    expect(supabaseFrom).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Scan your real invoice now/i }));
    expect(onScanRealInvoice).toHaveBeenCalledTimes(1);
    expect(incrementScanCount).not.toHaveBeenCalled();
    expect(extractDataFromImage).not.toHaveBeenCalled();
  });
});
