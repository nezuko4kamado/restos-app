import { describe, expect, it } from 'vitest';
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
  'tryCta',
  'badge',
  'banner',
  'scanModalTitle',
  'scanModalHint',
  'scanningTitle',
  'scanningHint',
  'previewTitle',
  'supplierName',
  'invoiceDate',
  'impactTitle',
  'impactBody',
  'vsPrevious',
  'total',
  'scanRealCta',
] as const;

const PRODUCT_KEYS = ['mozzarella', 'oliveOil', 'sanMarzano', 'pizzaFlour', 'prosciutto'] as const;
const UNIT_KEYS = ['kg', 'liter', 'tin', 'tinOne'] as const;

describe('sample invoice translations', () => {
  it.each(Object.entries(LOCALES))('has complete natural copy for %s', (lang, translations) => {
    const sample = (translations as { sampleInvoice?: Record<string, unknown> }).sampleInvoice;
    expect(sample, `${lang} is missing sampleInvoice`).toBeTruthy();

    for (const key of REQUIRED_KEYS) {
      const value = sample?.[key];
      expect(typeof value, `${lang}.sampleInvoice.${key}`).toBe('string');
      expect(String(value).trim().length, `${lang}.sampleInvoice.${key}`).toBeGreaterThan(0);
      expect(String(value)).not.toBe(`sampleInvoice.${key}`);
    }

    const products = sample?.products as Record<string, string>;
    const units = sample?.units as Record<string, string>;
    for (const key of PRODUCT_KEYS) {
      expect(products[key]?.trim().length).toBeGreaterThan(0);
    }
    for (const key of UNIT_KEYS) {
      expect(units[key]?.trim().length).toBeGreaterThan(0);
    }
  });
});
