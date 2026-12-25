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

const CONFIRM_KEYS = [
  'title',
  'description',
  'detectedLabel',
  'ownBusinessWarning',
  'existingMatch',
  'newSupplierWarning',
  'useSuggested',
  'confirmCorrect',
  'createNew',
  'pickExisting',
  'editName',
  'editPlaceholder',
  'confirmEdit',
  'cancel',
  'cannotSaveOwnBusiness',
  'scanCancelled',
] as const;

describe('supplier confirmation translations', () => {
  it.each(Object.entries(LOCALES))('has complete copy for %s', (lang, translations) => {
    const confirm = (translations as { supplierConfirm?: Record<string, unknown> }).supplierConfirm;
    const settings = (translations as { settingsSection?: Record<string, unknown> }).settingsSection;
    expect(confirm, `${lang} is missing supplierConfirm`).toBeTruthy();
    expect(typeof settings?.storeNameOcrHint).toBe('string');
    expect(String(settings?.storeNameOcrHint).trim().length).toBeGreaterThan(0);

    for (const key of CONFIRM_KEYS) {
      const value = confirm?.[key];
      expect(typeof value, `${lang}.supplierConfirm.${key}`).toBe('string');
      expect(String(value).trim().length).toBeGreaterThan(0);
    }
  });
});
