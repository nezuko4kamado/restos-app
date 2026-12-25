import { describe, expect, it } from 'vitest';
import type { Product } from '@/types';
import { getProductPriceChange, isAnomalousPriceChange } from './productPriceChange';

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

describe('anomalous price-change badge vs invoice discount', () => {
  it('does not flag a 60% drop that matches discount_percent = 60', () => {
    const item = product({
      name: 'GUANTE NITRILO NEGRO t-m PROF 5.5 GR PQ 100 U.',
      code_description: 'GT011P',
      previous_price: 5.15,
      price: 2.06,
      discounted_price: 2.06,
      discount_percent: 60,
    });
    const change = getProductPriceChange(item, 0);
    expect(change?.isDecrease).toBe(true);
    expect(change?.changePercent).toBeCloseTo(-60, 5);
    expect(change?.isAnomalous).toBe(false);
    expect(isAnomalousPriceChange(item)).toBe(false);
  });

  it('does not flag slight rounding around a 60% invoice discount', () => {
    for (const price of [2.06, 2.07]) {
      const item = product({
        previous_price: 5.15,
        price,
        discounted_price: price,
        discount_percent: 60,
      });
      expect(getProductPriceChange(item, 0)?.isAnomalous).toBe(false);
      expect(isAnomalousPriceChange(item)).toBe(false);
    }
  });

  it('still flags a drop that is not explained by the invoice discount', () => {
    const item = product({
      name: 'PESTO DI PISTACCHIO E SALE MARINO DI TRAPANI IGP',
      code_description: '3870002',
      previous_price: 21.74,
      price: 6.19,
      discounted_price: 6.19,
      discount_percent: 10,
    });
    const change = getProductPriceChange(item, 0);
    expect(change?.isDecrease).toBe(true);
    expect(change?.changePercent).toBeLessThan(-70);
    expect(change?.isAnomalous).toBe(true);
    expect(isAnomalousPriceChange(item)).toBe(true);
  });

  it('still flags a price increase even when discount_percent is 60', () => {
    const item = product({
      previous_price: 10,
      price: 16,
      discount_percent: 60,
    });
    const change = getProductPriceChange(item, 0);
    expect(change?.isIncrease).toBe(true);
    expect(change?.changePercent).toBeCloseTo(60, 5);
    expect(change?.isAnomalous).toBe(true);
    expect(isAnomalousPriceChange(item)).toBe(true);
  });

  it('still flags a 60% drop when discount_percent is 0 or unset', () => {
    for (const discount of [0, undefined]) {
      const item = product({
        previous_price: 10,
        price: 4,
        discount_percent: discount,
      });
      const change = getProductPriceChange(item, 0);
      expect(change?.isDecrease).toBe(true);
      expect(change?.changePercent).toBeCloseTo(-60, 5);
      expect(change?.isAnomalous).toBe(true);
      expect(isAnomalousPriceChange(item)).toBe(true);
    }
  });

  it('reads discountPercent and discount aliases when discount_percent is unset', () => {
    expect(
      isAnomalousPriceChange(
        product({
          previous_price: 5.15,
          price: 2.06,
          discountPercent: 60,
        })
      )
    ).toBe(false);
    expect(
      isAnomalousPriceChange(
        product({
          previous_price: 5.15,
          price: 2.06,
          discount: 60,
        })
      )
    ).toBe(false);
  });
});
