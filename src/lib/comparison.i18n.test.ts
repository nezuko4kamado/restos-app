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

const REQUIRED_TOP_LEVEL = ['refresh', 'savedOn', 'savedComparisons', 'noSavedComparisons', 'goToProductsToCompare'] as const;
const REQUIRED_SAVED = [
  'product1',
  'product2',
  'unknownSupplier',
  'defaultUnit',
  'difference',
  'samePrice',
  'deleteComparison',
  'loading',
  'loadError',
  'deleted',
  'deleteError',
  'productsNotFound',
  'created',
  'saveError',
  'notAuthenticated',
  'confirmDelete',
] as const;
const REQUIRED_PRICE = [
  'priceComparison',
  'recommendations',
  'suppliersAnalysis',
  'unknownSupplier',
  'noSupplierData',
  'refreshData',
] as const;

describe('comparison translations', () => {
  it.each(Object.entries(LOCALES))('has complete comparison copy for %s', (lang, translations) => {
    const locale = translations as Record<string, unknown>;

    for (const key of REQUIRED_TOP_LEVEL) {
      expect(typeof locale[key], `${lang}.${key}`).toBe('string');
      expect(String(locale[key]).trim().length).toBeGreaterThan(0);
      expect(String(locale[key])).not.toBe(key);
    }

    const saved = locale.savedComparison as Record<string, unknown> | undefined;
    expect(saved, `${lang} is missing savedComparison`).toBeTruthy();
    for (const key of REQUIRED_SAVED) {
      expect(typeof saved?.[key], `${lang}.savedComparison.${key}`).toBe('string');
      expect(String(saved?.[key]).trim().length).toBeGreaterThan(0);
    }

    const price = locale.priceComparison as Record<string, unknown> | undefined;
    expect(price, `${lang} is missing priceComparison`).toBeTruthy();
    for (const key of REQUIRED_PRICE) {
      expect(typeof price?.[key], `${lang}.priceComparison.${key}`).toBe('string');
      expect(String(price?.[key]).trim().length).toBeGreaterThan(0);
    }

    expect(String(locale.savedComparisons)).not.toMatch(/📊/);
    if (lang !== 'it') {
      expect(String(saved?.product1)).not.toMatch(/^Prodotto/);
    }
  });
});
