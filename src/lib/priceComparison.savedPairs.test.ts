import { describe, expect, it } from 'vitest';
import type { Product } from '@/types';
import {
  buildComparisonCardSummary,
  buildPriceComparisons,
  latestCatalogProduct,
  savedPairPriceDifference,
} from './priceComparison';

const now = '2026-01-01T00:00:00.000Z';

function product(partial: Partial<Product> & Pick<Product, 'id' | 'name' | 'supplier_id' | 'price'>): Product {
  return {
    category: 'Test',
    created_at: now,
    updated_at: now,
    ...partial,
  };
}

const suppliers = [
  { id: 's1', name: 'Alpha', is_whitelisted: true },
  { id: 's2', name: 'Beta', is_whitelisted: false },
];

describe('saved pair comparison cards', () => {
  it('counts a saved Moretti pair and adds the per-unit difference to potential savings', () => {
    const products = [
      product({ id: 'moretti-a', name: 'CERVEZA MORETTI LAGER 33cl x 24', supplier_id: 's1', price: 0.70, unit: 'pz' }),
      product({ id: 'moretti-b', name: 'BIRRA MORETTI BAFFONE 33 CL*24 (UN)', supplier_id: 's2', price: 0.83, unit: 'pz' }),
    ];

    expect(buildPriceComparisons(products, suppliers, 5, 10)).toHaveLength(0);

    const summary = buildComparisonCardSummary(products, suppliers, [
      { product_id_1: 'moretti-a', product_id_2: 'moretti-b' },
    ]);

    expect(summary.compared_products).toBe(1);
    expect(summary.total_savings).toBeCloseTo(0.13);
    expect(summary.number_of_products).toBe(1);
    expect(savedPairPriceDifference(products[0], products[1]).difference_percent).toBeCloseTo(18.571, 2);
  });

  it('does not double-count a saved pair that exact-name matching already finds', () => {
    const products = [
      product({ id: 'p1', name: 'Tomatoes', supplier_id: 's1', price: 2 }),
      product({ id: 'p2', name: 'tomatoes', supplier_id: 's2', price: 3 }),
    ];

    const summary = buildComparisonCardSummary(products, suppliers, [
      { product_id_1: 'p1', product_id_2: 'p2' },
    ]);

    expect(summary.compared_products).toBe(1);
    expect(summary.total_savings).toBe(1);
  });

  it('skips saved pairs when a product is missing or the difference is below 5%', () => {
    const products = [
      product({ id: 'p1', name: 'Water A', supplier_id: 's1', price: 1 }),
      product({ id: 'p2', name: 'Water B', supplier_id: 's2', price: 1.04 }),
    ];

    expect(buildComparisonCardSummary(products, suppliers, [
      { product_id_1: 'p1', product_id_2: 'missing' },
    ]).compared_products).toBe(0);

    expect(buildComparisonCardSummary(products, suppliers, [
      { product_id_1: 'p1', product_id_2: 'p2' },
    ]).compared_products).toBe(0);
  });

  it('uses the latest catalog price for each saved product', () => {
    const products = [
      product({
        id: 'old-a',
        name: 'House Wine',
        supplier_id: 's1',
        price: 4,
        updated_at: '2025-01-01T00:00:00.000Z',
      }),
      product({
        id: 'new-a',
        name: 'House Wine',
        supplier_id: 's1',
        price: 5,
        updated_at: '2026-06-01T00:00:00.000Z',
      }),
      product({ id: 'b', name: 'Table Wine', supplier_id: 's2', price: 7 }),
    ];

    expect(latestCatalogProduct('old-a', products)?.price).toBe(5);

    const summary = buildComparisonCardSummary(products, suppliers, [
      { product_id_1: 'old-a', product_id_2: 'b' },
    ]);

    expect(summary.compared_products).toBe(1);
    expect(summary.total_savings).toBe(2);
  });
});
