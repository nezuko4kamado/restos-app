import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/lib/i18n';
import { PostScanSummaryCard } from './PostScanSummaryCard';
import type { InvoicePriceComparison } from '@/lib/invoicePriceComparison';

const hikeComparison: InvoicePriceComparison = {
  status: 'hikes',
  matchedCount: 2,
  increasedCount: 2,
  decreasedCount: 0,
  totalExtraCostOnOrder: 12.3,
  totalSavingsOnOrder: 0,
  increases: [],
  topIncreases: [
    {
      name: 'Mozzarella Fior di Latte',
      previousUnitPrice: 6.01,
      newUnitPrice: 6.85,
      deltaPerUnit: 0.84,
      pctIncrease: 14,
      quantity: 8,
      extraCostOnOrder: 6.72,
    },
    {
      name: 'Olio Extravergine di Oliva',
      previousUnitPrice: 8.47,
      newUnitPrice: 9.4,
      deltaPerUnit: 0.93,
      pctIncrease: 11,
      quantity: 6,
      extraCostOnOrder: 5.58,
    },
  ],
};

const baselineComparison: InvoicePriceComparison = {
  status: 'baseline',
  matchedCount: 0,
  increasedCount: 0,
  decreasedCount: 0,
  totalExtraCostOnOrder: 0,
  totalSavingsOnOrder: 0,
  increases: [],
  topIncreases: [],
};

function renderCard(
  comparison: InvoicePriceComparison,
  plan: string,
  remainingScans: number | null,
  language = 'en'
) {
  localStorage.setItem('language', language);
  const onUpgrade = vi.fn();
  render(
    <LanguageProvider>
      <PostScanSummaryCard
        comparison={comparison}
        currency="EUR"
        plan={plan}
        remainingScans={remainingScans}
        onUpgrade={onUpgrade}
      />
    </LanguageProvider>
  );
  return { onUpgrade };
}

describe('PostScanSummaryCard', () => {
  it('shows hike impact and the Free-user upgrade CTA', async () => {
    const user = userEvent.setup();
    const { onUpgrade } = renderCard(hikeComparison, 'free', 8, 'en');

    expect(screen.getByTestId('post-scan-hikes-banner')).toHaveTextContent('2 price increases detected');
    expect(screen.getByText(/These increases cost you/i)).toBeInTheDocument();
    expect(screen.getByText('Mozzarella Fior di Latte')).toBeInTheDocument();
    expect(screen.getByText(/\+14%/)).toBeInTheDocument();
    expect(screen.getByTestId('post-scan-upgrade-cta')).toBeInTheDocument();

    await user.click(screen.getByTestId('post-scan-upgrade-button'));
    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });

  it('hides the upgrade CTA for Pro users even when hikes are found', () => {
    renderCard(hikeComparison, 'pro', 1, 'en');
    expect(screen.getByTestId('post-scan-hikes-banner')).toBeInTheDocument();
    expect(screen.queryByTestId('post-scan-upgrade-cta')).not.toBeInTheDocument();
  });

  it('shows the Italian baseline copy without a hike CTA when scans remain', () => {
    renderCard(baselineComparison, 'free', 8, 'it');
    expect(screen.getByTestId('post-scan-baseline-banner')).toHaveTextContent(
      'Prezzi di riferimento salvati'
    );
    expect(screen.queryByTestId('post-scan-upgrade-cta')).not.toBeInTheDocument();
  });
});
