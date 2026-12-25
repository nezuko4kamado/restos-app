import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Product } from '@/types';
import { LanguageProvider } from '@/lib/i18n';
import PriceChangeIndicator from './PriceChangeIndicator';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Test product',
    category: 'Altro',
    supplier_id: 'sup-1',
    price: 2.06,
    previous_price: 5.15,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderIndicator(item: Product) {
  return render(
    <LanguageProvider>
      <PriceChangeIndicator product={item} />
    </LanguageProvider>
  );
}

describe('PriceChangeIndicator anomalous badge', () => {
  it('hides the anomalous badge when a 60% drop matches the invoice discount', () => {
    renderIndicator(
      product({
        name: 'GUANTE NITRILO NEGRO t-m PROF 5.5 GR PQ 100 U.',
        previous_price: 5.15,
        price: 2.06,
        discounted_price: 2.06,
        discount_percent: 60,
      })
    );

    expect(screen.getByText('-60.0%')).toBeInTheDocument();
    expect(screen.queryByText(/Variazione anomala|Unusual change|Cambio anómalo/i)).not.toBeInTheDocument();
  });

  it('keeps the anomalous badge when a large drop is not explained by the discount', () => {
    renderIndicator(
      product({
        name: 'PESTO DI PISTACCHIO E SALE MARINO DI TRAPANI IGP',
        previous_price: 21.74,
        price: 6.19,
        discounted_price: 6.19,
        discount_percent: 10,
      })
    );

    expect(screen.getByText('-71.5%')).toBeInTheDocument();
    expect(screen.getByText(/Variazione anomala|Unusual change|Cambio anómalo/i)).toBeInTheDocument();
  });
});
