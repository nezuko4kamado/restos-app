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
  'storeManagedNote',
  'subscribeInAppTitle',
  'subscribeInAppDesc',
  'openAppStore',
  'openGooglePlay',
  'errorPurchaseStart',
  'planChangeAndroidTitle',
  'planChangeAndroidDesc',
  'openGooglePlaySubscriptions',
  'planChangeIosUpgradeTitle',
  'planChangeIosDowngradeTitle',
  'planChangeIosContinue',
  'lifetimeFullAccessTitle',
  'planChangeClose',
] as const

describe('subscription store-billing copy', () => {
  it('is present in all 6 app languages', () => {
    for (const [lang, translations] of Object.entries(LOCALES)) {
      const subscriptions = (translations as { subscriptions: Record<string, string> }).subscriptions
      for (const key of REQUIRED_KEYS) {
        expect(subscriptions[key], `${lang}.subscriptions.${key}`).toEqual(expect.any(String))
        expect(subscriptions[key].length, `${lang}.subscriptions.${key}`).toBeGreaterThan(0)
      }
    }
  })
})
