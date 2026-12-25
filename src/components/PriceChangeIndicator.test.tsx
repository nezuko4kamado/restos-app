import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Product } from '@/types';
import { LanguageProvider } from '@/lib/i18n';
import PriceChangeIndicator from './PriceChangeIndicator';
import enTranslations from '../locales/en.json';
import itTranslations from '../locales/it.json';
import esTranslations from '../locales/es.json';
import frTranslations from '../locales/fr.json';
import deTranslations from '../locales/de.json';
import ltTranslations from '../locales/lt.json';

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

function renderIndicator(item: Product, currency = 'EUR') {
  return render(
    <LanguageProvider>
      <PriceChangeIndicator product={item} currency={currency} />
    </LanguageProvider>
  );
}

describe('PriceChangeIndicator previous invoice price', () => {
  beforeEach(() => {
    localStorage.setItem('language', 'en');
  });

  it('shows the previous invoice price beside the percentage badge', () => {
    renderIndicator(
      product({
        name: 'ROLLO BASURA',
        previous_price: 0.47,
        price: 1.66,
        discounted_price: 1.66,
        unit_price: 2.77,
        discount_percent: 40,
      })
    );

    expect(screen.getByText(/\+253\.2%/)).toBeInTheDocument();
    expect(screen.getByText('(from 0.47 €)')).toBeInTheDocument();
    expect(screen.getByText(/Unusual change/i)).toBeInTheDocument();
  });

  it('uses the Italian previous-price label when the UI language is Italian', () => {
    localStorage.setItem('language', 'it');
    renderIndicator(
      product({
        previous_price: 0.47,
        price: 1.66,
      })
    );

    expect(screen.getByText('(da 0.47 €)')).toBeInTheDocument();
  });

  it('formats the previous price with the product currency', () => {
    renderIndicator(
      product({
        previous_price: 0.47,
        price: 1.66,
      }),
      'USD'
    );

    expect(screen.getByText('(from $0.47)')).toBeInTheDocument();
  });
});

describe('PriceChangeIndicator anomalous badge', () => {
  beforeEach(() => {
    localStorage.setItem('language', 'en');
  });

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

    expect(screen.getByText(/-60\.0%/)).toBeInTheDocument();
    expect(screen.getByText('(from 5.15 €)')).toBeInTheDocument();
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

    expect(screen.getByText(/-71\.5%/)).toBeInTheDocument();
    expect(screen.getByText('(from 21.74 €)')).toBeInTheDocument();
    expect(screen.getByText(/Variazione anomala|Unusual change|Cambio anómalo/i)).toBeInTheDocument();
  });
});

describe('previousInvoicePrice translations', () => {
  it.each([
    ['en', enTranslations, 'from {price}'],
    ['it', itTranslations, 'da {price}'],
    ['es', esTranslations, 'de {price}'],
    ['fr', frTranslations, 'de {price}'],
    ['de', deTranslations, 'von {price}'],
    ['lt', ltTranslations, 'nuo {price}'],
  ] as const)('localizes the previous invoice price for %s', (_lang, translations, expected) => {
    expect((translations as Record<string, string>).previousInvoicePrice).toBe(expected);
  });
});
