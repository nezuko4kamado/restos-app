import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { 
  FileText, 
  Search, 
  Filter, 
  Download,
  CheckCircle2,
  Circle,
  Calendar,
  Trash2,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Link as LinkIcon,
  X
} from 'lucide-react';
import { ScanInvoiceButton } from '@/components/InvoiceScanFlow';
import { SampleInvoiceCta } from '@/components/SampleInvoiceCta';
import { InvoiceService, type Invoice as InvoiceType, type InvoiceFilters } from '@/lib/invoiceService';
import { getProducts, getSuppliers, updateInvoice, type Product } from '@/lib/storage';
import { toast } from 'sonner';
import { formatPrice } from '@/lib/currency';
import type { Settings, Supplier } from '@/types';
import { useLanguage } from '@/lib/i18n';
import { useAuth } from '@/contexts/AuthContext';
import { demoInvoices, demoSuppliers } from '@/lib/demoData';
import { formatInvoiceDate, isInvoicePaid } from '@/lib/invoiceDisplay';
import { ModernDeleteDialog } from '@/components/ModernDeleteDialog';
import type { InvoiceExportLabels } from '@/lib/invoiceExport';
import {
  buildSupplierIndex,
  buildSupplierOptions,
  findUnlinkedInvoiceSuppliers,
  getCanonicalSupplierKey,
  getCanonicalSupplierName,
  supplierNameKey,
  type SupplierFilterOption,
  type SupplierIndex,
} from '@/lib/supplierUtils';

interface VATBreakdown {
  rate: number;
  amount: number;
}

interface InvoiceProduct {
  name: string;
  quantity: number;
  unit_price: number;
  total: number;
  vat_rate?: number;
}

interface InvoicesSectionProps {
  settings: Settings;
  onInvoicesChanged?: () => void;
  onScanInvoice?: () => void;
  onTrySampleInvoice?: () => void;
  refreshKey?: number;
}

/**
 * Normalize an invoice item from any source (OCR, manual, DB) into a consistent InvoiceProduct shape.
 * Handles field name variations: price/unit_price, totalLine/total/total_price, vatRate/vat_rate, etc.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeInvoiceItem(raw: any): InvoiceProduct {
  const name = raw.name || raw.custom_product_name || raw.description || '';
  const quantity = Number(raw.quantity) || 0;
  const unit_price = Number(raw.unit_price ?? raw.price ?? raw.discounted_price ?? 0);
  const total = Number(raw.total ?? raw.totalLine ?? raw.total_price ?? raw.total_amount ?? (unit_price * quantity));
  const vat_rate = raw.vat_rate !== undefined
    ? Number(raw.vat_rate)
    : raw.vatRate !== undefined
      ? Number(raw.vatRate)
      : undefined;

  return { name, quantity, unit_price, total, vat_rate };
}

export function InvoicesSection({ settings, onInvoicesChanged, onScanInvoice, onTrySampleInvoice, refreshKey = 0 }: InvoicesSectionProps) {
  const { t, language } = useLanguage();
  const { isDemoMode } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceType[]>([]);
  const [stats, setStats] = useState({
    total_invoices: 0,
    paid_invoices: 0,
    unpaid_invoices: 0,
    total_amount: 0,
    paid_amount: 0,
    unpaid_amount: 0,
    total_vat: 0
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [filterSupplier, setFilterSupplier] = useState<string>('all');
  const [filterMonth, setFilterMonth] = useState<string>('all');
  const [filterYear, setFilterYear] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  // De-duplicated supplier filter options, keyed by canonical supplier identity.
  const [supplierOptions, setSupplierOptions] = useState<SupplierFilterOption[]>([]);
  
  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(20);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [invoicePendingDelete, setInvoicePendingDelete] = useState<string | null>(null);

  // Expansion and linking states
  const [expandedInvoices, setExpandedInvoices] = useState<Set<string>>(new Set());
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [selectedInvoiceProduct, setSelectedInvoiceProduct] = useState<{
    invoiceId: string;
    productName: string;
  } | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [productLinks, setProductLinks] = useState<Map<string, string>>(new Map());

  const currency = settings.defaultCurrency || 'EUR';

  useEffect(() => {
    console.log(' InvoicesSection useEffect triggered');
    loadData();
    // Supplier filtering now happens client-side on the canonical supplier key,
    // so changing it must not trigger another network round-trip.
  }, [filterStatus, dateFrom, dateTo, refreshKey, isDemoMode]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterStatus, filterSupplier, filterMonth, filterYear, dateFrom, dateTo]);

  useEffect(() => {
    if (linkDialogOpen) {
      loadCatalogProducts();
    }
  }, [linkDialogOpen]);

  const loadData = async () => {
    try {
      console.log('🔄 InvoicesSection.loadData() called');
      setLoading(true);

      if (isDemoMode) {
        const mappedDemoInvoices = demoInvoices.map((invoice) => ({
          id: invoice.id,
          invoice_number: invoice.invoice_number,
          supplier_id: invoice.supplier_id,
          supplier_name: invoice.supplier_name || '',
          date: invoice.date,
          total_amount: Number((invoice as { total_amount?: number }).total_amount ?? invoice.amount ?? 0),
          is_paid: isInvoicePaid(invoice),
          notes: invoice.notes,
          items: invoice.items,
          created_at: invoice.created_at,
          updated_at: invoice.updated_at,
        })) as unknown as InvoiceType[];
        setInvoices(mappedDemoInvoices);
        setSuppliers(demoSuppliers);
        const supplierIndex = buildSupplierIndex(demoSuppliers);
        setSupplierOptions(buildSupplierOptions(mappedDemoInvoices, supplierIndex));
        setStats({
          total_invoices: mappedDemoInvoices.length,
          paid_invoices: mappedDemoInvoices.filter((inv) => inv.is_paid).length,
          unpaid_invoices: mappedDemoInvoices.filter((inv) => !inv.is_paid).length,
          total_amount: mappedDemoInvoices.reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0),
          paid_amount: mappedDemoInvoices.filter((inv) => inv.is_paid).reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0),
          unpaid_amount: mappedDemoInvoices.filter((inv) => !inv.is_paid).reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0),
          total_vat: 0,
        });
        return;
      }
      
      const filters: InvoiceFilters = {};
      if (filterStatus !== 'all') {
        filters.isPaid = filterStatus === 'paid';
      }
      if (dateFrom) {
        filters.dateFrom = dateFrom;
      }
      if (dateTo) {
        filters.dateTo = dateTo;
      }

      const [loadedInvoices, invoiceStats, loadedSuppliers] = await Promise.all([
        InvoiceService.getInvoices(filters),
        InvoiceService.getInvoiceStats(),
        getSuppliers()
      ]);

      setInvoices(loadedInvoices);
      setStats(invoiceStats);
      setSuppliers(loadedSuppliers);

      // CRITICAL FIX: resolve suppliers through their canonical id before building any
      // list, so OCR name variants ("ROSSI SRL", "Rossi Srl ") collapse into one entry.
      const supplierIndex = buildSupplierIndex(loadedSuppliers);
      setSupplierOptions(buildSupplierOptions(loadedInvoices, supplierIndex));

      // Self-heal legacy rows: persist the missing supplier link for invoices that
      // were stored with a name only. Runs once per load and is safe to repeat.
      await backfillMissingSupplierIds(loadedInvoices, supplierIndex);

      // Load product links
      await loadProductLinks();
    } catch (error) {
      console.error('❌ Error loading invoices in InvoicesSection:', error);
      toast.error(t('invoicesSection.errorLoadingInvoices'));
    } finally {
      setLoading(false);
    }
  };

  const backfillMissingSupplierIds = async (
    loadedInvoices: InvoiceType[],
    supplierIndex: SupplierIndex
  ) => {
    const links = findUnlinkedInvoiceSuppliers(loadedInvoices, supplierIndex);
    if (links.length === 0) return;

    try {
      await Promise.all(
        links.map(link =>
          updateInvoice(link.id, { supplier_id: link.supplier_id, supplier_name: link.supplier_name })
        )
      );
      const linkedById = new Map(links.map(link => [link.id, link]));
      setInvoices(prev =>
        prev.map(invoice => {
          const link = linkedById.get(invoice.id);
          return link ? { ...invoice, supplier_id: link.supplier_id, supplier_name: link.supplier_name } : invoice;
        })
      );
    } catch (error) {
      console.error('❌ Error backfilling invoice supplier_id:', error);
    }
  };

  const loadProductLinks = async () => {
    try {
      const links = await InvoiceService.getProductLinks();
      const linkMap = new Map<string, string>();
      links.forEach(link => {
        const key = `${link.invoice_id}_${link.invoice_product_name}`;
        linkMap.set(key, link.catalog_product_id);
      });
      setProductLinks(linkMap);
    } catch (error) {
      console.error('❌ Error loading product links:', error);
    }
  };

  const loadCatalogProducts = async () => {
    try {
      setLoadingProducts(true);
      const products = await getProducts();
      setCatalogProducts(products);
    } catch (error) {
      console.error('❌ Error loading catalog products:', error);
      toast.error('Errore caricando prodotti dal catalogo');
    } finally {
      setLoadingProducts(false);
    }
  };

  const toggleInvoiceExpansion = (invoiceId: string) => {
    setExpandedInvoices(prev => {
      const newSet = new Set(prev);
      if (newSet.has(invoiceId)) {
        newSet.delete(invoiceId);
      } else {
        newSet.add(invoiceId);
      }
      return newSet;
    });
  };

  const handleOpenLinkDialog = (invoiceId: string, productName: string) => {
    setSelectedInvoiceProduct({ invoiceId, productName });
    setLinkDialogOpen(true);
    setProductSearchQuery('');
  };

  const handleLinkProduct = async (catalogProductId: string) => {
    if (!selectedInvoiceProduct) return;

    try {
      await InvoiceService.linkProduct(
        selectedInvoiceProduct.invoiceId,
        selectedInvoiceProduct.productName,
        catalogProductId
      );
      
      toast.success(t('invoicesSection.productLinked') || 'Prodotto collegato con successo');
      setLinkDialogOpen(false);
      await loadProductLinks();
    } catch (error) {
      console.error('❌ Error linking product:', error);
      toast.error(t('invoicesSection.errorLinkingProduct') || 'Errore collegando il prodotto');
    }
  };

  const handleUnlinkProduct = async (invoiceId: string, productName: string) => {
    try {
      await InvoiceService.unlinkProduct(invoiceId, productName);
      toast.success(t('invoicesSection.productUnlinked') || 'Collegamento rimosso');
      await loadProductLinks();
    } catch (error) {
      console.error('❌ Error unlinking product:', error);
      toast.error(t('invoicesSection.errorUnlinkingProduct') || 'Errore rimuovendo il collegamento');
    }
  };

  const getLinkedProduct = (invoiceId: string, productName: string): Product | null => {
    const key = `${invoiceId}_${productName}`;
    const catalogProductId = productLinks.get(key);
    if (!catalogProductId) return null;
    
    return catalogProducts.find(p => p.id === catalogProductId) || null;
  };

  const calculatePriceDifference = (invoicePrice: number, catalogPrice: number) => {
    const diff = invoicePrice - catalogPrice;
    const percent = catalogPrice > 0 ? (diff / catalogPrice) * 100 : 0;
    return { diff, percent };
  };

  const handleTogglePaymentStatus = async (invoice: InvoiceType) => {
    try {
      if (invoice.is_paid) {
        await InvoiceService.markAsUnpaid(invoice.id);
        toast.success(t('invoicesSection.invoiceMarkedUnpaid'));
      } else {
        await InvoiceService.markAsPaid(invoice.id);
        toast.success(t('invoicesSection.invoiceMarkedPaid'));
      }
      
      await loadData();
      
      if (onInvoicesChanged) {
        onInvoicesChanged();
      }
    } catch (error) {
      console.error('❌ Error toggling payment status:', error);
      toast.error(t('invoicesSection.errorUpdatingStatus'));
    }
  };

  const handleDeleteInvoice = (invoiceId: string) => {
    setInvoicePendingDelete(invoiceId);
  };

  const confirmDeleteInvoice = async () => {
    if (!invoicePendingDelete) return;
    const invoiceId = invoicePendingDelete;
    setInvoicePendingDelete(null);

    if (isDemoMode) {
      setInvoices((prev) => prev.filter((invoice) => invoice.id !== invoiceId));
      toast.success(t('invoicesSection.invoiceDeleted'));
      return;
    }

    try {
      await InvoiceService.deleteInvoice(invoiceId);
      toast.success(t('invoicesSection.invoiceDeleted'));
      await loadData();
      
      if (onInvoicesChanged) {
        onInvoicesChanged();
      }
    } catch (error) {
      console.error('Error deleting invoice:', error);
      toast.error(t('invoicesSection.errorDeletingInvoice'));
    }
  };

  const getExportSupplierNames = (): string[] | undefined => {
    if (filterSupplier === 'all') return undefined;
    const names = new Set<string>();
    for (const invoice of invoices) {
      if (getCanonicalSupplierKey(invoice, supplierIndex) === filterSupplier && invoice.supplier_name) {
        names.add(invoice.supplier_name);
      }
    }
    return [...names];
  };

  const getExportLabels = (): InvoiceExportLabels => ({
    invoiceNumber: t('invoicesSection.exportInvoiceNumber'),
    supplier: t('invoicesSection.exportSupplier'),
    date: t('invoicesSection.exportDate'),
    total: t('invoicesSection.exportTotal'),
    status: t('invoicesSection.exportStatus'),
    paymentDate: t('invoicesSection.exportPaymentDate'),
    notes: t('invoicesSection.exportNotes'),
    paid: t('invoicesSection.paidStatus'),
    unpaid: t('invoicesSection.unpaidStatus'),
    sheetName: t('invoicesSection.exportSheetName'),
  });

  const handleExportExcel = async () => {
    try {
      const blob = await InvoiceService.exportToExcel({
        invoices: filteredInvoices,
        include_paid: filterStatus !== 'unpaid',
        include_unpaid: filterStatus !== 'paid',
        suppliers: getExportSupplierNames(),
        search: searchQuery,
        month: filterMonth,
        year: filterYear,
        dateFrom,
        dateTo,
        labels: getExportLabels(),
      });

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fatture_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      toast.success(t('invoicesSection.exportExcelCompleted'));
    } catch (error) {
      console.error('Error exporting to Excel:', error);
      toast.error(t('invoicesSection.errorExportingExcel'));
    }
  };

  const handleExportCSV = async () => {
    try {
      const csv = await InvoiceService.exportToCSV({
        invoices: filteredInvoices,
        include_paid: filterStatus !== 'unpaid',
        include_unpaid: filterStatus !== 'paid',
        suppliers: getExportSupplierNames(),
        search: searchQuery,
        month: filterMonth,
        year: filterYear,
        dateFrom,
        dateTo,
        labels: getExportLabels(),
      });

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fatture_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      toast.success(t('invoicesSection.exportCSVCompleted'));
    } catch (error) {
      console.error('Error exporting to CSV:', error);
      toast.error(t('invoicesSection.errorExportingCSV'));
    }
  };

  const getVATBreakdown = (invoice: InvoiceType): VATBreakdown[] => {
    if (invoice.vat_breakdown && invoice.vat_breakdown.length > 0) {
      return invoice.vat_breakdown.map(item => ({
        rate: item.rate,
        amount: item.vatAmount
      }));
    }
    return [];
  };

  const formatDate = (dateString: string) => formatInvoiceDate(dateString, language);

  const getVATBadgeColor = (vatRate: number) => {
    if (vatRate === 0) return 'bg-gray-100 text-gray-600 border-gray-300';
    if (vatRate <= 5) return 'bg-blue-100 text-blue-600 border-blue-300';
    if (vatRate <= 10) return 'bg-green-100 text-green-600 border-green-300';
    if (vatRate <= 20) return 'bg-yellow-100 text-yellow-600 border-yellow-300';
    return 'bg-red-100 text-red-600 border-red-300';
  };

  // Compute available years dynamically from loaded invoices
  const availableYears = Array.from(
    new Set(invoices.map(inv => new Date(inv.date).getFullYear().toString()))
  ).sort((a, b) => parseInt(b) - parseInt(a));

  const monthNames = [
    t('invoicesSection.january') || 'Gennaio',
    t('invoicesSection.february') || 'Febbraio',
    t('invoicesSection.march') || 'Marzo',
    t('invoicesSection.april') || 'Aprile',
    t('invoicesSection.may') || 'Maggio',
    t('invoicesSection.june') || 'Giugno',
    t('invoicesSection.july') || 'Luglio',
    t('invoicesSection.august') || 'Agosto',
    t('invoicesSection.september') || 'Settembre',
    t('invoicesSection.october') || 'Ottobre',
    t('invoicesSection.november') || 'Novembre',
    t('invoicesSection.december') || 'Dicembre',
  ];

  const supplierIndex = useMemo(() => buildSupplierIndex(suppliers), [suppliers]);

  const filteredInvoices = useMemo(() => {
    const query = searchQuery.replace(/\s+/g, " ").trim().toLowerCase();
    return invoices.filter(invoice => {
      const supplierName = getCanonicalSupplierName(invoice, supplierIndex).toLowerCase();
      const matchesSearch =
        !query ||
        (invoice.invoice_number || '').toLowerCase().includes(query) ||
        supplierName.includes(query) ||
        (invoice.supplier_name || "").toLowerCase().includes(query) ||
        (invoice.notes || '').toLowerCase().includes(query);

      const matchesSupplier =
        filterSupplier === 'all' || getCanonicalSupplierKey(invoice, supplierIndex) === filterSupplier;

      const invoiceDate = new Date(invoice.date);
      const matchesMonth = filterMonth === 'all' || invoiceDate.getMonth().toString() === filterMonth;
      const matchesYear = filterYear === 'all' || invoiceDate.getFullYear().toString() === filterYear;

      return matchesSearch && matchesSupplier && matchesMonth && matchesYear;
    });
  }, [invoices, searchQuery, filterSupplier, filterMonth, filterYear, supplierIndex]);

  const filteredStats = useMemo(() => {
    const paid = filteredInvoices.filter(inv => inv.is_paid);
    const unpaid = filteredInvoices.filter(inv => !inv.is_paid);
    return {
      total_invoices: filteredInvoices.length,
      paid_invoices: paid.length,
      unpaid_invoices: unpaid.length,
      paid_amount: paid.reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0),
      unpaid_amount: unpaid.reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0),
    };
  }, [filteredInvoices]);

  const filteredCatalogProducts = catalogProducts.filter(product =>
    product.name.toLowerCase().includes(productSearchQuery.toLowerCase()) ||
    product.category?.toLowerCase().includes(productSearchQuery.toLowerCase())
  );

  const totalPages = Math.ceil(filteredInvoices.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedInvoices = filteredInvoices.slice(startIndex, endIndex);

  const handlePreviousPage = () => {
    setCurrentPage(prev => Math.max(1, prev - 1));
  };

  const handleNextPage = () => {
    setCurrentPage(prev => Math.min(totalPages, prev + 1));
  };

  const handleItemsPerPageChange = (value: string) => {
    setItemsPerPage(Number(value));
    setCurrentPage(1);
  };

  const PaginationControls = () => (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 py-4">
      <div className="flex items-center gap-2">
        <Label className="text-sm text-slate-600">{t('invoicesSection.itemsPerPage') || 'Fatture per pagina'}:</Label>
        <Select value={itemsPerPage.toString()} onValueChange={handleItemsPerPageChange}>
          <SelectTrigger className="w-20">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="10">10</SelectItem>
            <SelectItem value="20">20</SelectItem>
            <SelectItem value="50">50</SelectItem>
            <SelectItem value="100">100</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <span className="text-sm text-slate-600">
          {t('invoicesSection.page') || 'Pagina'} {currentPage} {t('invoicesSection.of') || 'di'} {totalPages}
        </span>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={handlePreviousPage}
            disabled={currentPage === 1}
            className="h-8 w-8 p-0"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleNextPage}
            disabled={currentPage === totalPages}
            className="h-8 w-8 p-0"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center space-y-4">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mx-auto"></div>
          <p className="text-slate-600">{t('invoicesSection.loadingInvoices')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 overflow-x-hidden max-w-full">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-800 dark:text-slate-100">{t('invoices')}</h2>
        </div>
        <div className="flex flex-col gap-2 w-full sm:w-auto">
          <ScanInvoiceButton
            label={t('scanInvoice')}
            onClick={() => onScanInvoice?.()}
          />
          {invoices.length === 0 && onTrySampleInvoice && (
            <SampleInvoiceCta onClick={onTrySampleInvoice} />
          )}
        </div>
      </div>

      {/* Header Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="bg-gradient-to-br from-blue-50 to-indigo-50 border-2 border-blue-200">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-600 mb-1">{t('invoicesSection.totalInvoices')}</p>
                <p className="text-3xl font-bold text-blue-600">{filteredStats.total_invoices}</p>
              </div>
              <FileText className="h-12 w-12 text-blue-600 opacity-50" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-600 mb-1">{t('invoicesSection.paid')}</p>
                <p className="text-3xl font-bold text-green-600">{filteredStats.paid_invoices}</p>
                <p className="text-xs text-slate-500 mt-1">{formatPrice(filteredStats.paid_amount, currency)}</p>
              </div>
              <CheckCircle2 className="h-12 w-12 text-green-600 opacity-50" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-orange-50 to-red-50 border-2 border-orange-200">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-600 mb-1">{t('invoicesSection.unpaid')}</p>
                <p className="text-3xl font-bold text-orange-600">{filteredStats.unpaid_invoices}</p>
                <p className="text-xs text-slate-500 mt-1">{formatPrice(filteredStats.unpaid_amount, currency)}</p>
              </div>
              <Circle className="h-12 w-12 text-orange-600 opacity-50" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters and Actions */}
      <Card>
        <CardContent className="p-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 md:hidden">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px] gap-2"
                onClick={() => setFiltersOpen((open) => !open)}
                aria-expanded={filtersOpen}
              >
                <Filter className="h-4 w-4" />
                {t('invoicesSection.filters')}
              </Button>
              <p className="text-sm font-semibold text-orange-600">
                {t('invoicesSection.unpaid')}: {formatPrice(filteredStats.unpaid_amount, currency)}
              </p>
            </div>

            <div className={`${filtersOpen ? 'block' : 'hidden'} md:block space-y-4`}>
            <div>
              <Label className="text-sm mb-2 block">{t('invoicesSection.searchInvoice')}</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  placeholder={t('invoicesSection.searchPlaceholder')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 min-h-[44px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <Label className="text-sm mb-2 block">{t('invoicesSection.state')}</Label>
                <Select value={filterStatus} onValueChange={(value: 'all' | 'paid' | 'unpaid') => setFilterStatus(value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('invoicesSection.all')}</SelectItem>
                    <SelectItem value="paid">{t('invoicesSection.paidStatus')}</SelectItem>
                    <SelectItem value="unpaid">{t('invoicesSection.unpaidStatus')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-sm mb-2 block">{t('invoicesSection.supplier')}</Label>
                <Select value={filterSupplier} onValueChange={setFilterSupplier}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('invoicesSection.allSuppliers')}</SelectItem>
                    {supplierOptions.map(option => (
                      <SelectItem key={option.key} value={option.key}>
                        {option.label} ({option.count})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-sm mb-2 block">{t('invoicesSection.dateFrom')}</Label>
                <Input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>

              <div>
                <Label className="text-sm mb-2 block">{t('invoicesSection.dateTo')}</Label>
                <Input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>

              <div>
                <Label className="text-sm mb-2 block">{t('invoicesSection.filterByMonth') || 'Mese'}</Label>
                <Select value={filterMonth} onValueChange={setFilterMonth}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('invoicesSection.allMonths') || 'Tutti i mesi'}</SelectItem>
                    {monthNames.map((name, idx) => (
                      <SelectItem key={idx} value={String(idx)}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-sm mb-2 block">{t('invoicesSection.filterByYear') || 'Anno'}</Label>
                <Select value={filterYear} onValueChange={setFilterYear}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('invoicesSection.allYears') || 'Tutti gli anni'}</SelectItem>
                    {availableYears.map(year => (
                      <SelectItem key={year} value={year}>
                        {year}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                className="gap-2"
              >
                <FileSpreadsheet className="h-4 w-4" />
                {t('invoicesSection.exportExcel')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCSV}
                className="gap-2"
              >
                <Download className="h-4 w-4" />
                {t('invoicesSection.exportCSV')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setFilterStatus('all');
                  setFilterSupplier('all');
                  setFilterMonth('all');
                  setFilterYear('all');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="gap-2"
              >
                <Filter className="h-4 w-4" />
                {t('invoicesSection.resetFilters')}
              </Button>
            </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {filteredInvoices.length > 0 && <PaginationControls />}

      <div className="space-y-3">
        {filteredInvoices.length === 0 ? (
          <Card>
            <CardContent className="p-6 sm:p-12 text-center">
              <FileText className="h-12 w-12 text-slate-300 mx-auto mb-4" />
              <p className="text-slate-600">{t('invoicesSection.noInvoicesFound')}</p>
              <p className="text-sm text-slate-500 mt-2">
                {invoices.length === 0 ? t('scanInvoiceHowItWorks') : t('invoicesSection.noInvoicesFoundDesc')}
              </p>
              {invoices.length === 0 && (
                <div className="mt-5 w-full space-y-2">
                  <ScanInvoiceButton
                    label={t('scanYourFirstInvoice')}
                    onClick={() => onScanInvoice?.()}
                    fullWidth
                  />
                  {onTrySampleInvoice && (
                    <SampleInvoiceCta onClick={onTrySampleInvoice} />
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          paginatedInvoices.map((invoice) => {
            const vatBreakdown = getVATBreakdown(invoice);
            const isExpanded = expandedInvoices.has(invoice.id);
            // ✅ Normalize invoice items to handle both OCR and invoice field naming conventions
            const invoiceProducts: InvoiceProduct[] = (invoice.items || []).map(normalizeInvoiceItem);

            return (
              <Card key={invoice.id} className="hover:shadow-lg transition-all">
                <CardContent className="p-6">
                  <div className="flex flex-col gap-4">
                    {/* Invoice Header */}
                    <div className="flex flex-col md:flex-row justify-between gap-4">
                      <div className="flex-1">
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => toggleInvoiceExpansion(invoice.id)}
                              className="h-11 w-11 p-0"
                            >
                              {isExpanded ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </Button>
                            <div>
                              <h3 className="font-bold text-lg text-slate-800">
                                {invoice.invoice_number}
                              </h3>
                              <p className="text-sm text-slate-600">{getCanonicalSupplierName(invoice, supplierIndex)}</p>
                            </div>
                          </div>
                          <Badge
                            className={invoice.is_paid 
                              ? 'bg-green-600 hover:bg-green-700' 
                              : 'bg-orange-600 hover:bg-orange-700'
                            }
                          >
                            {invoice.is_paid ? (
                              <>
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                {t('paid')}
                              </>
                            ) : (
                              <>
                                <Circle className="h-3 w-3 mr-1" />
                                {t('unpaid')}
                              </>
                            )}
                          </Badge>
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                          <div>
                            <p className="text-slate-600">{t('date')}</p>
                            <p className="font-semibold flex items-center gap-1">
                              <Calendar className="h-4 w-4" />
                              {formatDate(invoice.date)}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-600">{t('amount')}</p>
                            <p className="font-semibold text-indigo-600">
                              {formatPrice(invoice.total_amount, currency)}
                            </p>
                          </div>
                          {invoice.payment_date && (
                            <div>
                              <p className="text-slate-600">{t('invoicesSection.paymentDate')}</p>
                              <p className="font-semibold text-green-600">
                                {formatDate(invoice.payment_date)}
                              </p>
                            </div>
                          )}
                        </div>

                        {/* VAT Breakdown Summary */}
                        {vatBreakdown.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <span className="text-xs text-slate-500">{t('invoicesSection.vat')}:</span>
                            {vatBreakdown.map((vat, idx) => (
                              <Badge 
                                key={idx} 
                                variant="outline" 
                                className={`text-xs ${getVATBadgeColor(vat.rate)}`}
                              >
                                {vat.rate}% - {formatPrice(vat.amount, currency)}
                              </Badge>
                            ))}
                          </div>
                        )}

                        {invoice.notes && (
                          <p className="text-sm text-slate-600 mt-3 italic">
                            📝 {invoice.notes}
                          </p>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex md:flex-col gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTogglePaymentStatus(invoice);
                          }}
                          className={`min-h-[44px] ${invoice.is_paid 
                            ? 'hover:bg-orange-100 hover:text-orange-600' 
                            : 'hover:bg-green-100 hover:text-green-600'
                          }`}
                        >
                          {invoice.is_paid ? (
                            <>
                              <Circle className="h-4 w-4 mr-2" />
                              {t('invoicesSection.markAsUnpaid')}
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-4 w-4 mr-2" />
                              {t('invoicesSection.markAsPaid')}
                            </>
                          )}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteInvoice(invoice.id);
                          }}
                          className="min-h-[44px] min-w-[44px] hover:bg-red-100 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    {/* Expanded Products List */}
                    {isExpanded && invoiceProducts.length > 0 && (
                      <div className="mt-4 border-t pt-4">
                        <h4 className="font-semibold text-sm text-slate-700 mb-3">
                          {t('invoicesSection.products') || 'Prodotti'} ({invoiceProducts.length})
                        </h4>
                        <div className="space-y-2">
                          {invoiceProducts.map((product, idx) => {
                            const linkedProduct = getLinkedProduct(invoice.id, product.name);
                            const isLinked = !!linkedProduct;
                            const priceDiff = linkedProduct 
                              ? calculatePriceDifference(product.unit_price, linkedProduct.price)
                              : null;

                            return (
                              <div 
                                key={idx} 
                                className="flex items-center justify-between p-3 bg-slate-50 rounded-lg hover:bg-slate-100 transition-colors"
                              >
                                <div className="flex-1">
                                  <div className="flex items-center gap-2">
                                    <p className="font-medium text-sm">{product.name}</p>
                                    {isLinked && (
                                      <Badge variant="outline" className="text-xs bg-green-50 text-green-700 border-green-300">
                                        <CheckCircle2 className="h-3 w-3 mr-1" />
                                        {t('invoicesSection.linked') || 'Collegato'}
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap gap-3 text-xs text-slate-600 mt-1">
                                    <span>{t('invoicesSection.quantity') || 'Quantità'}: {product.quantity}</span>
                                    <span>{t('invoicesSection.unitPrice') || 'Prezzo unitario'}: {formatPrice(product.unit_price, currency)}</span>
                                    <span className="font-semibold">{t('invoicesSection.total') || 'Totale'}: {formatPrice(product.total, currency)}</span>
                                    {product.vat_rate !== undefined && (
                                      <span>IVA: {product.vat_rate}%</span>
                                    )}
                                  </div>
                                  
                                  {/* Price Comparison */}
                                  {linkedProduct && priceDiff && (
                                    <div className="mt-2 p-2 bg-white rounded border border-slate-200">
                                      <div className="flex items-center justify-between text-xs">
                                        <span className="text-slate-600">
                                          {t('invoicesSection.catalogPrice') || 'Prezzo catalogo'}: {formatPrice(linkedProduct.price, currency)}
                                        </span>
                                        <span className={`font-semibold ${priceDiff.diff > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                          {priceDiff.diff > 0 ? '+' : ''}{formatPrice(priceDiff.diff, currency)} 
                                          ({priceDiff.percent > 0 ? '+' : ''}{(Number(priceDiff.percent) || 0).toFixed(1)}%)
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="flex gap-1 ml-4">
                                  {isLinked ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleUnlinkProduct(invoice.id, product.name)}
                                      className="h-8 w-8 p-0 text-green-600 hover:text-green-700 hover:bg-green-50"
                                      title={t('invoicesSection.unlinkProduct') || 'Rimuovi collegamento'}
                                    >
                                      <X className="h-4 w-4" />
                                    </Button>
                                  ) : (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleOpenLinkDialog(invoice.id, product.name)}
                                      className="h-8 w-8 p-0 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                      title={t('invoicesSection.linkProduct') || 'Collega prodotto'}
                                    >
                                      <LinkIcon className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      {filteredInvoices.length > 0 && <PaginationControls />}

      {/* Product Link Dialog */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>{t('invoicesSection.linkProductTitle') || 'Collega prodotto al catalogo'}</DialogTitle>
            <DialogDescription>
              {t('invoicesSection.linkProductDesc') || 'Seleziona un prodotto dal catalogo per confrontare i prezzi'}
              {selectedInvoiceProduct && (
                <span className="block mt-2 font-semibold text-slate-700">
                  {selectedInvoiceProduct.productName}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-hidden flex flex-col gap-4">
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder={t('invoicesSection.searchCatalogProducts') || 'Cerca prodotti nel catalogo...'}
                value={productSearchQuery}
                onChange={(e) => setProductSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>

            {/* Products List */}
            <div className="flex-1 overflow-y-auto border rounded-lg">
              {loadingProducts ? (
                <div className="flex items-center justify-center p-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
                </div>
              ) : filteredCatalogProducts.length === 0 ? (
                <div className="text-center p-8 text-slate-500">
                  {t('invoicesSection.noProductsFound') || 'Nessun prodotto trovato'}
                </div>
              ) : (
                <div className="divide-y">
                  {filteredCatalogProducts.map(product => (
                    <div
                      key={product.id}
                      className="p-4 hover:bg-slate-50 cursor-pointer transition-colors"
                      onClick={() => handleLinkProduct(product.id)}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex-1">
                          <p className="font-medium text-sm">{product.name}</p>
                          <div className="flex gap-3 text-xs text-slate-600 mt-1">
                            <span>{formatPrice(product.price, currency)}</span>
                            {product.unit && <span>{product.unit}</span>}
                            {product.category && <span className="text-slate-500">• {product.category}</span>}
                          </div>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleLinkProduct(product.id);
                          }}
                        >
                          {t('invoicesSection.select') || 'Seleziona'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ModernDeleteDialog
        isOpen={Boolean(invoicePendingDelete)}
        onClose={() => setInvoicePendingDelete(null)}
        onConfirm={confirmDeleteInvoice}
        title={t('deleteInvoice')}
        description={t('invoicesSection.confirmDeleteInvoice')}
        confirmText={t('deleteInvoice')}
        cancelText={t('cancel')}
      />
    </div>
  );
}