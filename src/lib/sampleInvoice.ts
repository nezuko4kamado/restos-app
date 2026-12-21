/**
 * Isolated sample invoice used only for the onboarding preview.
 * This module must never write to storage, call OCR, or touch scan quota.
 */

export const SAMPLE_INVOICE_SCAN_DELAY_MS = 600;

export interface SampleInvoiceLine {
  id: string;
  nameKey: string;
  quantity: number;
  unitKey: string;
  unitPriceKey: string;
  unitPrice: number;
  lineTotal: number;
  previousUnitPrice?: number;
  priceChangePercent?: number;
}

export interface SampleInvoicePreviewData {
  supplierNameKey: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  total: number;
  items: SampleInvoiceLine[];
  priceIncreaseCount: number;
  priceIncreaseImpact: number;
}

const SAMPLE_ITEMS: SampleInvoiceLine[] = [
  {
    id: 'mozzarella',
    nameKey: 'sampleInvoice.products.mozzarella',
    quantity: 8,
    unitKey: 'sampleInvoice.units.kg',
    unitPriceKey: 'sampleInvoice.units.kg',
    unitPrice: 6.85,
    lineTotal: 54.8,
    previousUnitPrice: 6.01,
    priceChangePercent: 14,
  },
  {
    id: 'olive-oil',
    nameKey: 'sampleInvoice.products.oliveOil',
    quantity: 6,
    unitKey: 'sampleInvoice.units.liter',
    unitPriceKey: 'sampleInvoice.units.liter',
    unitPrice: 9.4,
    lineTotal: 56.4,
    previousUnitPrice: 8.47,
    priceChangePercent: 11,
  },
  {
    id: 'san-marzano',
    nameKey: 'sampleInvoice.products.sanMarzano',
    quantity: 12,
    unitKey: 'sampleInvoice.units.tin',
    unitPriceKey: 'sampleInvoice.units.tinOne',
    unitPrice: 2.15,
    lineTotal: 25.8,
  },
  {
    id: 'pizza-flour',
    nameKey: 'sampleInvoice.products.pizzaFlour',
    quantity: 25,
    unitKey: 'sampleInvoice.units.kg',
    unitPriceKey: 'sampleInvoice.units.kg',
    unitPrice: 0.92,
    lineTotal: 23,
  },
  {
    id: 'prosciutto',
    nameKey: 'sampleInvoice.products.prosciutto',
    quantity: 3.2,
    unitKey: 'sampleInvoice.units.kg',
    unitPriceKey: 'sampleInvoice.units.kg',
    unitPrice: 18.5,
    lineTotal: 59.2,
  },
];

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getSampleInvoicePreview(): SampleInvoicePreviewData {
  const items = SAMPLE_ITEMS.map((item) => ({ ...item }));
  const total = roundMoney(items.reduce((sum, item) => sum + item.lineTotal, 0));
  const increasedItems = items.filter((item) => (item.priceChangePercent || 0) > 0);
  const priceIncreaseImpact = roundMoney(
    increasedItems.reduce((sum, item) => {
      const previous = item.previousUnitPrice ?? item.unitPrice;
      return sum + (item.unitPrice - previous) * item.quantity;
    }, 0)
  );

  return {
    supplierNameKey: 'sampleInvoice.supplierName',
    invoiceNumber: 'FT-2026-1842',
    invoiceDate: '2026-12-18',
    currency: 'EUR',
    total,
    items,
    priceIncreaseCount: increasedItems.length,
    priceIncreaseImpact,
  };
}

export function isSamplePriceIncrease(item: SampleInvoiceLine): boolean {
  return (item.priceChangePercent || 0) > 0;
}
