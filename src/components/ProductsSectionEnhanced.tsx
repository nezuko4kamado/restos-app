import { useState, useEffect, useMemo, useCallback, memo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, Trash2, Edit, Search, X, Check, Info, Download, FileSpreadsheet, FileText, Percent, Link, Hash, Filter } from 'lucide-react';
import { toast } from 'sonner';
import type { Product, Supplier, Settings } from '@/types';
import { type InvoiceDataExtracted } from '@/lib/ocrService';
import { getVATRate, calculatePriceWithVAT } from '@/lib/vatUtils';
import { getVATRateForProduct } from '@/lib/vatRates';
import { useLanguage } from '@/lib/i18n';
import { addProduct, updateProduct, deleteProduct, saveProductComparison, checkProductLimitDetailed } from '@/lib/storage';
import { exportProductsToExcel, exportProductsToPDF } from '@/lib/exportUtils';
import PriceChangeIndicator from '@/components/PriceChangeIndicator';
import { formatPrice } from '@/lib/currency';
import { SampleInvoiceCta } from '@/components/SampleInvoiceCta';
import { useAuth } from '@/contexts/AuthContext';
import { buildManualProductEditUpdates, getPriceChangeThreshold, getProductPriceChange, getProductPriceHistory, pricesEqual } from '@/lib/productPriceChange';
import { productMatchesSearch } from '@/lib/invoiceProductMatching';
import { generateUUID } from '@/lib/uuid';
import { DEMO_USER_ID, readDemoComparisons, writeDemoComparisons } from '@/lib/demoData';

interface ProductsSectionEnhancedProps {
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
  suppliers: Supplier[];
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
  settings: Settings;
  onSaveInvoiceRequest: (file: File, supplierId: string, supplierName: string, invoiceData?: InvoiceDataExtracted) => void;
  onNavigateToComparison?: (productId: string) => void;
  onScanInvoice?: () => void;
  onTrySampleInvoice?: () => void;
}

interface TranslationFunction {
  (key: string): string | undefined;
  withVAT?: string;
  [key: string]: string | undefined | ((key: string) => string | undefined);
}

const ProductCard = memo(function ProductCard({ 
  product, 
  suppliers, 
  countryVATRate, 
  currency, 
  t,
  thresholdPercent,
  onEdit,
  onDelete,
  onOpenCompareDialog
}: {
  product: Product;
  suppliers: Supplier[];
  countryVATRate: number;
  currency: string;
  t: TranslationFunction;
  thresholdPercent: number;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  onOpenCompareDialog: (product: Product) => void;
}) {
  const vatRate = product.vatRate || product.vat_rate || 0;
  const discountedPrice = (product.discounted_price !== undefined && product.discounted_price !== null && product.discounted_price > 0)
    ? product.discounted_price
    : product.price;
  const unitPrice = (product.unit_price !== undefined && product.unit_price !== null && product.unit_price > 0)
    ? product.unit_price
    : product.price;
  const rawDiscountPercent = product.discount_percent || 0;
  const computedDiscountPercent =
    rawDiscountPercent > 0
      ? rawDiscountPercent
      : unitPrice > 0 && discountedPrice > 0 && discountedPrice < unitPrice
      ? Math.round(((unitPrice - discountedPrice) / unitPrice) * 100)
      : 0;
  const discountPercent = computedDiscountPercent;
  const discountAmount = product.discount_amount || (unitPrice > discountedPrice ? unitPrice - discountedPrice : 0);
  const hasDiscount = discountPercent > 0;
  const priceWithVAT = calculatePriceWithVAT(discountedPrice, vatRate);

  return (
    <div className="group flex flex-col items-start justify-between p-3 sm:p-4 border-2 border-slate-200 dark:border-slate-700 rounded-xl hover:border-blue-300 dark:hover:border-blue-600 bg-white dark:bg-slate-800 hover:shadow-lg transition-all gap-2 sm:gap-3 w-full overflow-hidden box-border">
      <div className="min-w-0 w-full overflow-hidden">
        <div className="flex items-start gap-1.5 sm:gap-2 flex-wrap">
          <span className="font-semibold text-slate-800 dark:text-slate-200 text-sm break-words min-w-0">{product.name}</span>
          {hasDiscount && (
            <Badge className="bg-gradient-to-r from-green-500 to-emerald-500 text-white border-0 text-[10px] sm:text-xs flex items-center gap-0.5 sm:gap-1 shrink-0 px-1.5 py-0.5">
              <Percent className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
              -{discountPercent}%
            </Badge>
          )}
        </div>
        
        {product.code_description && product.code_description.trim() !== '' && (
          <div className="flex items-center gap-1 text-[10px] sm:text-xs text-blue-600 dark:text-blue-400 mt-1 font-medium overflow-hidden">
            <Hash className="h-3 w-3 shrink-0" />
            <span className="font-mono bg-blue-50 dark:bg-blue-900/30 px-1.5 sm:px-2 py-0.5 rounded truncate">{product.code_description}</span>
          </div>
        )}
        
        <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              {hasDiscount ? (
                <>
                  <span className="line-through text-slate-400 text-xs sm:text-sm">{formatPrice(unitPrice, currency)}</span>
                  <span className="font-bold text-green-600 text-base sm:text-lg">{formatPrice(discountedPrice, currency)}</span>
                  {discountAmount > 0 && (
                    <span className="text-[10px] sm:text-xs text-green-600">(-{formatPrice(discountAmount, currency)})</span>
                  )}
                </>
              ) : (
                <span className="font-bold text-blue-600 text-base sm:text-lg">{formatPrice(discountedPrice, currency)}</span>
              )}
              {product.unit && (
                <span className="text-xs sm:text-sm text-slate-500">/ {product.unit}</span>
              )}
              <PriceChangeIndicator product={product} thresholdPercent={thresholdPercent} currency={currency} />
            </div>
            <div className="flex items-center gap-1 text-[10px] sm:text-xs text-slate-500">
              <Info className="h-3 w-3 shrink-0" />
              <span className="truncate">{t('withVAT') || 'With VAT'} ({vatRate}%): {formatPrice(priceWithVAT, currency)}</span>
            </div>
          </div>
          {product.supplier_id && (
            <span className="text-slate-500 dark:text-slate-400 text-[10px] sm:text-xs mt-1 block truncate">
              • {suppliers.find((s) => s.id === product.supplier_id)?.name}
            </span>
          )}
        </div>
      </div>
      <div className="flex gap-2 sm:gap-2.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity w-full justify-end shrink-0">
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={() => onOpenCompareDialog(product)}
          className="hover:bg-blue-100 dark:hover:bg-blue-900 hover:text-blue-600 dark:hover:text-blue-400 transition-all h-11 w-11 min-h-[44px] min-w-[44px] p-0"
          title={t('compareProduct') || 'Compare with another product'}
          aria-label={t('compareProduct') || 'Compare with another product'}
        >
          <Link className="h-4 w-4" />
        </Button>
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={() => onEdit(product)}
          className="hover:bg-blue-100 dark:hover:bg-blue-900 hover:text-blue-600 dark:hover:text-blue-400 transition-all h-11 w-11 min-h-[44px] min-w-[44px] p-0"
          aria-label={t('editProduct') || 'Edit'}
        >
          <Edit className="h-4 w-4" />
        </Button>
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={() => onDelete(product)}
          className="hover:bg-red-100 dark:hover:bg-red-900 hover:text-red-600 dark:hover:text-red-400 transition-all h-11 w-11 min-h-[44px] min-w-[44px] p-0"
          aria-label={t('deleteProduct') || 'Delete'}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
});

export default function ProductsSectionEnhanced({ 
  products, 
  setProducts, 
  suppliers, 
  setSuppliers, 
  settings,
  onSaveInvoiceRequest,
  onNavigateToComparison,
  onScanInvoice,
  onTrySampleInvoice
}: ProductsSectionEnhancedProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>('all');
  const [priceChangeFilter, setPriceChangeFilter] = useState<'all' | 'changed'>('all');
  const [editingProduct, setEditingProduct] = useState<Partial<Product>>({});
  const [newProduct, setNewProduct] = useState<Partial<Product>>({
    name: '',
    price: 0,
    unit: 'pz',
    notes: '',
  });
  const [productPendingDelete, setProductPendingDelete] = useState<Product | null>(null);

  const [compareDialogOpen, setCompareDialogOpen] = useState(false);
  const [selectedProductA, setSelectedProductA] = useState<Product | null>(null);
  const [compareSearchQuery, setCompareSearchQuery] = useState('');

  const { t } = useLanguage();
  const { isDemoMode } = useAuth();
  const countryVATRate = getVATRate(settings.country);
  const currency = settings.defaultCurrency || 'EUR';
  const thresholdPercent = getPriceChangeThreshold(settings);

  useEffect(() => {
    sessionStorage.removeItem('isProcessingUpload');
    sessionStorage.removeItem('isProcessingUploadTimestamp');
  }, []);

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const supplierName = suppliers.find((s) => s.id === product.supplier_id)?.name || '';
      const matchesSupplier = selectedSupplierFilter === 'all' || product.supplier_id === selectedSupplierFilter;
      const matchesSearch = productMatchesSearch(product, supplierName, searchQuery);
      const matchesPriceChange = priceChangeFilter === 'all' || Boolean(getProductPriceChange(product, thresholdPercent));
      return matchesSupplier && matchesSearch && matchesPriceChange;
    });
  }, [products, suppliers, searchQuery, selectedSupplierFilter, priceChangeFilter, thresholdPercent]);

  const filteredCompareProducts = useMemo(() => {
    if (!selectedProductA) return [];
    return products.filter((product) => {
      if (product.id === selectedProductA.id) return false;
      const supplierName = suppliers.find((s) => s.id === product.supplier_id)?.name || '';
      return productMatchesSearch(product, supplierName, compareSearchQuery) ||
        productMatchesSearch({ name: product.category }, undefined, compareSearchQuery);
    });
  }, [products, suppliers, compareSearchQuery, selectedProductA]);

  const exportLabels = useMemo(() => ({
    productName: t('exportProductName') || t('productName') || 'Product Name',
    code: t('exportCode') || 'Code',
    supplier: t('exportSupplier') || t('supplier') || 'Supplier',
    category: t('exportCategory') || 'Category',
    unit: t('exportUnit') || t('unit') || 'Unit',
    price: t('exportPrice') || t('price') || 'Price',
    vat: t('exportVat') || 'VAT (%)',
    discount: t('exportDiscount') || 'Discount (%)',
    finalPrice: t('exportFinalPrice') || 'Final Price',
    priceChange: t('exportPriceChange') || 'Price change',
    createdAt: t('exportCreatedAt') || 'Created at',
    priceHistory: t('exportPriceHistory') || t('priceHistory') || 'Price history',
    productList: t('exportProductList') || 'Product list',
    date: t('exportDate') || 'Date',
    totalProducts: t('exportTotalProducts') || 'Total products',
    totalValue: t('exportTotalValue') || 'Total value',
    page: t('exportPage') || 'Page',
    pageOf: t('exportPageOf') || 'of',
    noSupplier: t('noSuppliers') || 'N/A',
  }), [t]);

  const handleExportExcel = useCallback(() => {
    try {
      exportProductsToExcel(filteredProducts, suppliers, { currency, labels: exportLabels });
      toast.success(t('exportSuccess') || 'Products exported to Excel successfully!');
    } catch (error) {
      console.error('Export error:', error);
      toast.error(t('exportError') || 'Error exporting to Excel');
    }
  }, [filteredProducts, suppliers, t, currency, exportLabels]);

  const handleExportPDF = useCallback(() => {
    try {
      exportProductsToPDF(filteredProducts, suppliers, { currency, labels: exportLabels });
      toast.success(t('exportSuccess') || 'Products exported to PDF successfully!');
    } catch (error) {
      console.error('Export error:', error);
      toast.error(t('exportError') || 'Error exporting to PDF');
    }
  }, [filteredProducts, suppliers, t, currency, exportLabels]);

  const handleAddProduct = useCallback(async () => {
    if (!newProduct.name || !newProduct.price) {
      toast.error(`${t('productName') || 'Product Name'} ${t('price') || 'Price'} ${t('areRequired') || 'are required'}`);
      return;
    }

    try {
      const productVATRate = getVATRateForProduct(settings.country, newProduct.category);
      const productData = {
        name: newProduct.name,
        price: newProduct.price,
        unit_price: newProduct.price,
        discounted_price: newProduct.price,
        discount_amount: 0,
        discount_percent: 0,
        category: newProduct.category || '',
        unit: newProduct.unit || 'pz',
        supplier_id: newProduct.supplier_id,
        vatRate: productVATRate,
        vat_rate: productVATRate,
        notes: newProduct.notes,
        code_description: newProduct.code_description || '',
        priceHistory: [{
          price: newProduct.price,
          date: new Date().toISOString(),
          reason: t('productCreated') || 'Product created'
        }],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      if (isDemoMode) {
        const localProduct = { ...productData, id: generateUUID() } as Product;
        setProducts([...products, localProduct]);
        setNewProduct({ name: '', price: 0, unit: 'pz', notes: '' });
        setIsAdding(false);
        toast.success(t('productAdded') || 'Product added successfully', { duration: 3000 });
        return;
      }

      const limitCheck = await checkProductLimitDetailed();
      if (!limitCheck.allowed) {
        toast.error(
          `⚠️ ${t('limitReached') || 'Limit reached'}! ` +
          `${t('currentProducts') || 'Current products'}: ${limitCheck.currentCount}/${limitCheck.limit}. ` +
          `${t('upgradePlanForMore') || 'Upgrade your plan to add more products.'}`,
          { duration: 8000 }
        );
        return;
      }

      const savedProduct = await addProduct(productData);
      
      if (!savedProduct) {
        toast.error(t('productLimitReached') || 'Product limit reached. Upgrade your plan to add more products.', { duration: 5000 });
        return;
      }
      
      setProducts([...products, savedProduct]);
      setNewProduct({ name: '', price: 0, unit: 'pz', notes: '' });
      setIsAdding(false);
      
      toast.success(t('productAdded') || 'Product added successfully', { duration: 3000 });
    } catch (error) {
      console.error('Error adding product:', error);
      toast.error(t('errorSavingProduct') || 'Error saving product');
    }
  }, [newProduct, products, settings.country, t, setProducts, isDemoMode]);

  const handleStartEdit = useCallback((product: Product) => {
    setEditingId(product.id);
    setEditingProduct({ ...product });
  }, []);

  const handleSaveEdit = useCallback(async () => {
    if (!editingProduct.name || editingProduct.price === undefined || editingProduct.price === null || editingProduct.price === ('' as unknown)) {
      toast.error(`${t('productName') || 'Product Name'} ${t('price') || 'Price'} ${t('areRequired') || 'are required'}`);
      return;
    }

    try {
      const currentProduct = products.find(p => p.id === editingId);
      if (!currentProduct) return;

      const parsedPrice = parseFloat(String(editingProduct.price)) || 0;
      const updates = buildManualProductEditUpdates(currentProduct, { ...editingProduct, price: parsedPrice });

      if (!pricesEqual(currentProduct.price, parsedPrice)) {
        const existingHistory = getProductPriceHistory(currentProduct);
        let newHistory: Array<{ price: number; date: string; reason?: string }>;
        if (existingHistory.length === 0) {
          newHistory = [
            {
              price: currentProduct.price,
              date: currentProduct.created_at || new Date().toISOString(),
              reason: t('originalPrice') || 'Original price'
            },
            {
              price: parsedPrice,
              date: new Date().toISOString(),
              reason: t('manualEdit') || 'Manual edit'
            }
          ];
        } else {
          newHistory = [
            ...existingHistory,
            {
              price: parsedPrice,
              date: new Date().toISOString(),
              reason: t('manualEdit') || 'Manual edit'
            }
          ];
        }
        (updates as Product & { priceHistory?: typeof newHistory }).priceHistory = newHistory;

        const changePercent = currentProduct.price > 0 ? ((parsedPrice - currentProduct.price) / currentProduct.price) * 100 : 0;
        const direction = changePercent > 0 ? (t('priceIncreased') || 'Price increased') : (t('priceDecreased') || 'Price decreased');
        toast.info(
          `${t('price') || 'Price'} ${direction} ${Math.abs(changePercent).toFixed(1)}%`,
          { duration: 4000 }
        );
      }

      if (isDemoMode) {
        setProducts(products.map((p) => (p.id === editingId ? { ...p, ...updates } : p)));
        setEditingId(null);
        setEditingProduct({});
        toast.success(t('productUpdated') || 'Product updated successfully');
        return;
      }

      const savedProduct = await updateProduct(editingId!, updates);

      const updatedProducts = products.map((p) => {
        if (p.id === editingId) {
          const merged = savedProduct
            ? { ...p, ...savedProduct, ...updates }
            : { ...p, ...updates };

          const safePrice = updates.price ?? p.price;
          if (!merged.discounted_price || merged.discounted_price <= 0) {
            merged.discounted_price = safePrice;
          }
          if (!merged.unit_price || merged.unit_price <= 0) {
            merged.unit_price = safePrice;
          }
          return { ...merged };
        }
        return p;
      });
      setProducts(updatedProducts);
      
      setEditingId(null);
      setEditingProduct({});
      toast.success(t('productUpdated') || 'Product updated successfully');
    } catch (error) {
      console.error('Error updating product:', error);
      toast.error(t('errorUpdatingProduct') || 'Error updating product');
    }
  }, [editingProduct, editingId, products, t, setProducts, isDemoMode]);

  const handleCancelEdit = useCallback(() => {
    setEditingId(null);
    setEditingProduct({});
  }, []);

  const handleDeleteProduct = useCallback(async (id: string) => {
    try {
      if (isDemoMode) {
        setProducts(products.filter((p) => p.id !== id));
        toast.success(t('productDeleted') || 'Product deleted successfully');
        return;
      }

      const success = await deleteProduct(id);
      
      if (!success) {
        toast.error(t('errorDeletingProduct') || 'Error deleting product from database');
        return;
      }
      
      setProducts(products.filter((p) => p.id !== id));
      toast.success(t('productDeleted') || 'Product deleted successfully');
    } catch (error) {
      console.error('Error deleting product:', error);
      toast.error(t('errorDeletingProduct') || 'Error deleting product');
    }
  }, [products, t, setProducts, isDemoMode]);

  const handleOpenCompareDialog = useCallback((product: Product) => {
    setSelectedProductA(product);
    setCompareSearchQuery('');
    setCompareDialogOpen(true);
  }, []);

  const handleSelectProductB = useCallback(async (productB: Product) => {
    if (!selectedProductA) {
      toast.error(t('comparisonProductAMissing') || 'Product A is not selected');
      return;
    }

    try {
      if (!isDemoMode) {
        const savedComparison = await saveProductComparison(
          selectedProductA.id,
          selectedProductA.name,
          productB.id,
          productB.name
        );
        
        if (!savedComparison) {
          toast.error(t('comparisonSaveError') || 'Error saving the comparison');
          return;
        }
      } else {
        const next = [
          {
            id: generateUUID(),
            user_id: DEMO_USER_ID,
            product_id_1: selectedProductA.id,
            product_id_2: productB.id,
            created_at: new Date().toISOString(),
          },
          ...readDemoComparisons(),
        ];
        writeDemoComparisons(next);
        window.dispatchEvent(new Event('productComparisonsChanged'));
      }

      setCompareDialogOpen(false);
      setSelectedProductA(null);

      toast.success(`${t('comparisonCreated') || 'Comparison created'}! ${selectedProductA.name} ↔ ${productB.name}`, { duration: 4000 });

      if (onNavigateToComparison) {
        setTimeout(() => {
          onNavigateToComparison(selectedProductA.id);
        }, 500);
      }
    } catch (error) {
      console.error('Error saving comparison:', error);
      toast.error(t('comparisonSaveError') || 'Error saving the comparison');
    }
  }, [selectedProductA, t, onNavigateToComparison, isDemoMode]);

  const safeToLower = (str: string | undefined) => str ? str.toLowerCase() : '';

  return (
    <Card className="backdrop-blur-xl bg-white/80 dark:bg-slate-900/80 border-white/20 dark:border-slate-700/20 shadow-xl w-full max-w-full overflow-x-hidden">
      <CardHeader className="px-3 sm:px-6 overflow-visible">
        <div className="flex flex-col gap-3 sm:gap-4">
          <div className="w-full">
            <CardTitle className="text-lg sm:text-2xl bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-indigo-400 bg-clip-text text-transparent">
              {t('products') || 'Products'}
            </CardTitle>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              {filteredProducts.length} {safeToLower(t('products')) || 'products'} • {currency}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 w-full">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="outline" 
                  size="sm"
                  className="w-full border-2 hover:border-green-500 hover:text-green-600 transition-all min-h-[40px] sm:min-h-[44px] text-[11px] sm:text-sm dark:border-slate-700 dark:hover:border-green-500 px-2 sm:px-3"
                >
                  <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4 mr-1 sm:mr-2 shrink-0" />
                  <span className="truncate">{t('export') || 'Export'}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 dark:bg-slate-800">
                <DropdownMenuItem onClick={handleExportExcel} className="cursor-pointer">
                  <FileSpreadsheet className="h-4 w-4 mr-2 text-green-600" />
                  {t('exportExcel') || 'Export Excel'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportPDF} className="cursor-pointer">
                  <FileText className="h-4 w-4 mr-2 text-red-600" />
                  {t('exportPDF') || 'Export PDF'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button 
              data-tour="add-product"
              onClick={() => setIsAdding(true)} 
              size="sm"
              className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-lg transition-all min-h-[40px] sm:min-h-[44px] text-[11px] sm:text-sm px-2 sm:px-3"
            >
              <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4 mr-1 sm:mr-2 shrink-0" />
              <span className="truncate">{t('addProduct') || 'Add'}</span>
            </Button>
          </div>

          <button
            type="button"
            data-tour="upload-invoice"
            onClick={() => onScanInvoice?.()}
            className="relative w-full inline-flex items-center justify-center gap-1.5 border-2 rounded-md min-h-[40px] sm:min-h-[44px] text-[11px] sm:text-sm px-2 sm:px-3 transition-all font-medium cursor-pointer border-slate-300 text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:text-slate-300 dark:hover:border-blue-500"
          >
            <span className="text-base leading-none mr-1">🖼️</span>
            <span className="truncate">{t('selectPhoto') || 'Select photo'}</span>
          </button>
        </div>
        
        <div className="mt-3 sm:mt-4 space-y-2 sm:space-y-3">
          <div className="relative group">
            <Search className="absolute left-3 sm:left-4 top-1/2 transform -translate-y-1/2 h-4 w-4 sm:h-5 sm:w-5 text-slate-400 group-focus-within:text-blue-600 transition-colors" />
            <Input
              type="text"
              placeholder={t('searchProductPlaceholder') || `${t('search') || 'Search'} ${safeToLower(t('productName')) || 'product name'}...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 sm:pl-12 pr-9 sm:pr-10 h-10 sm:h-12 border-2 focus:border-blue-500 rounded-xl transition-all dark:bg-slate-800 dark:border-slate-700 text-sm"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 sm:right-4 top-1/2 transform -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
            )}
          </div>

          <div className="relative group">
            <Filter className="absolute left-3 sm:left-4 top-1/2 transform -translate-y-1/2 h-4 w-4 sm:h-5 sm:w-5 text-slate-400 group-focus-within:text-purple-600 transition-colors z-10" />
            <Select value={selectedSupplierFilter} onValueChange={setSelectedSupplierFilter}>
              <SelectTrigger className="pl-9 sm:pl-12 h-10 sm:h-12 border-2 focus:border-purple-500 rounded-xl transition-all dark:bg-slate-800 dark:border-slate-700 text-sm">
                <SelectValue placeholder={t('filterBySupplier') || 'Filter by supplier'} />
              </SelectTrigger>
              <SelectContent className="dark:bg-slate-800">
                <SelectItem value="all">{t('allSuppliers') || 'All suppliers'}</SelectItem>
                {suppliers.map((supplier) => (
                  <SelectItem key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={priceChangeFilter === 'all' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPriceChangeFilter('all')}
              className="min-h-[44px] text-xs sm:text-sm"
            >
              {t('allProductsFilter') || 'All products'}
            </Button>
            <Button
              type="button"
              variant={priceChangeFilter === 'changed' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPriceChangeFilter('changed')}
              className="min-h-[44px] text-xs sm:text-sm"
            >
              {t('priceChangedFilter') || 'Price changed'}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-3 sm:px-6">
        {isAdding && (
          <div className="mb-4 sm:mb-6 p-3 sm:p-6 border-2 border-blue-200 dark:border-blue-800 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-950 dark:to-indigo-950 rounded-xl sm:rounded-2xl space-y-3 sm:space-y-4 shadow-lg">
            <div>
              <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('productName') || 'Product Name'}</Label>
              <Input
                value={newProduct.name}
                onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                placeholder={t('productNamePlaceholder') || 'Product name'}
                className="mt-1.5 sm:mt-2 border-2 focus:border-blue-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('price') || 'Price'} ({currency})</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={newProduct.price}
                  onChange={(e) => setNewProduct({ ...newProduct, price: parseFloat(e.target.value) })}
                  className="mt-1.5 sm:mt-2 border-2 focus:border-blue-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700"
                />
                {newProduct.price && newProduct.price > 0 && (
                  <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {t('withVAT') || 'With VAT'} ({countryVATRate}%): {formatPrice(calculatePriceWithVAT(newProduct.price, countryVATRate), currency)}
                  </p>
                )}
              </div>
              <div>
                <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('unit') || 'Unit'}</Label>
                <Select value={newProduct.unit} onValueChange={(value) => setNewProduct({ ...newProduct, unit: value })}>
                  <SelectTrigger className="mt-1.5 sm:mt-2 border-2 focus:border-blue-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="dark:bg-slate-800">
                    <SelectItem value="kg">kg</SelectItem>
                    <SelectItem value="g">g</SelectItem>
                    <SelectItem value="l">l</SelectItem>
                    <SelectItem value="ml">ml</SelectItem>
                    <SelectItem value="pz">pz</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('supplier') || 'Supplier'}</Label>
              <Select
                value={newProduct.supplier_id}
                onValueChange={(value) => setNewProduct({ ...newProduct, supplier_id: value })}
              >
                <SelectTrigger className="mt-1.5 sm:mt-2 border-2 focus:border-blue-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700">
                  <SelectValue placeholder={t('selectSupplier') || 'Select Supplier'} />
                </SelectTrigger>
                <SelectContent className="dark:bg-slate-800">
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('notes') || 'Notes'}</Label>
              <Textarea
                value={newProduct.notes}
                onChange={(e) => setNewProduct({ ...newProduct, notes: e.target.value })}
                placeholder={(t('notes') || 'Notes') + '...'}
                className="mt-1.5 sm:mt-2 border-2 focus:border-blue-500 rounded-xl text-sm dark:bg-slate-800 dark:border-slate-700"
              />
            </div>
            <div className="flex gap-2 sm:gap-3 pt-1 sm:pt-2">
              <Button 
                onClick={handleAddProduct}
                className="flex-1 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-lg transition-all min-h-[40px] sm:min-h-[44px] text-sm"
              >
                <Check className="h-4 w-4 mr-1.5 sm:mr-2" />
                {t('save') || 'Save'}
              </Button>
              <Button 
                variant="outline" 
                onClick={() => setIsAdding(false)}
                className="flex-1 border-2 hover:border-red-500 hover:text-red-500 transition-all min-h-[40px] sm:min-h-[44px] text-sm dark:border-slate-700"
              >
                <X className="h-4 w-4 mr-1.5 sm:mr-2" />
                {t('cancel') || 'Cancel'}
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-2 sm:space-y-3">
          {filteredProducts.map((product) => (
            <div key={product.id}>
              {editingId === product.id ? (
                <div className="p-3 sm:p-6 border-2 border-orange-200 dark:border-orange-800 bg-gradient-to-br from-orange-50 to-yellow-50 dark:from-orange-950 dark:to-yellow-950 rounded-xl sm:rounded-2xl space-y-3 sm:space-y-4 shadow-lg">
                  <div>
                    <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('productName') || 'Product Name'}</Label>
                    <Input
                      value={editingProduct.name}
                      onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                      className="mt-1.5 sm:mt-2 border-2 focus:border-orange-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('price') || 'Price'} ({currency})</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={editingProduct.price}
                        onChange={(e) => setEditingProduct({ ...editingProduct, price: parseFloat(e.target.value) })}
                        className="mt-1.5 sm:mt-2 border-2 focus:border-orange-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700"
                      />
                      {editingProduct.price && editingProduct.price > 0 && (
                        <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {t('withVAT') || 'With VAT'} ({countryVATRate}%): {formatPrice(calculatePriceWithVAT(editingProduct.price, countryVATRate), currency)}
                        </p>
                      )}
                    </div>
                    <div>
                      <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('unit') || 'Unit'}</Label>
                      <Select 
                        value={editingProduct.unit} 
                        onValueChange={(value) => setEditingProduct({ ...editingProduct, unit: value })}
                      >
                        <SelectTrigger className="mt-1.5 sm:mt-2 border-2 focus:border-orange-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="dark:bg-slate-800">
                          <SelectItem value="kg">kg</SelectItem>
                          <SelectItem value="g">g</SelectItem>
                          <SelectItem value="l">l</SelectItem>
                          <SelectItem value="ml">ml</SelectItem>
                          <SelectItem value="pz">pz</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('supplier') || 'Supplier'}</Label>
                    <Select
                      value={editingProduct.supplier_id}
                      onValueChange={(value) => setEditingProduct({ ...editingProduct, supplier_id: value })}
                    >
                      <SelectTrigger className="mt-1.5 sm:mt-2 border-2 focus:border-orange-500 rounded-xl h-10 sm:h-11 text-sm dark:bg-slate-800 dark:border-slate-700">
                        <SelectValue placeholder={t('selectSupplier') || 'Select Supplier'} />
                      </SelectTrigger>
                      <SelectContent className="dark:bg-slate-800">
                        {suppliers.map((supplier) => (
                          <SelectItem key={supplier.id} value={supplier.id}>
                            {supplier.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-slate-700 dark:text-slate-300 font-medium text-sm">{t('notes') || 'Notes'}</Label>
                    <Textarea
                      value={editingProduct.notes}
                      onChange={(e) => setEditingProduct({ ...editingProduct, notes: e.target.value })}
                      className="mt-1.5 sm:mt-2 border-2 focus:border-orange-500 rounded-xl text-sm dark:bg-slate-800 dark:border-slate-700"
                    />
                  </div>

                  <div className="flex gap-2 sm:gap-3 pt-1 sm:pt-2">
                    <Button 
                      onClick={handleSaveEdit}
                      className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 shadow-lg transition-all min-h-[40px] sm:min-h-[44px] text-sm"
                    >
                      <Check className="h-4 w-4 mr-1.5 sm:mr-2" />
                      {t('save') || 'Save'}
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={handleCancelEdit}
                      className="flex-1 border-2 hover:border-red-500 hover:text-red-500 transition-all min-h-[40px] sm:min-h-[44px] text-sm dark:border-slate-700"
                    >
                      <X className="h-4 w-4 mr-1.5 sm:mr-2" />
                      {t('cancel') || 'Cancel'}
                    </Button>
                  </div>
                </div>
              ) : (
                <ProductCard
                  product={product}
                  suppliers={suppliers}
                  countryVATRate={countryVATRate}
                  currency={currency}
                  t={t}
                  thresholdPercent={thresholdPercent}
                  onEdit={handleStartEdit}
                  onDelete={setProductPendingDelete}
                  onOpenCompareDialog={handleOpenCompareDialog}
                />
              )}
            </div>
          ))}
        </div>

        {filteredProducts.length === 0 && !isAdding && (
          <div className="text-center py-10 sm:py-16">
            <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-blue-900 dark:to-indigo-900 mb-4">
              <Search className="h-6 w-6 sm:h-8 sm:w-8 text-blue-600 dark:text-blue-400" />
            </div>
            <p className="text-slate-600 dark:text-slate-400 text-sm sm:text-lg px-4">
              {searchQuery || selectedSupplierFilter !== 'all' || priceChangeFilter !== 'all' ? (
                <>{t('noProductsMatchFilters') || 'No products found with the selected filters'}</>
              ) : (
                t('addFirstProduct') || 'Add your first product to get started'
              )}
            </p>
            {products.length === 0 && !searchQuery && selectedSupplierFilter === 'all' && onTrySampleInvoice && (
              <div className="mt-5 mx-auto w-full max-w-sm px-4">
                <SampleInvoiceCta onClick={onTrySampleInvoice} />
              </div>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={compareDialogOpen} onOpenChange={setCompareDialogOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg">{t('selectProductToCompare') || 'Select product to compare'}</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm">
              {t('selectProductToCompareDesc') || 'Choose a product from the catalog to compare with'}
              {selectedProductA && (
                <span className="block mt-2 font-semibold text-slate-700 dark:text-slate-300 truncate">
                  {selectedProductA.name}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-hidden flex flex-col gap-3 sm:gap-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder={t('searchProducts') || 'Search products...'}
                value={compareSearchQuery}
                onChange={(e) => setCompareSearchQuery(e.target.value)}
                className="pl-10 text-sm h-10"
              />
            </div>

            <div className="flex-1 overflow-y-auto border rounded-lg">
              {filteredCompareProducts.length === 0 ? (
                <div className="text-center p-6 sm:p-8 text-slate-500 text-sm">
                  {t('noProductsFound') || 'No products found'}
                </div>
              ) : (
                <div className="divide-y">
                  {filteredCompareProducts.map(product => (
                    <div
                      key={product.id}
                      className="p-3 sm:p-4 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 sm:gap-4">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-xs sm:text-sm truncate">{product.name}</p>
                          <div className="flex gap-2 sm:gap-3 text-[10px] sm:text-xs text-slate-600 dark:text-slate-400 mt-1 flex-wrap">
                            <span>{formatPrice(product.price, currency)}</span>
                            {product.unit && <span>{product.unit}</span>}
                            {product.supplier_id && (
                              <span className="text-slate-500 truncate">
                                • {suppliers.find(s => s.id === product.supplier_id)?.name}
                              </span>
                            )}
                          </div>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          className="shrink-0 text-xs min-h-[44px] px-3"
                          onClick={() => handleSelectProductB(product)}
                        >
                          {t('select') || 'Select'}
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

      <AlertDialog open={Boolean(productPendingDelete)} onOpenChange={(open) => { if (!open) setProductPendingDelete(null); }}>
        <AlertDialogContent className="w-[calc(100%-2rem)] max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteProductTitle') || 'Delete product'}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('deleteProductConfirm') || 'Delete this product?'}
              {productPendingDelete && (
                <span className="block mt-2 font-semibold text-slate-700 dark:text-slate-200">
                  {productPendingDelete.name}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-[44px]">{t('cancel') || 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-[44px] bg-red-600 hover:bg-red-700"
              onClick={() => {
                if (productPendingDelete) {
                  void handleDeleteProduct(productPendingDelete.id);
                }
                setProductPendingDelete(null);
              }}
            >
              {t('deleteProduct') || 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
