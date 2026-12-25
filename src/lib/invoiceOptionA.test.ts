import { describe, expect, it } from 'vitest';
import {
  buildInvoiceCsv,
  escapeCsvField,
  filterInvoicesForExport,
} from './invoiceExport';
import { formatInvoiceDate, isInvoicePaid } from './invoiceDisplay';
import { shouldConsumeScan } from './scanQuota';
import { PLAN_LIMITS } from './subscriptionService';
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

const MONTH_KEYS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
] as const;

describe('scan quota accounting', () => {
  it('consumes a scan only after a valid invoice is parsed and saved', () => {
    expect(shouldConsumeScan({ ocrSucceeded: true, invoiceTotal: 119, invoiceSaved: true })).toBe(true);
    expect(shouldConsumeScan({ ocrSucceeded: true, invoiceTotal: 0, invoiceSaved: true })).toBe(false);
    expect(shouldConsumeScan({ ocrSucceeded: true, invoiceTotal: 119, invoiceSaved: false })).toBe(false);
    expect(shouldConsumeScan({ ocrSucceeded: false, invoiceTotal: 119, invoiceSaved: true })).toBe(false);
  });
});

describe('filtered invoice export', () => {
  const invoices = [
    { invoice_number: 'FT-1', supplier_name: 'Ortofruit', date: '2026-01-15', total_amount: 10, is_paid: true, notes: 'ok' },
    { invoice_number: 'FT-2', supplier_name: 'Rossi, "Srl"', date: '2026-02-10', total_amount: 20, is_paid: false, notes: 'da pagare' },
    { invoice_number: 'FT-3', supplier_name: 'Bevande', date: '2025-12-01', total_amount: 30, is_paid: false, notes: '' },
  ];

  it('respects search, month, year, and date-range filters', () => {
    expect(filterInvoicesForExport(invoices, { search: 'rossi' })).toHaveLength(1);
    expect(filterInvoicesForExport(invoices, { month: '0', year: '2026' }).map((inv) => inv.invoice_number)).toEqual(['FT-1']);
    expect(filterInvoicesForExport(invoices, { dateFrom: '2026-02-01', dateTo: '2026-02-28' })).toHaveLength(1);
  });

  it('escapes CSV quotes and uses localized headers', () => {
    expect(escapeCsvField('Rossi, "Srl"')).toBe('"Rossi, ""Srl"""');
    const csv = buildInvoiceCsv(
      filterInvoicesForExport(invoices, { search: 'rossi' }),
      {
        invoiceNumber: 'Numero fattura',
        supplier: 'Fornitore',
        date: 'Data',
        total: 'Importo totale',
        status: 'Stato',
        paymentDate: 'Data pagamento',
        notes: 'Note',
        paid: 'Pagata',
        unpaid: 'Non pagata',
        sheetName: 'Fatture',
      },
    );
    expect(csv.split('\n')[0]).toContain('"Numero fattura"');
    expect(csv).toContain('"Rossi, ""Srl"""');
  });
});

describe('invoice display helpers', () => {
  it('treats paid, is_paid, and isPaid as paid', () => {
    expect(isInvoicePaid({ paid: true })).toBe(true);
    expect(isInvoicePaid({ is_paid: true })).toBe(true);
    expect(isInvoicePaid({ isPaid: true })).toBe(true);
    expect(isInvoicePaid({ paid: false, is_paid: false })).toBe(false);
  });

  it('formats ISO timestamps instead of leaving raw strings', () => {
    const formatted = formatInvoiceDate('2026-12-18T10:00:00.000Z', 'it');
    expect(formatted).not.toContain('T10:00:00');
    expect(formatted).toMatch(/2026/);
  });
});

describe('plan limits copy matches enforced limits', () => {
  it('keeps Free 10, Basic 20, and Pro 50 invoice limits', () => {
    expect(PLAN_LIMITS.free.invoices).toBe(10);
    expect(PLAN_LIMITS.basic.invoices).toBe(20);
    expect(PLAN_LIMITS.pro.invoices).toBe(50);
  });
});

describe('invoice translations', () => {
  it.each(Object.entries(LOCALES))('has invoice UI copy for %s', (lang, translations) => {
    const locale = translations as Record<string, unknown>;
    expect(typeof locale.unknownSupplier, `${lang}.unknownSupplier`).toBe('string');
    expect(typeof locale.filterByMonth, `${lang}.filterByMonth`).toBe('string');
    expect(typeof locale.allMonths, `${lang}.allMonths`).toBe('string');
    for (const key of MONTH_KEYS) {
      expect(typeof locale[key], `${lang}.${key}`).toBe('string');
      expect(String(locale[key])).not.toBe('undefined');
    }
    const loading = locale.invoiceLoadingDialog as Record<string, unknown>;
    expect(typeof loading?.title, `${lang}.invoiceLoadingDialog.title`).toBe('string');
    const section = locale.invoicesSection as Record<string, unknown>;
    expect(typeof section?.filters, `${lang}.invoicesSection.filters`).toBe('string');
    expect(typeof section?.exportInvoiceNumber, `${lang}.invoicesSection.exportInvoiceNumber`).toBe('string');
  });
});
