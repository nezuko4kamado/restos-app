import { supabase } from './supabase';
import { filterInvoicesForCurrentPlan } from './planVisibility';
import * as XLSX from 'xlsx';
import {
  buildInvoiceCsv,
  buildInvoiceExportRecords,
  DEFAULT_EXPORT_LABELS,
  filterInvoicesForExport,
  type InvoiceExportFilters,
  type InvoiceExportLabels,
} from './invoiceExport';

// CRITICAL FIX: Use the correct invoice table name
const INVOICES_TABLE = 'app_43909_invoices';

interface VATBreakdownItem {
  rate: number;
  vatAmount: number;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  supplier_id: string;
  supplier_name: string;
  date: string;
  total_amount: number;
  is_paid: boolean;
  payment_date?: string;
  notes?: string;
  vat_breakdown?: VATBreakdownItem[];
  items?: Array<{
    name: string;
    quantity: number;
    unit_price: number;
    total: number;
    vat_rate?: number;
  }>;
  created_at: string;
  updated_at: string;
}

export interface InvoiceFilters {
  supplier?: string;
  /** Canonical supplier id; matched together with the known name variants. */
  supplierId?: string;
  /** All stored name variants of one canonical supplier (legacy rows without supplier_id). */
  supplierNames?: string[];
  isPaid?: boolean;
  dateFrom?: string;
  dateTo?: string;
}

export interface InvoiceStats {
  total_invoices: number;
  paid_invoices: number;
  unpaid_invoices: number;
  total_amount: number;
  paid_amount: number;
  unpaid_amount: number;
  total_vat: number;
}

export interface ProductLink {
  invoice_id: string;
  invoice_product_name: string;
  catalog_product_id: string;
  created_at: string;
}

interface LiveProductLinkRow {
  invoice_id: string;
  product_id: string;
  product_name?: string | null;
  created_at: string;
}

function mapLiveProductLink(row: LiveProductLinkRow): ProductLink {
  return {
    invoice_id: row.invoice_id,
    invoice_product_name: row.product_name || '',
    catalog_product_id: row.product_id,
    created_at: row.created_at,
  };
}

async function getAuthenticatedUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export class InvoiceService {
  static async getInvoices(filters?: InvoiceFilters): Promise<Invoice[]> {
    try {
      console.log('🔍 InvoiceService.getInvoices() - Querying table:', INVOICES_TABLE);
      let query = supabase
        .from(INVOICES_TABLE)
        .select('*')
        .order('date', { ascending: false });

      const supplierNames = (filters?.supplierNames ?? []).filter(Boolean);
      if (filters?.supplierId || supplierNames.length > 0) {
        // Prefer the canonical supplier_id, falling back to the legacy name variants.
        const conditions: string[] = [];
        if (filters?.supplierId) conditions.push(`supplier_id.eq.${filters.supplierId}`);
        if (supplierNames.length > 0) {
          const quoted = supplierNames.map(name => `"${name.replace(/"/g, '\\"')}"`).join(',');
          conditions.push(`supplier_name.in.(${quoted})`);
        }
        query = query.or(conditions.join(','));
      } else if (filters?.supplier) {
        query = query.eq('supplier_name', filters.supplier);
      }

      if (filters?.isPaid !== undefined) {
        query = query.eq('is_paid', filters.isPaid);
      }

      if (filters?.dateFrom) {
        query = query.gte('date', filters.dateFrom);
      }

      if (filters?.dateTo) {
        query = query.lte('date', filters.dateTo);
      }

      const { data, error } = await query;

      if (error) {
        console.error('❌ Error fetching invoices from', INVOICES_TABLE, ':', error);
        throw error;
      }

      const visible = await filterInvoicesForCurrentPlan(data || []);
      console.log('✅ InvoiceService.getInvoices() - Found', visible.length, 'invoices');
      return visible;
    } catch (error) {
      console.error('❌ Error in getInvoices:', error);
      return [];
    }
  }

  static async getInvoiceStats(): Promise<InvoiceStats> {
    try {
      console.log('📊 InvoiceService.getInvoiceStats() - Querying table:', INVOICES_TABLE);
      const { data: invoicesRaw, error } = await supabase
        .from(INVOICES_TABLE)
        .select('*');

      if (error) {
        console.error('❌ Error fetching invoice stats from', INVOICES_TABLE, ':', error);
        throw error;
      }

      const invoices = await filterInvoicesForCurrentPlan(invoicesRaw || []);

      const stats: InvoiceStats = {
        total_invoices: invoices?.length || 0,
        paid_invoices: 0,
        unpaid_invoices: 0,
        total_amount: 0,
        paid_amount: 0,
        unpaid_amount: 0,
        total_vat: 0
      };

      invoices?.forEach(invoice => {
        stats.total_amount += invoice.total_amount || 0;
        
        if (invoice.is_paid) {
          stats.paid_invoices++;
          stats.paid_amount += invoice.total_amount || 0;
        } else {
          stats.unpaid_invoices++;
          stats.unpaid_amount += invoice.total_amount || 0;
        }

        // Calculate total VAT
        if (invoice.vat_breakdown && Array.isArray(invoice.vat_breakdown)) {
          invoice.vat_breakdown.forEach((vat: VATBreakdownItem) => {
            stats.total_vat += vat.vatAmount || 0;
          });
        }
      });

      console.log('✅ InvoiceService.getInvoiceStats() - Stats:', stats);
      return stats;
    } catch (error) {
      console.error('❌ Error calculating invoice stats:', error);
      return {
        total_invoices: 0,
        paid_invoices: 0,
        unpaid_invoices: 0,
        total_amount: 0,
        paid_amount: 0,
        unpaid_amount: 0,
        total_vat: 0
      };
    }
  }

  static async markAsPaid(invoiceId: string): Promise<void> {
    const { error } = await supabase
      .from(INVOICES_TABLE)
      .update({ 
        is_paid: true,
        payment_date: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', invoiceId);

    if (error) throw error;
  }

  static async markAsUnpaid(invoiceId: string): Promise<void> {
    const { error } = await supabase
      .from(INVOICES_TABLE)
      .update({ 
        is_paid: false,
        payment_date: null,
        updated_at: new Date().toISOString()
      })
      .eq('id', invoiceId);

    if (error) throw error;
  }

  static async deleteInvoice(invoiceId: string): Promise<void> {
    // Product-link cleanup is best-effort and must never block invoice deletion.
    try {
      await supabase
        .from('invoice_product_links')
        .delete()
        .eq('invoice_id', invoiceId);
    } catch (linkError) {
      console.warn('⚠️ invoice_product_links cleanup skipped:', linkError);
    }

    // Then delete the invoice
    const { error } = await supabase
      .from(INVOICES_TABLE)
      .delete()
      .eq('id', invoiceId);

    if (error) throw error;
  }

  static async exportToExcel(options: InvoiceExportFilters & {
    invoices?: Invoice[];
    labels?: InvoiceExportLabels;
  }): Promise<Blob> {
    const source = options.invoices ?? await this.getInvoices({
      supplierNames: options.suppliers,
      dateFrom: options.dateFrom,
      dateTo: options.dateTo,
    });
    const filteredInvoices = filterInvoicesForExport(source, options);
    const labels = options.labels ?? DEFAULT_EXPORT_LABELS;
    const excelData = buildInvoiceExportRecords(filteredInvoices, labels);

    const ws = XLSX.utils.json_to_sheet(excelData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, labels.sheetName.slice(0, 31) || 'Invoices');

    const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  static async exportToCSV(options: InvoiceExportFilters & {
    invoices?: Invoice[];
    labels?: InvoiceExportLabels;
  }): Promise<string> {
    const source = options.invoices ?? await this.getInvoices({
      supplierNames: options.suppliers,
      dateFrom: options.dateFrom,
      dateTo: options.dateTo,
    });
    const filteredInvoices = filterInvoicesForExport(source, options);
    return buildInvoiceCsv(filteredInvoices, options.labels ?? DEFAULT_EXPORT_LABELS);
  }

  // Product linking methods
  static async getProductLinks(): Promise<ProductLink[]> {
    try {
      const { data, error } = await supabase
        .from('invoice_product_links')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching product links:', error);
        return [];
      }

      return ((data || []) as LiveProductLinkRow[]).map(mapLiveProductLink);
    } catch (error) {
      console.error('Error in getProductLinks:', error);
      return [];
    }
  }

  static async linkProduct(
    invoiceId: string,
    invoiceProductName: string,
    catalogProductId: string
  ): Promise<void> {
    try {
      const userId = await getAuthenticatedUserId();
      if (!userId) {
        console.warn('⚠️ invoice_product_links skipped: user not authenticated');
        return;
      }

      const { data: existing } = await supabase
        .from('invoice_product_links')
        .select('id')
        .eq('invoice_id', invoiceId)
        .eq('product_name', invoiceProductName)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from('invoice_product_links')
          .update({
            product_id: catalogProductId,
            product_name: invoiceProductName,
            updated_at: new Date().toISOString()
          })
          .eq('invoice_id', invoiceId)
          .eq('product_name', invoiceProductName);

        if (error) {
          console.warn('⚠️ invoice_product_links update skipped:', error.message);
        }
      } else {
        const { error } = await supabase
          .from('invoice_product_links')
          .insert({
            user_id: userId,
            invoice_id: invoiceId,
            product_id: catalogProductId,
            product_name: invoiceProductName,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          });

        if (error) {
          console.warn('⚠️ invoice_product_links insert skipped:', error.message);
        }
      }
    } catch (error) {
      console.error('Error linking product:', error);
    }
  }

  static async unlinkProduct(invoiceId: string, invoiceProductName: string): Promise<void> {
    try {
      const { error } = await supabase
        .from('invoice_product_links')
        .delete()
        .eq('invoice_id', invoiceId)
        .eq('product_name', invoiceProductName);

      if (error) {
        console.warn('⚠️ invoice_product_links unlink skipped:', error.message);
      }
    } catch (error) {
      console.error('Error unlinking product:', error);
    }
  }
}