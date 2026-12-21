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
  'resultTitle',
  'savedHint',
  'increasesDetected',
  'increasesDetectedOne',
  'increasesCost',
  'baselineTitle',
  'baselineBody',
  'stableTitle',
  'stableBody',
  'savingsBody',
  'upgradeCta',
  'upgradeCtaLowScans',
  'upgradeButton',
  'itemsTitle',
  'qty',
  'total',
] as const;

describe('post-scan translations', () => {
  it.each(Object.entries(LOCALES))('has complete natural copy for %s', (lang, translations) => {
    const postScan = (translations as { postScan?: Record<string, unknown> }).postScan;
    expect(postScan, `${lang} is missing postScan`).toBeTruthy();

    for (const key of REQUIRED_KEYS) {
      const value = postScan?.[key];
      expect(typeof value, `${lang}.postScan.${key}`).toBe('string');
      expect(String(value).trim().length, `${lang}.postScan.${key}`).toBeGreaterThan(0);
      expect(String(value)).not.toBe(`postScan.${key}`);
    }
  });
});
