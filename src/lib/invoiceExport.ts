export interface InvoiceExportRow {
  invoice_number?: string;
  supplier_name?: string;
  date?: string;
  total_amount?: number;
  is_paid?: boolean;
  paid?: boolean;
  payment_date?: string | null;
  notes?: string | null;
}

export interface InvoiceExportFilters {
  include_paid?: boolean;
  include_unpaid?: boolean;
  suppliers?: string[];
  search?: string;
  month?: string;
  year?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface InvoiceExportLabels {
  invoiceNumber: string;
  supplier: string;
  date: string;
  total: string;
  status: string;
  paymentDate: string;
  notes: string;
  paid: string;
  unpaid: string;
  sheetName: string;
}

export const DEFAULT_EXPORT_LABELS: InvoiceExportLabels = {
  invoiceNumber: 'Invoice number',
  supplier: 'Supplier',
  date: 'Date',
  total: 'Total amount',
  status: 'Status',
  paymentDate: 'Payment date',
  notes: 'Notes',
  paid: 'Paid',
  unpaid: 'Unpaid',
  sheetName: 'Invoices',
};

export function escapeCsvField(value: unknown): string {
  const str = value == null ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

export function invoiceMatchesExportFilters(
  invoice: InvoiceExportRow,
  filters: InvoiceExportFilters = {},
): boolean {
  const paid = Boolean(invoice.is_paid || invoice.paid);
  if (filters.include_paid === false && paid) return false;
  if (filters.include_unpaid === false && !paid) return false;

  if (filters.suppliers && filters.suppliers.length > 0) {
    if (!invoice.supplier_name || !filters.suppliers.includes(invoice.supplier_name)) {
      return false;
    }
  }

  const query = (filters.search || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (query) {
    const haystack = [
      invoice.invoice_number,
      invoice.supplier_name,
      invoice.notes,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(query)) return false;
  }

  if (invoice.date) {
    const invoiceDate = new Date(invoice.date);
    if (!Number.isNaN(invoiceDate.getTime())) {
      if (filters.month && filters.month !== 'all' && invoiceDate.getMonth().toString() !== filters.month) {
        return false;
      }
      if (filters.year && filters.year !== 'all' && invoiceDate.getFullYear().toString() !== filters.year) {
        return false;
      }
      if (filters.dateFrom && invoice.date.slice(0, 10) < filters.dateFrom) return false;
      if (filters.dateTo && invoice.date.slice(0, 10) > filters.dateTo) return false;
    }
  }

  return true;
}

export function filterInvoicesForExport<T extends InvoiceExportRow>(
  invoices: T[],
  filters: InvoiceExportFilters = {},
): T[] {
  return invoices.filter((invoice) => invoiceMatchesExportFilters(invoice, filters));
}

export function buildInvoiceExportRecords(
  invoices: InvoiceExportRow[],
  labels: InvoiceExportLabels = DEFAULT_EXPORT_LABELS,
): Array<Record<string, string | number>> {
  return invoices.map((invoice) => ({
    [labels.invoiceNumber]: invoice.invoice_number || '',
    [labels.supplier]: invoice.supplier_name || '',
    [labels.date]: invoice.date || '',
    [labels.total]: invoice.total_amount ?? 0,
    [labels.status]: invoice.is_paid || invoice.paid ? labels.paid : labels.unpaid,
    [labels.paymentDate]: invoice.payment_date || '',
    [labels.notes]: invoice.notes || '',
  }));
}

export function buildInvoiceCsv(
  invoices: InvoiceExportRow[],
  labels: InvoiceExportLabels = DEFAULT_EXPORT_LABELS,
): string {
  const headers = [
    labels.invoiceNumber,
    labels.supplier,
    labels.date,
    labels.total,
    labels.status,
    labels.paymentDate,
    labels.notes,
  ];
  const rows = invoices.map((invoice) => [
    invoice.invoice_number || '',
    invoice.supplier_name || '',
    invoice.date || '',
    String(invoice.total_amount ?? 0),
    invoice.is_paid || invoice.paid ? labels.paid : labels.unpaid,
    invoice.payment_date || '',
    invoice.notes || '',
  ]);

  return [
    headers.map(escapeCsvField).join(','),
    ...rows.map((row) => row.map(escapeCsvField).join(',')),
  ].join('\n');
}
