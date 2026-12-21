import { describe, expect, it } from 'vitest';
import {
  compareInvoicePrices,
  findMatchingSavedProduct,
  isSignificantPriceIncrease,
  normalizeMatchKey,
} from './invoicePriceComparison';

const catalog = [
  {
    id: '1',
    name: 'Mozzarella Fior di Latte',
    price: 6.01,
    unit_price: 6.01,
    supplier_id: 'sup-rossi',
    supplierName: 'Rossi Food',
  },
  {
    id: '2',
    name: 'Olio Extravergine di Oliva',
    price: 8.47,
    supplier_id: 'sup-rossi',
    supplierName: 'Rossi Food',
  },
  {
    id: '3',
    name: 'Farina Tipo 00',
    price: 0.92,
    supplier_id: 'sup-rossi',
    supplierName: 'Rossi Food',
  },
  {
    id: '4',
    name: 'Pomodori Pelati',
    price: 2.15,
    supplier_id: 'sup-other',
    supplierName: 'Altro Fornitore',
  },
];

describe('invoice price comparison', () => {
  it('normalizes product names for matching', () => {
    expect(normalizeMatchKey('  Mozzarella  Fior-di Latte! ')).toBe('mozzarella fior di latte');
  });

  it('matches by normalized name + supplier, then falls back to name', () => {
    const sameSupplier = findMatchingSavedProduct(
      'mozzarella fior di latte',
      catalog,
      'sup-rossi',
      'Rossi Food'
    );
    expect(sameSupplier?.id).toBe('1');

    const fallback = findMatchingSavedProduct(
      'Pomodori Pelati',
      catalog,
      'sup-rossi',
      'Rossi Food'
    );
    expect(fallback?.id).toBe('4');
  });

  it('detects a single price hike with extra cost on the order', () => {
    const result = compareInvoicePrices({
      extractedItems: [
        { name: 'Mozzarella Fior di Latte', unitPrice: 6.85, quantity: 8 },
      ],
      savedProducts: catalog,
      supplierId: 'sup-rossi',
      supplierName: 'Rossi Food',
    });

    expect(result.status).toBe('hikes');
    expect(result.increasedCount).toBe(1);
    expect(result.matchedCount).toBe(1);
    expect(result.totalExtraCostOnOrder).toBe(6.72);
    expect(result.topIncreases[0]).toMatchObject({
      name: 'Mozzarella Fior di Latte',
      previousUnitPrice: 6.01,
      newUnitPrice: 6.85,
      quantity: 8,
    });
    expect(result.topIncreases[0].pctIncrease).toBeCloseTo(13.9767, 3);
  });

  it('aggregates multiple hikes and keeps the top 3 by extra cost', () => {
    const result = compareInvoicePrices({
      extractedItems: [
        { name: 'Mozzarella Fior di Latte', unitPrice: 6.85, quantity: 8 },
        { name: 'Olio Extravergine di Oliva', unitPrice: 9.4, quantity: 6 },
        { name: 'Farina Tipo 00', unitPrice: 1.1, quantity: 25 },
        { name: 'Pomodori Pelati', unitPrice: 2.4, quantity: 12 },
      ],
      savedProducts: catalog,
      supplierId: 'sup-rossi',
    });

    expect(result.increasedCount).toBe(4);
    expect(result.topIncreases).toHaveLength(3);
    expect(result.topIncreases.map((item) => item.name)).toEqual([
      'Mozzarella Fior di Latte',
      'Olio Extravergine di Oliva',
      'Farina Tipo 00',
    ]);
    expect(result.totalExtraCostOnOrder).toBe(19.8);
  });

  it('ignores tiny floating-point noise below 0.5% or €0.01', () => {
    expect(isSignificantPriceIncrease(10, 10.004)).toBe(false);
    expect(isSignificantPriceIncrease(10, 10.04)).toBe(false);
    expect(isSignificantPriceIncrease(6.01, 6.85)).toBe(true);

    const noisy = compareInvoicePrices({
      extractedItems: [
        { name: 'Mozzarella Fior di Latte', unitPrice: 6.014, quantity: 8 },
        { name: 'Farina Tipo 00', unitPrice: 0.923, quantity: 25 },
      ],
      savedProducts: catalog,
      supplierId: 'sup-rossi',
    });

    expect(noisy.status).toBe('stable');
    expect(noisy.increasedCount).toBe(0);
  });

  it('returns the first-baseline state when no saved prices match', () => {
    const result = compareInvoicePrices({
      extractedItems: [
        { name: 'Prosciutto Crudo', unitPrice: 18.5, quantity: 3.2 },
      ],
      savedProducts: catalog,
      supplierId: 'sup-rossi',
    });

    expect(result.status).toBe('baseline');
    expect(result.matchedCount).toBe(0);
    expect(result.increasedCount).toBe(0);
    expect(result.topIncreases).toEqual([]);
  });

  it('returns the stable state when matched prices did not rise, and reports savings on drops', () => {
    const stable = compareInvoicePrices({
      extractedItems: [
        { name: 'Mozzarella Fior di Latte', unitPrice: 6.01, quantity: 8 },
        { name: 'Farina Tipo 00', unitPrice: 0.92, quantity: 10 },
      ],
      savedProducts: catalog,
      supplierId: 'sup-rossi',
    });
    expect(stable.status).toBe('stable');
    expect(stable.increasedCount).toBe(0);
    expect(stable.totalSavingsOnOrder).toBe(0);

    const dropped = compareInvoicePrices({
      extractedItems: [
        { name: 'Olio Extravergine di Oliva', unitPrice: 7.5, quantity: 6 },
      ],
      savedProducts: catalog,
      supplierId: 'sup-rossi',
    });
    expect(dropped.status).toBe('stable');
    expect(dropped.decreasedCount).toBe(1);
    expect(dropped.totalSavingsOnOrder).toBe(5.82);
  });

  it('defaults missing quantity to 1', () => {
    const result = compareInvoicePrices({
      extractedItems: [{ name: 'Mozzarella Fior di Latte', unitPrice: 6.85 }],
      savedProducts: catalog,
      supplierId: 'sup-rossi',
    });
    expect(result.topIncreases[0].quantity).toBe(1);
    expect(result.totalExtraCostOnOrder).toBe(0.84);
  });
});
