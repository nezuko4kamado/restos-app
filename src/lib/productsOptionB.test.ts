import { describe, expect, it } from 'vitest';
import type { Product, Settings } from '@/types';
import {
  buildManualProductEditUpdates,
  getPriceChangeThreshold,
  getProductPriceChange,
  pricesEqual,
  summarizeDashboardPriceChanges,
} from './productPriceChange';
import {
  dedupeCatalogProducts,
  dedupeInvoiceScanLines,
  findExistingProductForInvoiceLine,
  isNonProductInvoiceLine,
  namesAreCompatible,
  productMatchesSearch,
} from './invoiceProductMatching';
import { calculatePriceAlertsFromProducts } from './priceAlertService';
import { normalizeMatchKey } from './invoicePriceComparison';
import itTranslations from '../locales/it.json';
import enTranslations from '../locales/en.json';
import esTranslations from '../locales/es.json';
import frTranslations from '../locales/fr.json';
import deTranslations from '../locales/de.json';
import ltTranslations from '../locales/lt.json';

const LOCALES = {
  it: itTranslations,
  en: enTranslations,
  es: esTranslations,
  fr: frTranslations,
  de: deTranslations,
  lt: ltTranslations,
} as const;

const REQUIRED_KEYS = [
  'filterBySupplier',
  'noProductsMatchFilters',
  'productNamePlaceholder',
  'searchProductPlaceholder',
  'anomalousPriceChange',
  'previousInvoicePrice',
  'priceChangedFilter',
  'allProductsFilter',
  'comparisonProductAMissing',
  'comparisonSaveError',
  'deleteProductTitle',
  'deleteProductConfirm',
  'exportProductName',
  'exportCode',
  'exportSupplier',
  'exportPrice',
  'exportDiscount',
  'exportPriceChange',
  'priceChangeIncreases',
  'priceChangeDecreases',
] as const;

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Pomodori San Marzano',
    category: 'Verdure',
    supplier_id: 'sup-1',
    price: 3.1,
    previous_price: 2.8,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('price badges and dashboard counters', () => {
  it('derives a badge from previous_price vs price after reload without price_history', () => {
    const change = getProductPriceChange(product({ price_history: undefined, priceHistory: undefined }), 0);
    expect(change).toMatchObject({
      previousPrice: 2.8,
      currentPrice: 3.1,
      isIncrease: true,
    });
    expect(change?.changePercent).toBeGreaterThan(10);
  });

  it('honors price_history when previous_price is missing', () => {
    const change = getProductPriceChange(
      product({
        previous_price: undefined,
        priceHistory: [
          { price: 2.5, date: '2026-11-01T00:00:00.000Z' },
          { price: 3.1, date: '2026-12-01T00:00:00.000Z' },
        ],
      }),
      0
    );
    expect(change?.previousPrice).toBe(2.5);
    expect(change?.currentPrice).toBe(3.1);
  });

  it('treats tiny floating-point differences as unchanged', () => {
    expect(pricesEqual(10, 10.0004)).toBe(true);
    expect(getProductPriceChange(product({ price: 10, previous_price: 10.0004 }), 0)).toBeNull();
  });

  it('hides indicator changes below the configured threshold', () => {
    expect(getProductPriceChange(product({ price: 10.4, previous_price: 10 }), 10)).toBeNull();
    expect(getProductPriceChange(product({ price: 11.2, previous_price: 10 }), 10)?.isIncrease).toBe(true);
  });

  it('defaults price_change_threshold safely when unset', () => {
    expect(getPriceChangeThreshold(null)).toBe(10);
    expect(getPriceChangeThreshold({} as Settings)).toBe(10);
    expect(getPriceChangeThreshold({ notifications: { price_change_threshold: 15 } } as Settings)).toBe(15);
  });

  it('counts dashboard increases and decreases from previous_price', () => {
    const stats = summarizeDashboardPriceChanges(
      [
        product({ id: 'up', price: 12, previous_price: 10, updated_at: new Date().toISOString() }),
        product({ id: 'down', price: 8, previous_price: 10, updated_at: new Date().toISOString() }),
        product({ id: 'same', price: 10, previous_price: 10, updated_at: new Date().toISOString() }),
      ],
      { thresholdPercent: 10 }
    );
    expect(stats).toEqual({ increases: 1, decreases: 1, recent: 2 });
  });

  it('flags main-page alerts from previous_price when history is empty', () => {
    const alerts = calculatePriceAlertsFromProducts(
      [product({ priceHistory: undefined, price_history: undefined })],
      [{ id: 'sup-1', name: 'Ortofruit' }],
      10
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ oldPrice: 2.8, newPrice: 3.1 });
  });
});

describe('invoice matching and catalog deduplication', () => {
  const catalog: Product[] = [
    product({ id: 'pom', name: 'Pomodori San Marzano', code_description: 'ABC-1', supplier_id: 'sup-1' }),
    product({ id: 'olio', name: 'Olio Extra Vergine', code_description: 'ABC-1', supplier_id: 'sup-1', price: 9.5, previous_price: 9.5 }),
    product({ id: 'other', name: 'Pomodori San Marzano', code_description: 'ABC-1', supplier_id: 'sup-2' }),
  ];

  it('matches supplier codes only when the product name is compatible', () => {
    const match = findExistingProductForInvoiceLine(
      { name: 'Pomodori San Marzano', code_description: 'ABC-1' },
      catalog,
      'sup-1'
    );
    expect(match?.id).toBe('pom');
  });

  it('does not let a shared supplier code overwrite an unrelated product', () => {
    const match = findExistingProductForInvoiceLine(
      { name: 'Farina 00', code_description: 'ABC-1' },
      catalog,
      'sup-1'
    );
    expect(match).toBeNull();
  });

  it('never matches a supplier code across different suppliers', () => {
    const match = findExistingProductForInvoiceLine(
      { name: 'Pomodori San Marzano', code_description: 'ABC-1' },
      catalog,
      'sup-3'
    );
    expect(match).toBeNull();
  });

  it('matches accent- and punctuation-insensitive product names', () => {
    expect(normalizeMatchKey('Mozzarella Fior-di Latte!')).toBe('mozzarella fior di latte');
    expect(namesAreCompatible('Mozzarella Fior di Latte', 'mozzarella fior-di latte!')).toBe(true);
    const match = findExistingProductForInvoiceLine(
      { name: 'Mozzarella Fior-di Latte!' },
      [product({ id: 'moz', name: 'Mozzarella Fior di Latte', supplier_id: 'sup-1', code_description: '' })],
      'sup-1'
    );
    expect(match?.id).toBe('moz');
  });

  it('deduplicates repeated identical invoice lines', () => {
    const lines = dedupeInvoiceScanLines([
      { name: 'Pomodori', code_description: 'P1', discounted_price: 2.8 },
      { name: 'Pomodori', code_description: 'P1', discounted_price: 2.8 },
      { name: 'Olio', code_description: 'O1', discounted_price: 9.5 },
    ]);
    expect(lines).toHaveLength(2);
  });

  it('skips zero-price Mercancía discount lines', () => {
    expect(isNonProductInvoiceLine({ name: 'Mercancía en oferta', discounted_price: 0, price: 0 })).toBe(true);
    expect(isNonProductInvoiceLine({ name: 'Pomodori', discounted_price: 2.8 })).toBe(false);
  });

  it('keeps distinct catalog products that share a supplier code', () => {
    const deduped = dedupeCatalogProducts(catalog);
    expect(deduped.map((item) => item.id).sort()).toEqual(['olio', 'other', 'pom']);
  });

  it('collapses true duplicates with the same normalized name and supplier', () => {
    const deduped = dedupeCatalogProducts([
      product({ id: 'a', name: 'Pomodori!', updated_at: '2026-11-01T00:00:00.000Z' }),
      product({ id: 'b', name: 'pomodori', updated_at: '2026-12-01T00:00:00.000Z' }),
    ]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].id).toBe('b');
  });

  it('searches products without requiring accents or punctuation', () => {
    expect(productMatchesSearch({ name: 'Mozzarella Fior di Latte' }, 'Ortofrutticola', 'fior-di')).toBe(true);
  });
});

describe('manual product edit', () => {
  it('preserves discount fields and does not rewrite previous_price when the price is unchanged', () => {
    const current = product({
      price: 10,
      previous_price: 9,
      discount_percent: 10,
      discounted_price: 9,
      unit_price: 10,
      discount_amount: 1,
      price_difference: 11.11,
    });
    const updates = buildManualProductEditUpdates(current, { ...current, name: 'Pomodori aggiornati', price: 10 });
    expect(updates.previous_price).toBeUndefined();
    expect(updates.discount_percent).toBe(10);
    expect(updates.discounted_price).toBe(9);
    expect(updates.unit_price).toBe(10);
    expect(updates.discount_amount).toBe(1);
  });

  it('resets price_difference when price equals previous_price', () => {
    const current = product({
      price: 10,
      previous_price: 10,
      price_difference: 5,
    });
    const updates = buildManualProductEditUpdates(current, { ...current, price: '10.00' as unknown as number });
    expect(updates.price_difference).toBe(0);
    expect(updates.previous_price).toBeUndefined();
  });
});

describe('products Option B translations', () => {
  it.each(Object.entries(LOCALES))('has complete Products copy for %s', (lang, translations) => {
    const locale = translations as Record<string, unknown>;
    for (const key of REQUIRED_KEYS) {
      expect(typeof locale[key], `${lang}.${key}`).toBe('string');
      expect(String(locale[key]).trim().length).toBeGreaterThan(0);
      expect(String(locale[key])).not.toBe(key);
    }
    expect(String(locale.filterBySupplier)).not.toBe('filterBySupplier');
  });
});
