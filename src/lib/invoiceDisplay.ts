export type InvoicePaidLike = {
  is_paid?: boolean;
  paid?: boolean;
  isPaid?: boolean;
};

const LANGUAGE_LOCALES: Record<string, string> = {
  it: 'it-IT',
  en: 'en-GB',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  lt: 'lt-LT',
};

export function localeForLanguage(language?: string): string {
  if (!language) return 'it-IT';
  return LANGUAGE_LOCALES[language] || 'it-IT';
}

export function isInvoicePaid(invoice: InvoicePaidLike | null | undefined): boolean {
  if (!invoice) return false;
  return Boolean(invoice.is_paid || invoice.paid || invoice.isPaid);
}

export function formatInvoiceDate(dateString?: string | null, language?: string): string {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return dateString;
  return date.toLocaleDateString(localeForLanguage(language), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function toDateInputValue(dateString?: string | null): string {
  if (!dateString) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return dateString;
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().split('T')[0];
}
