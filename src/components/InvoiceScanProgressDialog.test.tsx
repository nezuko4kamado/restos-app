import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InvoiceScanProgressDialog } from './InvoiceScanProgressDialog';

const LONG_SUPPLIER = 'Makro Distribucion Mayorista S.A. Unipersonal';

describe('InvoiceScanProgressDialog', () => {
  it('renders the analyzing cards with a long supplier name', () => {
    render(
      <InvoiceScanProgressDialog
        open
        language="en"
        currentPage={2}
        totalPages={3}
        processingSupplier={LONG_SUPPLIER}
        processingProductCount={39}
      />
    );

    expect(screen.getByText('Analyzing invoice...')).toBeInTheDocument();
    expect(screen.getByText('2/3')).toBeInTheDocument();
    expect(screen.getByText(LONG_SUPPLIER)).toBeInTheDocument();
    expect(screen.getByText('39')).toBeInTheDocument();
  });

  it('keeps long supplier text clamped instead of truncating to one line', () => {
    render(
      <InvoiceScanProgressDialog
        open
        language="en"
        currentPage={2}
        totalPages={3}
        processingSupplier={LONG_SUPPLIER}
        processingProductCount={39}
      />
    );

    const supplierValue = screen.getByText(LONG_SUPPLIER);
    expect(supplierValue.className).toContain('line-clamp-2');
    expect(supplierValue.className).toContain('[overflow-wrap:anywhere]');
    expect(supplierValue.className).not.toContain('truncate');
  });
});
