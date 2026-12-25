import { describe, expect, it } from 'vitest';
import type { Product } from '@/types';
import {
  buildPriceComparisons,
  buildSupplierComparison,
  buildSupplierRecommendations,
  calculateSavingsFromRecommendations,
  priceDifferencePercent,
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
  { id: 's3', name: 'Gamma', is_whitelisted: false },
];

describe('price comparison catalog helpers', () => {
  it('finds products sold by multiple suppliers above the minimum difference', () => {
    const products = [
      product({ id: 'p1', name: 'Tomatoes', supplier_id: 's1', price: 2 }),
      product({ id: 'p2', name: 'Tomatoes', supplier_id: 's2', price: 3 }),
      product({ id: 'p3', name: 'Salt', supplier_id: 's1', price: 1 }),
    ];

    const comparisons = buildPriceComparisons(products, suppliers, 5, 10);
    expect(comparisons).toHaveLength(1);
    expect(comparisons[0].product_name).toBe('Tomatoes');
    expect(comparisons[0].best_price).toBe(2);
    expect(comparisons[0].worst_price).toBe(3);
    expect(comparisons[0].potential_savings).toBe(1);
  });

  it('keeps the latest product when the same supplier appears twice', () => {
    const products = [
      product({ id: 'old', name: 'Oil', supplier_id: 's1', price: 9, updated_at: '2025-01-01T00:00:00.000Z' }),
      product({ id: 'new', name: 'Oil', supplier_id: 's1', price: 8, updated_at: '2026-01-01T00:00:00.000Z' }),
      product({ id: 'other', name: 'Oil', supplier_id: 's2', price: 10 }),
    ];

    const comparisons = buildPriceComparisons(products, suppliers, 5, 10);
    expect(comparisons).toHaveLength(1);
    expect(comparisons[0].best_price).toBe(8);
    expect(comparisons[0].suppliers).toHaveLength(2);
  });

  it('builds switch recommendations from the most expensive to the cheapest supplier', () => {
    const comparisons = buildPriceComparisons(
      [
        product({ id: 'p1', name: 'Mozzarella', supplier_id: 's1', price: 10 }),
        product({ id: 'p2', name: 'Mozzarella', supplier_id: 's2', price: 14 }),
      ],
      suppliers,
      5,
      10
    );

    const recommendations = buildSupplierRecommendations(comparisons, 10, 10);
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0].current_supplier).toBe('Beta');
    expect(recommendations[0].recommended_supplier).toBe('Alpha');
    expect(recommendations[0].savings).toBe(4);
    expect(calculateSavingsFromRecommendations(recommendations).number_of_products).toBe(1);
  });

  it('summarizes suppliers and whitelist status', () => {
    const summary = buildSupplierComparison(
      [
        product({ id: 'p1', name: 'A', supplier_id: 's1', price: 2 }),
        product({ id: 'p2', name: 'B', supplier_id: 's1', price: 4 }),
        product({ id: 'p3', name: 'C', supplier_id: 's2', price: 5 }),
      ],
      suppliers
    );

    expect(summary[0].supplier_name).toBe('Alpha');
    expect(summary[0].product_count).toBe(2);
    expect(summary[0].average_price).toBe(3);
    expect(summary[0].is_whitelisted).toBe(true);
    expect(summary[1].is_whitelisted).toBe(false);
  });

  it('calculates difference percent against the cheapest price', () => {
    expect(priceDifferencePercent(2, 3)).toBe(50);
    expect(priceDifferencePercent(0, 3)).toBe(0);
  });
});
