import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/lib/i18n';
import Dashboard from './Dashboard';
import type { Settings } from '@/types';

const settings: Settings = {
  country: 'IT',
  language: 'it',
  defaultCurrency: 'EUR',
  storeName: 'Test Restaurant',
};

describe('Dashboard sample invoice CTA', () => {
  it('shows the secondary sample CTA under Scan Invoice when the catalog is empty', async () => {
    localStorage.setItem('language', 'it');
    const onScanInvoice = vi.fn();
    const onTrySampleInvoice = vi.fn();
    const user = userEvent.setup();

    render(
      <LanguageProvider>
        <Dashboard
          products={[]}
          suppliers={[]}
          orders={[]}
          invoices={[]}
          priceAlerts={[]}
          settings={settings}
          onScanInvoice={onScanInvoice}
          onTrySampleInvoice={onTrySampleInvoice}
        />
      </LanguageProvider>
    );

    expect(screen.getByRole('button', { name: /Scansiona la tua prima fattura/i })).toBeInTheDocument();
    const sampleCta = screen.getByTestId('sample-invoice-cta');
    expect(sampleCta).toHaveTextContent('Prova con una fattura di esempio');

    await user.click(sampleCta);
    expect(onTrySampleInvoice).toHaveBeenCalledTimes(1);
    expect(onScanInvoice).not.toHaveBeenCalled();
  });
});
