import { describe, expect, it } from 'vitest'
import itTranslations from '../locales/it.json'
import enTranslations from '../locales/en.json'
import esTranslations from '../locales/es.json'
import frTranslations from '../locales/fr.json'
import deTranslations from '../locales/de.json'
import ltTranslations from '../locales/lt.json'

const LOCALES = {
  it: itTranslations,
  en: enTranslations,
  es: esTranslations,
  fr: frTranslations,
  de: deTranslations,
  lt: ltTranslations,
} as const

const REQUIRED_KEYS = [
  'hiddenBoth',
  'hiddenProducts',
  'hiddenInvoices',
  'upgradeCta',
  'planFree',
  'planBasic',
  'planPro',
  'planPremium',
] as const

describe('plan visibility copy', () => {
  it('is present in all 6 app languages', () => {
    for (const [lang, translations] of Object.entries(LOCALES)) {
      const copy = (translations as { planVisibility: Record<string, string> }).planVisibility
      for (const key of REQUIRED_KEYS) {
        expect(copy[key], `${lang}.planVisibility.${key}`).toEqual(expect.any(String))
        expect(copy[key].length).toBeGreaterThan(0)
      }
    }
  })
})
