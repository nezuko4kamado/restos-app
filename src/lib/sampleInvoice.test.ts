import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getSampleInvoicePreview, isSamplePriceIncrease } from './sampleInvoice';

const FORBIDDEN_IMPORTS = [
  '@/lib/ocrService',
  '@/lib/storage',
  '@/lib/supabase',
  'incrementScanCount',
  'extractDataFromImage',
  'klippa_ocr',
];

describe('sample invoice preview data', () => {
  it('returns a realistic 5-line restaurant invoice with two price-increase alerts', () => {
    const sample = getSampleInvoicePreview();

    expect(sample.items).toHaveLength(5);
    expect(sample.invoiceNumber).toBe('FT-2026-1842');
    expect(sample.total).toBe(219.2);
    expect(sample.priceIncreaseCount).toBe(2);
    expect(sample.priceIncreaseImpact).toBe(12.3);

    const alerts = sample.items.filter(isSamplePriceIncrease);
    expect(alerts.map((item) => item.id)).toEqual(['mozzarella', 'olive-oil']);
    expect(alerts.map((item) => item.priceChangePercent)).toEqual([14, 11]);
  });

  it('returns a fresh copy so preview rendering cannot mutate shared sample state', () => {
    const first = getSampleInvoicePreview();
    first.items[0].unitPrice = 1;
    const second = getSampleInvoicePreview();
    expect(second.items[0].unitPrice).toBe(6.85);
  });

  it('keeps sample invoice modules isolated from OCR, storage, and Supabase writes', () => {
    const files = [
      'src/lib/sampleInvoice.ts',
      'src/components/SampleInvoicePreview.tsx',
      'src/components/SampleInvoiceCta.tsx',
      'src/components/ScanInvoiceStartDialog.tsx',
    ];

    for (const file of files) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      for (const forbidden of FORBIDDEN_IMPORTS) {
        expect(source, `${file} must not reference ${forbidden}`).not.toContain(forbidden);
      }
    }
  });
});
