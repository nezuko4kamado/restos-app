import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogOverlay } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Scan } from 'lucide-react';
import { toast } from 'sonner';
import type { Product, Supplier, Settings } from '@/types';
import { extractDataFromImage, isOcrError, type InvoiceDataExtracted } from '@/lib/ocrService';
import { useLanguage } from '@/lib/i18n';
import { addSupplier, batchAddProducts, batchUpdateProducts, updateSupplier, checkScanLimit, incrementScanCount, getSubscriptionLimits } from '@/lib/storage';
import { findSimilarSupplier } from '@/lib/supplierUtils';
import { SupplierConfirmationDialog } from '@/components/SupplierConfirmationDialog';
import { buildOwnBusinessIdentity } from '@/lib/ownBusinessIdentity';
import {
  resolveOcrSupplier,
  wouldCreateOwnBusinessSupplier,
  type OcrSupplierHints,
} from '@/lib/ocrSupplierResolution';
import { formatPrice } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { OcrErrorDialog } from '@/components/OcrErrorDialog';
import { PostScanResultDialog, type PostScanLineItem } from '@/components/PostScanResultDialog';
import {
  compareInvoicePrices,
  getExtractedUnitPrice,
  getItemQuantity,
  type InvoicePriceComparison,
} from '@/lib/invoicePriceComparison';
import { getRemainingScans } from '@/lib/postScanUpgradeCta';
import { shouldConsumeScan } from '@/lib/scanQuota';

interface ExtractedProduct {
  name: string;
  unit_price: number;
  discounted_price: number;
  discount_amount: number;
  discount_percent: number;
  category?: string;
  vatRate?: number;
  quantity?: number;
  code_description?: string;
  price?: number;
}

// ✅ Helper: Get price history from product, supporting both camelCase and snake_case
function getProductPriceHistory(product: Product | Partial<Product>): Array<{ price: number; date: string; reason?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = product as any;
  return p.priceHistory || p.price_history || [];
}

export interface InvoiceScanFlowHandle {
  openPicker: () => void;
}

interface ScanInvoiceButtonProps {
  label: string;
  onClick: () => void;
  className?: string;
  fullWidth?: boolean;
}

export function ScanInvoiceButton({ label, onClick, className, fullWidth = false }: ScanInvoiceButtonProps) {
  return (
    <Button
      type="button"
      onClick={onClick}
      className={cn(
        'gap-2 min-h-[48px] rounded-xl font-bold text-white shadow-lg border-0',
        'bg-gradient-to-r from-purple-600 via-fuchsia-600 to-pink-600',
        'hover:from-purple-700 hover:via-fuchsia-700 hover:to-pink-700 hover:text-white',
        'active:scale-[0.98] transition-all',
        fullWidth ? 'w-full' : 'w-full sm:w-auto',
        className
      )}
    >
      <Scan className="h-5 w-5" />
      {label}
    </Button>
  );
}

interface InvoiceScanFlowProps {
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
  suppliers: Supplier[];
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
  settings: Settings;
  onSaveInvoiceRequest: (file: File, supplierId: string, supplierName: string, invoiceData?: InvoiceDataExtracted) => void | boolean | Promise<void | boolean>;
  onScanComplete?: () => void | Promise<void>;
  onOpenUpgrade?: () => void;
}


export const InvoiceScanFlow = forwardRef<InvoiceScanFlowHandle, InvoiceScanFlowProps>(function InvoiceScanFlow({
  products,
  setProducts,
  suppliers,
  setSuppliers,
  settings,
  onSaveInvoiceRequest,
  onScanComplete,
  onOpenUpgrade,
}, ref) {
  const { language, t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [processingSupplier, setProcessingSupplier] = useState('');
  const [processingProductCount, setProcessingProductCount] = useState(0);
  const [ocrErrorOpen, setOcrErrorOpen] = useState(false);
  const [postScanOpen, setPostScanOpen] = useState(false);
  const [postScanComparison, setPostScanComparison] = useState<InvoicePriceComparison | null>(null);
  const [postScanItems, setPostScanItems] = useState<PostScanLineItem[]>([]);
  const [postScanSupplierName, setPostScanSupplierName] = useState('');
  const [postScanInvoiceNumber, setPostScanInvoiceNumber] = useState<string | undefined>(undefined);
  const [postScanTotal, setPostScanTotal] = useState<number | undefined>(undefined);
  const [postScanPlan, setPostScanPlan] = useState<string>('free');
  const [postScanRemainingScans, setPostScanRemainingScans] = useState<number | null>(null);
  const [showSupplierConfirmation, setShowSupplierConfirmation] = useState(false);
  const [detectedSupplierName, setDetectedSupplierName] = useState('');
  const [confirmHints, setConfirmHints] = useState<OcrSupplierHints>({});
  const supplierConfirmWaiter = useRef<{
    resolve: (value: { supplierId: string; supplierName: string; isNewSupplier: boolean }) => void;
    reject: (reason?: unknown) => void;
  } | null>(null);

  useImperativeHandle(ref, () => ({
    openPicker: () => {
      fileInputRef.current?.click();
    },
  }));

  useEffect(() => {
    const lockTimestamp = sessionStorage.getItem('isProcessingUploadTimestamp');
    if (!lockTimestamp || Date.now() - parseInt(lockTimestamp, 10) > 5 * 60 * 1000) {
      sessionStorage.removeItem('isProcessingUpload');
      sessionStorage.removeItem('isProcessingUploadTimestamp');
    }
  }, []);

  const handleFileUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    console.log('🚀 [UPLOAD] ========== START UPLOAD ==========');
    console.log('🚀 [UPLOAD] handleFileUpload called');
    
    // ✅ CONTROLLO LIMITI - PRIMA DI TUTTO
    try {
      console.log('🔒 [UPLOAD] Checking scan limit...');
      const canScan = await checkScanLimit();
      console.log('🔒 [UPLOAD] Can scan:', canScan);
      
      if (!canScan) {
        console.warn('⚠️ [UPLOAD] Scan limit reached!');
        toast.error(
          '❌ Limite scansioni raggiunto! Aggiorna il piano o attendi il rinnovo mensile.',
          { duration: 5000 }
        );
        event.target.value = '';
        return;
      }
      console.log('✅ [UPLOAD] Scan limit check passed');
    } catch (error) {
      console.error('❌ [UPLOAD] Error checking scan limit:', error);
      toast.error('Errore nel controllo dei limiti. Riprova.');
      event.target.value = '';
      return;
    }
    
    // ✅ FIX: Auto-clear stale sessionStorage lock (older than 5 minutes)
    const lockTimestamp = sessionStorage.getItem('isProcessingUploadTimestamp');
    if (lockTimestamp && Date.now() - parseInt(lockTimestamp) > 5 * 60 * 1000) {
      console.warn('⚠️ [UPLOAD] Stale lock detected, clearing...');
      sessionStorage.removeItem('isProcessingUpload');
      sessionStorage.removeItem('isProcessingUploadTimestamp');
    }

    // ✅ FIX: Use sessionStorage for global lock that persists across component remounts
    const isProcessing = sessionStorage.getItem('isProcessingUpload') === 'true';
    if (isProcessing) {
      console.warn('⚠️ [UPLOAD] Already processing (global lock), ignoring duplicate call');
      event.target.value = '';
      return;
    }

    const files = Array.from(event.target.files || []);
    // ✅ DEBUG: Log file deduplication
    console.log(`🔍 [DEDUP DEBUG] Original files: ${files.length}`);
    
    // ✅ FIX: Remove duplicate files by name and size to prevent duplicate products
    const uniqueFiles = files.filter((file, index, self) => 
      index === self.findIndex(f => f.name === file.name && f.size === file.size)
    );
    
    console.log(`🔍 [DEDUP DEBUG] Unique files: ${uniqueFiles.length}`);
    
    if (uniqueFiles.length < files.length) {
      console.log(`🔍 [UPLOAD] Removed ${files.length - uniqueFiles.length} duplicate files`);
    }
    
    if (uniqueFiles.length === 0) return;

    const invalidFiles = uniqueFiles.filter(file => !file.type.startsWith('image/'));
    if (invalidFiles.length > 0) {
      toast.error(t('pleaseUploadImage') || 'Please upload images only (JPG, PNG, WebP)');
      return;
    }

    // ✅ FIX: Set global lock EARLY using sessionStorage
    console.log('🔒 [UPLOAD] Setting global lock: isProcessingUpload = true');
    sessionStorage.setItem('isProcessingUpload', 'true');
    sessionStorage.setItem('isProcessingUploadTimestamp', Date.now().toString());
    setUploading(true);
    setTotalPages(uniqueFiles.length);
    setCurrentPage(0);
    setProcessingProductCount(0);
    setProcessingSupplier('');

    let ocrCompleted = false;

    try {
      let invoiceData: (InvoiceDataExtracted & {
        total_amount?: number;
        invoice_number?: string;
        currency?: string;
      }) | undefined;
      const allExtractedProducts: ExtractedProduct[] = [];
      let supplierId: string | undefined;
      let supplierName = '';
      let supplierPhone = '';
      let supplierMobile = '';
      let supplierEmail = '';
      let supplierAddress = '';
      let supplierVat = '';
      let supplierCandidates: string[] = [];
      let rawTextHint = '';

      for (let i = 0; i < uniqueFiles.length; i++) {
        const file = uniqueFiles[i];
        const isLastFile = i === uniqueFiles.length - 1;
        
        console.log(`📄 [UPLOAD] Processing file ${i + 1}/${uniqueFiles.length}: ${file.name}`);
        setCurrentPage(i + 1);

        // ✅ SINGLE API CALL - extractDataFromImage returns everything we need
        console.log(`🔍 [UPLOAD] Calling extractDataFromImage for file ${i + 1}`);
        const result = await extractDataFromImage(file);
        
        // ✅ NEW: Log COMPLETE RAW response from Klippa for debugging
        console.log('🔍🔍🔍 [KLIPPA RAW RESPONSE] ========== FULL RESPONSE FROM KLIPPA ==========');
        console.log('🔍 [KLIPPA RAW] Complete result object:', JSON.stringify(result, null, 2));
        if (result.data) {
          console.log('🔍 [KLIPPA RAW] result.data:', JSON.stringify(result.data, null, 2));
          if (result.data.supplier) {
            console.log('🔍 [KLIPPA RAW] result.data.supplier FULL OBJECT:');
            console.log(JSON.stringify(result.data.supplier, null, 2));
            console.log('🔍 [KLIPPA RAW] Supplier fields:');
            console.log('  - name:', result.data.supplier.name);
            console.log('  - phone:', result.data.supplier.phone);
            console.log('  - mobile:', result.data.supplier.mobile);
            console.log('  - email:', result.data.supplier.email);
            console.log('  - address:', result.data.supplier.address);
            console.log('  - All keys in supplier object:', Object.keys(result.data.supplier));
          }
        }
        console.log('🔍🔍🔍 [KLIPPA RAW RESPONSE] ========================================');
        
        interface ExtractedProductData {
          name: string;
          vatRate?: number;
          category?: string;
          code_description?: string;
        }
        
        console.log(`✅ [UPLOAD] extractDataFromImage returned for file ${i + 1}:`, {
          success: result.success,
          productsCount: result.data?.products?.length || 0,
          productNames: result.data?.products?.map((p: ExtractedProductData) => p.name) || [],
          // 🔍 DEBUG: Log VAT rates, categories, and code_description from Klippa
          productDetails: result.data?.products?.map((p: ExtractedProductData) => ({ 
            name: p.name, 
            vatRate: p.vatRate,
            category: p.category,
            code_description: p.code_description
          })) || []
        });
        
        if (result.success && result.data?.products && result.data.products.length > 0) {
          console.log(`➕ [UPLOAD] Adding ${result.data.products.length} products to allExtractedProducts`);
          allExtractedProducts.push(...(result.data.products as ExtractedProduct[]));
          console.log(`📊 [UPLOAD] allExtractedProducts now has ${allExtractedProducts.length} products`);
          setProcessingProductCount(allExtractedProducts.length);
        }

        if (!supplierName && result.data?.supplier?.name) {
          supplierName = String(result.data.supplier.name);
          setProcessingSupplier(supplierName);
          supplierPhone = String(result.data.supplier.phone || '');
          supplierMobile = String(result.data.supplier.mobile || '');
          supplierEmail = String(result.data.supplier.email || '');
          supplierAddress = String(result.data.supplier.address || '');
          supplierVat = String(result.data.supplier.vat_number || '');
          supplierCandidates = Array.isArray(result.data.supplier_candidates)
            ? result.data.supplier_candidates.map((name) => String(name))
            : [];
          rawTextHint = typeof result.data.raw_text_hint === 'string' ? result.data.raw_text_hint : '';

          console.log('📞 [SUPPLIER CONTACT] ===== EXTRACTED SUPPLIER CONTACT INFO =====');
          console.log('📞 [SUPPLIER CONTACT] Name:', supplierName);
          console.log('📞 [SUPPLIER CONTACT] Phone:', supplierPhone || '(empty)');
          console.log('📞 [SUPPLIER CONTACT] Mobile:', supplierMobile || '(empty)');
          console.log('📞 [SUPPLIER CONTACT] Email:', supplierEmail || '(empty)');
          console.log('📞 [SUPPLIER CONTACT] Address:', supplierAddress || '(empty)');
          console.log('📞 [SUPPLIER CONTACT] ==========================================');
        }

        // ✅ CRITICAL FIX: Extract invoice data with FLAT structure (total_amount at root level)
        if (isLastFile && result.data?.invoice) {
          console.log('💰 [INVOICE DATA] Raw invoice from OCR:', result.data.invoice);
          console.log('💰 [INVOICE DATA] total_amount from OCR:', result.data.invoice.total_amount);
          
          invoiceData = {
            success: true,
            // ✅ CRITICAL: Put total_amount at ROOT level, not nested
            total_amount: Number(result.data.invoice.total_amount) || 0,
            totalAmount: Number(result.data.invoice.total_amount) || 0,
            invoice_number: result.data.invoice.invoice_number ? String(result.data.invoice.invoice_number) : undefined,
            invoiceNumber: result.data.invoice.invoice_number ? String(result.data.invoice.invoice_number) : undefined,
            date: result.data.invoice.date ? String(result.data.invoice.date) : undefined,
            currency: result.data.invoice.currency ? String(result.data.invoice.currency) : undefined,
            supplier: result.data.supplier?.name
              ? {
                  name: String(result.data.supplier.name),
                  phone: result.data.supplier.phone ? String(result.data.supplier.phone) : undefined,
                  mobile: result.data.supplier.mobile ? String(result.data.supplier.mobile) : undefined,
                  email: result.data.supplier.email ? String(result.data.supplier.email) : undefined,
                  address: result.data.supplier.address ? String(result.data.supplier.address) : undefined,
                }
              : undefined,
            // ✅ CRITICAL: Include items for invoice saving
            items: allExtractedProducts.map(p => ({
              name: p.name,
              price: p.discounted_price,
              quantity: p.quantity || 1,
              originalPrice: p.unit_price,
              discountPercent: p.discount_percent,
              vatRate: p.vatRate
            }))
          };
          console.log('✅ [INVOICE DATA] Flattened invoice data structure:', invoiceData);
          console.log('💰 [INVOICE DATA] total_amount at root:', invoiceData.total_amount);
          console.log('📋 [INVOICE DATA] Invoice items count:', invoiceData.items?.length || 0);
        }
      }

      console.log('📊 [UPLOAD] Total products extracted:', allExtractedProducts.length);
      console.log('📋 [UPLOAD] Product names:', allExtractedProducts.map(p => p.name));
      // 🔍 DEBUG: Log all extracted products with VAT rates, categories, and code_description
      console.log('🔍 [DEBUG] All extracted products with details:', 
        allExtractedProducts.map(p => ({ 
          name: p.name, 
          vatRate: p.vatRate, 
          category: p.category,
          code_description: p.code_description
        }))
      );

      if (allExtractedProducts.length === 0) {
        console.warn('⚠️ [UPLOAD] OCR returned no readable items — not saving invoice or consuming a scan');
        setOcrErrorOpen(true);
        return;
      }

      ocrCompleted = true;

      if (supplierName) {
        const identity = buildOwnBusinessIdentity(settings.storeName);
        const ocrHints: OcrSupplierHints = {
          name: supplierName,
          phone: supplierPhone,
          mobile: supplierMobile,
          email: supplierEmail,
          vat_number: supplierVat,
          candidates: supplierCandidates,
          rawTextHint,
        };
        const resolution = resolveOcrSupplier(ocrHints, suppliers, identity);

        let confirmedSupplierId = resolution.matchedSupplier?.id || '';
        let confirmedSupplierName = resolution.matchedSupplier?.name || supplierName;
        let confirmedIsNew = !resolution.matchedSupplier;

        if (resolution.needsConfirmation) {
          setDetectedSupplierName(supplierName);
          setConfirmHints(ocrHints);
          setUploading(false);
          setShowSupplierConfirmation(true);

          try {
            const choice = await new Promise<{ supplierId: string; supplierName: string; isNewSupplier: boolean }>((resolve, reject) => {
              supplierConfirmWaiter.current = { resolve, reject };
            });
            confirmedSupplierId = choice.supplierId;
            confirmedSupplierName = choice.supplierName;
            confirmedIsNew = choice.isNewSupplier;
          } catch {
            toast.info(t('supplierConfirm.scanCancelled'));
            return;
          } finally {
            setShowSupplierConfirmation(false);
            supplierConfirmWaiter.current = null;
            setUploading(true);
          }
        }

        if (confirmedSupplierId) {
          supplierId = confirmedSupplierId;
          supplierName = confirmedSupplierName;
          const similarSupplier = suppliers.find((supplier) => supplier.id === confirmedSupplierId)
            || findSimilarSupplier(confirmedSupplierName, suppliers, 80, supplierEmail || undefined, supplierPhone || undefined);

          if (similarSupplier) {
            const canCopyContact = !resolution.flaggedAsOwnBusiness;
            const needsUpdate = canCopyContact && (
              (!similarSupplier.phone && supplierPhone) ||
              (!similarSupplier.mobile && supplierMobile) ||
              (!similarSupplier.email && supplierEmail) ||
              (!similarSupplier.address && supplierAddress)
            );

            if (needsUpdate) {
              const supplierUpdates: Partial<Supplier> = {};
              if (!similarSupplier.phone && supplierPhone) supplierUpdates.phone = supplierPhone;
              if (!similarSupplier.mobile && supplierMobile) supplierUpdates.mobile = supplierMobile;
              if (!similarSupplier.email && supplierEmail) supplierUpdates.email = supplierEmail;
              if (!similarSupplier.address && supplierAddress) supplierUpdates.address = supplierAddress;

              await updateSupplier(similarSupplier.id, supplierUpdates);
              setSuppliers(suppliers.map(s =>
                s.id === similarSupplier.id
                  ? { ...s, ...supplierUpdates }
                  : s
              ));
            }

            toast.info(`${t('supplierRecognized') || 'Supplier recognized'}: ${similarSupplier.name}`, { duration: 3000 });
          }
        } else if (confirmedIsNew) {
          if (wouldCreateOwnBusinessSupplier(confirmedSupplierName, identity)) {
            toast.error(t('supplierConfirm.cannotSaveOwnBusiness'));
            return;
          }

          const newSupplierData = {
            name: confirmedSupplierName,
            phone: resolution.flaggedAsOwnBusiness ? '' : supplierPhone,
            mobile: resolution.flaggedAsOwnBusiness ? '' : supplierMobile,
            email: resolution.flaggedAsOwnBusiness ? '' : supplierEmail,
            address: resolution.flaggedAsOwnBusiness ? '' : supplierAddress,
            products: [],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };

          const newSupplier = await addSupplier(newSupplierData);
          setSuppliers([...suppliers, newSupplier]);
          supplierId = newSupplier.id;
          supplierName = newSupplier.name || confirmedSupplierName;
          toast.success(`${t('supplierAdded') || 'Supplier added'}: ${supplierName}`);
        }
      }

      // OPTIMIZED: Batch database operations
      const productsToInsert: Omit<Product, 'id'>[] = [];
      const productsToUpdate: { id: string; updates: Partial<Product> }[] = [];
      let successCount = 0;
      let updatedCount = 0;
      const skippedCount = 0;

      // Usa direttamente i prodotti locali per matching e confronto prezzi
      // Lo stato locale è già sincronizzato con il DB dopo ogni operazione
      const allKnownProducts: Product[] = [...products];

      // Compare against last known prices BEFORE this scan updates the catalog.
      const comparison = compareInvoicePrices({
        extractedItems: allExtractedProducts.map((extracted) => ({
          name: extracted.name,
          unitPrice: getExtractedUnitPrice(extracted),
          quantity: extracted.quantity,
        })),
        savedProducts: products.map((product) => ({
          id: product.id,
          name: product.name,
          price: product.price,
          unit_price: product.unit_price,
          discounted_price: product.discounted_price,
          supplier_id: product.supplier_id,
          supplierName: suppliers.find((supplier) => supplier.id === product.supplier_id)?.name,
        })),
        supplierId,
        supplierName,
      });

      for (const extracted of allExtractedProducts) {
        const extractedCode = extracted.code_description?.trim();
        let existingProduct: Product | null | undefined = undefined;

        // Normalize extracted code for case-insensitive comparison
        const extractedCodeNorm = extractedCode?.toLowerCase() ?? '';

        // Priority 1: code_description + supplier_id (most precise, case-insensitive)
        if (extractedCodeNorm) {
          existingProduct = allKnownProducts.find(p => {
            const productCode = p.code_description?.trim().toLowerCase();
            return productCode && extractedCodeNorm === productCode && p.supplier_id === supplierId;
          }) ?? null;
          if (existingProduct) console.log(`✅ [MATCH P1] Found by code+supplier: "${existingProduct.name}" id=${existingProduct.id}`);
        }

        // Priority 2: code_description only (any supplier, case-insensitive)
        if (!existingProduct && extractedCodeNorm) {
          existingProduct = allKnownProducts.find(p => {
            const productCode = p.code_description?.trim().toLowerCase();
            return productCode && extractedCodeNorm === productCode;
          }) ?? null;
          if (existingProduct) console.log(`✅ [MATCH P2] Found by code (any supplier): "${existingProduct.name}" id=${existingProduct.id}`);
        }

        // Priority 3: name + supplier_id (case-insensitive, trimmed)
        if (!existingProduct) {
          const extractedNameNorm = extracted.name.trim().toLowerCase();
          existingProduct = allKnownProducts.find(p =>
            p.name.trim().toLowerCase() === extractedNameNorm && p.supplier_id === supplierId
          ) ?? null;
          if (existingProduct) console.log(`✅ [MATCH P3] Found by name+supplier: "${existingProduct.name}" id=${existingProduct.id}`);
        }

        // Priority 4: name only (any supplier, case-insensitive, trimmed)
        // ✅ FIX: Skip P4 when supplierId is known — avoids updating a product
        // from a different supplier that happens to share the same name.
        if (!existingProduct && !supplierId) {
          const extractedNameNorm = extracted.name.trim().toLowerCase();
          existingProduct = allKnownProducts.find(p =>
            p.name.trim().toLowerCase() === extractedNameNorm
          ) ?? null;
          if (existingProduct) console.log(`✅ [MATCH P4] Found by name only (no supplierId): "${existingProduct.name}" id=${existingProduct.id}`);
        }
        if (!existingProduct) {
          console.log(`❌ [NO MATCH] Product not found: "${extracted.name}" code="${extractedCode}" (norm="${extractedCodeNorm}")`);
        }

        // ✅ TRUST KLIPPA'S VAT RATE, CATEGORY, AND CODE_DESCRIPTION - No recalculation, no default override!
        const productVATRate = extracted.vatRate || 0;
        const productCategory = extracted.category || '';  // ✅ FIX: Use empty string, not 'general'
        const productCodeDescription = extracted.code_description || '';
        
        // 🔍 DEBUG: Log VAT, category, and code_description assignment
        console.log(`🔍 [VAT+CATEGORY+CODE DEBUG] Product "${extracted.name}": extracted.vatRate = ${extracted.vatRate}, productVATRate = ${productVATRate}, extracted.category = "${extracted.category}", productCategory = "${productCategory}", extracted.code_description = "${extracted.code_description}", productCodeDescription = "${productCodeDescription}"`);

        if (existingProduct) {
          {
            // ✅ Update existing product WITH price fields + price history tracking
            const newPrice = (extracted.discounted_price && extracted.discounted_price > 0.001) ? extracted.discounted_price : (extracted.unit_price && extracted.unit_price > 0.001) ? extracted.unit_price : (extracted.price && extracted.price > 0.001) ? extracted.price : 0;
            // Usa sempre lo stato locale come oldPrice — è già sincronizzato con il DB
            const oldPrice = existingProduct.price;
            const priceActuallyChanged = newPrice > 0.001 && Math.abs(newPrice - oldPrice) > 0.001;
            console.log(`🔍 [PRICE DEBUG] "${existingProduct.name}" (id=${existingProduct.id}): ` +
              `extracted.discounted_price=${extracted.discounted_price}, extracted.unit_price=${extracted.unit_price}, extracted.price=${extracted.price} ` +
              `→ newPrice=${newPrice}, oldPrice=${oldPrice}, diff=${Math.abs(newPrice - oldPrice).toFixed(4)}, priceActuallyChanged=${priceActuallyChanged}`);

            // Build updated price history (solo quando il prezzo cambia davvero)
            const existingHistory = getProductPriceHistory(existingProduct);

            // ✅ GUARD: Only update price if we got a valid price from the invoice
            if (newPrice <= 0.001) {
              console.warn(`⚠️ [PRICE] Skipping price update for "${existingProduct.name}" — newPrice is 0 or invalid (discounted_price=${extracted.discounted_price}, unit_price=${extracted.unit_price}, price=${extracted.price})`);
              // Aggiorna solo campi non-prezzo, lascia priceHistory invariata
              const nonPriceUpdates: Partial<Product> = {
                vat_rate: productVATRate,
                vatRate: productVATRate,
                category: productCategory,
                code_description: productCodeDescription,
                updated_at: new Date().toISOString(),
              };
              productsToUpdate.push({ id: existingProduct.id, updates: nonPriceUpdates });
            } else if (!priceActuallyChanged) {
              // Prezzo invariato — aggiorna solo campi non-prezzo, NON toccare priceHistory
              const confirmedUpdates: Partial<Product> = {
                vat_rate: productVATRate,
                vatRate: productVATRate,
                category: productCategory,
                code_description: productCodeDescription,
                updated_at: new Date().toISOString(),
              };
              productsToUpdate.push({ id: existingProduct.id, updates: confirmedUpdates });
            } else {
              // Prezzo cambiato — aggiorna prezzo + priceHistory
              const newHistory = existingHistory.length === 0
                ? [
                    { price: oldPrice, date: existingProduct.created_at || new Date().toISOString(), reason: 'Original price' },
                    { price: newPrice, date: new Date().toISOString(), reason: 'Updated from invoice' },
                  ]
                : [
                    ...existingHistory,
                    { price: newPrice, date: new Date().toISOString(), reason: 'Updated from invoice' },
                  ];

              // ✅ Only include unit_price/discounted_price/discount_amount/discount_percent
              // when they are valid (> 0) to avoid overwriting good DB values with OCR zeros.
              const updates: Partial<Product> = {
                price: newPrice,
                ...(extracted.unit_price && extracted.unit_price > 0.001 ? { unit_price: extracted.unit_price } : {}),
                ...(extracted.discounted_price && extracted.discounted_price > 0.001 ? { discounted_price: extracted.discounted_price } : {}),
                ...(extracted.discount_amount && extracted.discount_amount > 0 ? { discount_amount: extracted.discount_amount } : {}),
                ...(extracted.discount_percent && extracted.discount_percent > 0 ? { discount_percent: extracted.discount_percent } : {}),
                previous_price: oldPrice,
                vat_rate: productVATRate,
                vatRate: productVATRate,
                category: productCategory,
                code_description: productCodeDescription,
                updated_at: new Date().toISOString(),
              };
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (updates as any).priceHistory = newHistory;

              productsToUpdate.push({ id: existingProduct.id, updates });
            }
            updatedCount++;

            // 🔔 Show price-change toast notification
            if (priceActuallyChanged) {
              const diff = newPrice - oldPrice;
              const sign = diff > 0 ? '+' : '';
              const currency2 = settings.defaultCurrency || 'EUR';
              toast.info(
                `💰 ${existingProduct.name}: ${formatPrice(oldPrice, currency2)} → ${formatPrice(newPrice, currency2)} (${sign}${formatPrice(diff, currency2)})`,
                { duration: 6000 }
              );
            }
          }
        } else {
          const initialHistory = [{
            price: (extracted.discounted_price && extracted.discounted_price > 0.001) ? extracted.discounted_price : (extracted.unit_price && extracted.unit_price > 0.001) ? extracted.unit_price : (extracted.price && extracted.price > 0.001) ? extracted.price : 0,
            date: new Date().toISOString(),
            reason: t('importedFromInvoice') || 'Imported from invoice'
          }];
          
          const newProductPrice = (extracted.discounted_price && extracted.discounted_price > 0.001) ? extracted.discounted_price : (extracted.unit_price && extracted.unit_price > 0.001) ? extracted.unit_price : (extracted.price && extracted.price > 0.001) ? extracted.price : 0;
          // ✅ FIX: Only set unit_price/discount fields when valid (> 0)
          const productData: Omit<Product, 'id'> = {
            name: extracted.name,
            price: newProductPrice,
            ...(extracted.unit_price && extracted.unit_price > 0.001 ? { unit_price: extracted.unit_price } : {}),
            discounted_price: newProductPrice > 0 ? newProductPrice : undefined,
            ...(extracted.discount_amount && extracted.discount_amount > 0 ? { discount_amount: extracted.discount_amount } : {}),
            ...(extracted.discount_percent && extracted.discount_percent > 0 ? { discount_percent: extracted.discount_percent } : {}),
            category: productCategory,  // ✅ FIX: Use empty string, not 'general'
            unit: 'kg',
            supplier_id: supplierId,
            vat_rate: productVATRate,
            vatRate: productVATRate,
            code_description: productCodeDescription,  // ✅ NEW: Include code_description
            notes: extracted.discount_percent > 0 ? `${t('discount') || 'Discount'} ${extracted.discount_percent}%` : '',
            priceHistory: initialHistory,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };

          // 🔍 DEBUG: Log productData before insert
          console.log(`🔍 [VAT+CATEGORY+CODE DEBUG] productData for "${productData.name}": vat_rate = ${productData.vat_rate}, vatRate = ${productData.vatRate}, category = "${productData.category}", code_description = "${productData.code_description}"`);

          productsToInsert.push(productData);
          successCount++;
        }
      }

      console.log('💾 [UPLOAD] Products to insert:', productsToInsert.length);
      console.log('🔄 [UPLOAD] Products to update:', productsToUpdate.length);
      console.log('📋 [UPLOAD] Products to insert names:', productsToInsert.map(p => p.name));
      // 🔍 DEBUG: Log products before batchAddProducts with VAT rates, categories, and code_description
      console.log('🔍 [DEBUG] Products before batchAddProducts:', 
        productsToInsert.map(p => ({ 
          name: p.name, 
          vatRate: p.vatRate, 
          vat_rate: p.vat_rate, 
          category: p.category,
          code_description: p.code_description
        }))
      );

      // BATCH INSERT: All new products at once (with limit enforcement)
      const savedProducts: Product[] = [];
      if (productsToInsert.length > 0) {
        console.log(`💾 [UPLOAD] Calling batchAddProducts with ${productsToInsert.length} products`);
        const batchInserted = await batchAddProducts(productsToInsert);
        console.log(`✅ [UPLOAD] batchAddProducts returned ${batchInserted.length} products`);
        // 🔍 DEBUG: Log products after batchAddProducts with VAT rates, categories, and code_description
        console.log('🔍 [DEBUG] Products after batchAddProducts:', 
          batchInserted.map(p => ({ 
            name: p.name, 
            vatRate: p.vatRate, 
            vat_rate: p.vat_rate, 
            category: p.category,
            code_description: p.code_description
          }))
        );
        savedProducts.push(...batchInserted);
        
        // ✅ WARN if some products were truncated due to limit
        if (batchInserted.length < productsToInsert.length) {
          const skippedByLimit = productsToInsert.length - batchInserted.length;
          console.warn(`⚠️ [LIMIT] ${skippedByLimit} products were NOT saved due to subscription limit`);
          toast.error(
            `⚠️ ${t('limitReached') || 'Limit reached'}! ` +
            `${t('productsExtracted') || 'Extracted'}: ${productsToInsert.length} | ` +
            `${t('productsSaved') || 'Saved'}: ${batchInserted.length} | ` +
            `${t('productsNotSaved') || 'NOT saved'}: ${skippedByLimit}. ` +
            `${t('upgradePlanForMore') || 'Upgrade your plan to save more products.'}`,
            { duration: 10000 }
          );
        }
      }

      // BATCH UPDATE: All updates at once
      if (productsToUpdate.length > 0) {
        console.log(`🔄 [UPLOAD] Calling batchUpdateProducts with ${productsToUpdate.length} products`);
        const batchUpdated = await batchUpdateProducts(productsToUpdate);
        console.log(`✅ [UPLOAD] batchUpdateProducts returned ${batchUpdated.length} products`);

        // ✅ FIX: batchUpdateProducts strips priceHistory from DB updates (to avoid HTTP 400).
        // Re-attach the locally-built priceHistory so that:
        //   1. PriceChangeIndicator shows the % badge on the product card
        //   2. calculateAllPriceAlerts (Index.tsx useEffect) detects the change and fires notifications
        const priceHistoryMap = new Map<string, Array<{ price: number; date: string; reason?: string }>>();
        for (const u of productsToUpdate) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const h = (u.updates as any).priceHistory;
          if (h && Array.isArray(h) && h.length > 0) {
            priceHistoryMap.set(u.id, h);
          }
        }

        for (const updated of batchUpdated) {
          const localHistory = priceHistoryMap.get(updated.id);
          if (localHistory) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (updated as any).priceHistory = localHistory;
            console.log(`✅ [UPLOAD] Re-attached priceHistory for "${updated.name}" (${localHistory.length} entries)`);
          }
          savedProducts.push(updated);
        }
      }

      console.log(`📊 [UPLOAD] Total savedProducts: ${savedProducts.length}`);

      // Update local state
      const updatedProductsList = [...products];
      
      for (const savedProduct of savedProducts) {
        const index = updatedProductsList.findIndex(p => p.id === savedProduct.id);
        if (index !== -1) {
          updatedProductsList[index] = savedProduct;
        } else {
          updatedProductsList.push(savedProduct);
        }
      }
      
      console.log(`📊 [UPLOAD] Updating local state with ${updatedProductsList.length} products`);
      setProducts(updatedProductsList);

      // ✅ AUTOMATIC INVOICE SAVING: Save invoice automatically after products are saved
      console.log('💾 [INVOICE] ========== INVOICE SAVING START ==========');
      console.log('💾 [INVOICE] Checking if invoice should be saved...');
      console.log('💾 [INVOICE] supplierId:', supplierId);
      console.log('💾 [INVOICE] supplierName:', supplierName);
      console.log('💾 [INVOICE] invoiceData:', invoiceData);
      console.log('💾 [INVOICE] invoiceData.total_amount:', invoiceData?.total_amount);
      console.log('💾 [INVOICE] onSaveInvoiceRequest type:', typeof onSaveInvoiceRequest);
      console.log('💾 [INVOICE] onSaveInvoiceRequest defined:', onSaveInvoiceRequest ? 'YES' : 'NO');
      
      let invoiceSaved = false;
      const invoiceTotal = Number(invoiceData?.total_amount ?? invoiceData?.totalAmount ?? 0);

      if (supplierId && supplierName && invoiceData && onSaveInvoiceRequest) {
        console.log('💾 [INVOICE] All conditions met, calling onSaveInvoiceRequest...');
        console.log('💾 [INVOICE] Parameters:');
        console.log('  - file:', uniqueFiles[0].name, uniqueFiles[0].size, 'bytes');
        console.log('  - supplierId:', supplierId);
        console.log('  - supplierName:', supplierName);
        console.log('  - invoiceData.invoice_number:', invoiceData.invoice_number);
        console.log('  - invoiceData.date:', invoiceData.date);
        console.log('  - invoiceData.total_amount:', invoiceData.total_amount);
        console.log('  - invoiceData.items count:', invoiceData.items?.length || 0);
        
        try {
          const saveResult = await onSaveInvoiceRequest(
            uniqueFiles[0],
            supplierId,
            supplierName,
            invoiceData
          );
          invoiceSaved = saveResult !== false;
          console.log('✅ [INVOICE] onSaveInvoiceRequest completed successfully');
          if (invoiceSaved) {
            toast.success(t('invoiceSavedAutomatically') || 'Invoice saved automatically', { duration: 3000 });
          }
        } catch (error) {
          invoiceSaved = false;
          console.error('❌ [INVOICE] Error calling onSaveInvoiceRequest:', error);
          console.error('❌ [INVOICE] Error details:', {
            message: error instanceof Error ? error.message : 'Unknown error',
            stack: error instanceof Error ? error.stack : undefined
          });
          toast.error(t('invoiceAutoSaveError') || 'Error saving the invoice automatically');
        }
      } else {
        console.warn('⚠️ [INVOICE] Invoice NOT saved - missing required data:');
        console.warn('  - supplierId:', supplierId ? 'OK' : 'MISSING');
        console.warn('  - supplierName:', supplierName ? 'OK' : 'MISSING');
        console.warn('  - invoiceData:', invoiceData ? 'OK' : 'MISSING');
        console.warn('  - invoiceData.total_amount:', invoiceData?.total_amount ? 'OK' : 'MISSING');
        console.warn('  - onSaveInvoiceRequest:', onSaveInvoiceRequest ? 'OK' : 'MISSING');
        
        if (!invoiceData) {
          console.warn('⚠️ [INVOICE] invoiceData is missing - this usually means OCR did not extract invoice metadata');
        }
        if (!onSaveInvoiceRequest) {
          console.error('❌ [INVOICE] CRITICAL: onSaveInvoiceRequest function is not defined!');
        }
      }
      console.log('💾 [INVOICE] ========== INVOICE SAVING END ==========');

      if (shouldConsumeScan({ ocrSucceeded: true, invoiceTotal, invoiceSaved })) {
        try {
          console.log('📈 [UPLOAD] Incrementing scan count after a valid invoice was saved...');
          await incrementScanCount();
          console.log('✅ [UPLOAD] Scan count incremented successfully');
        } catch (error) {
          console.error('❌ [UPLOAD] Error incrementing scan count:', error);
        }
      } else {
        console.log('⏭️ [UPLOAD] Scan not consumed: invoice was not parsed/saved with a valid total');
      }

      if (successCount > 0 || updatedCount > 0 || skippedCount > 0) {
        const messages = [];
        if (successCount > 0) messages.push(`${successCount} ${t('newProducts') || 'new'}`);
        if (updatedCount > 0) messages.push(`${updatedCount} ${t('updated') || 'updated'}`);
        if (skippedCount > 0) messages.push(`${skippedCount} unchanged`);
        
        const productsText = t('products') ? t('products')?.toLowerCase() : 'products';
        const pagesText = uniqueFiles.length > 1 ? ` from ${uniqueFiles.length} pages` : '';
        toast.success(
          `✅ ${messages.join(', ')} ${productsText}${pagesText}!${supplierName ? ` ${t('supplier') || 'Supplier'}: ${supplierName}` : ''}`,
          { duration: 4000 }
        );
      } else {
        toast.error(t('noProductsSaved') || 'No products saved. Check logs for details.');
      }

      if (onScanComplete) {
        try {
          await onScanComplete();
        } catch (refreshError) {
          console.error('❌ [UPLOAD] Error refreshing data after scan:', refreshError);
        }
      }

      const lineItems: PostScanLineItem[] = allExtractedProducts.map((extracted) => {
        const unitPrice = getExtractedUnitPrice(extracted);
        const quantity = getItemQuantity(extracted.quantity);
        return {
          name: extracted.name,
          quantity,
          unitPrice,
          lineTotal: Math.round(unitPrice * quantity * 100) / 100,
        };
      });

      let plan = 'free';
      let remainingScans: number | null = null;
      try {
        const limits = await getSubscriptionLimits();
        if (limits) {
          plan = String(limits.subscription_type || 'free');
          remainingScans = getRemainingScans(limits.scans_used, limits.scans_limit);
        }
      } catch (limitsError) {
        console.error('❌ [UPLOAD] Error reading subscription after scan:', limitsError);
      }

      setPostScanComparison(comparison);
      setPostScanItems(lineItems);
      setPostScanSupplierName(supplierName);
      setPostScanInvoiceNumber(invoiceData?.invoice_number || invoiceData?.invoiceNumber);
      setPostScanTotal(
        typeof invoiceData?.total_amount === 'number'
          ? invoiceData.total_amount
          : typeof invoiceData?.totalAmount === 'number'
            ? invoiceData.totalAmount
            : undefined
      );
      setPostScanPlan(plan);
      setPostScanRemainingScans(remainingScans);
      setPostScanOpen(true);

    } catch (error) {
      console.error('❌ [UPLOAD] Upload error:', error);
      if (!ocrCompleted || isOcrError(error)) {
        setOcrErrorOpen(true);
      } else {
        const errorMsg = t('errorUploadingInvoice') || 'Error uploading invoice';
        toast.error(error instanceof Error ? error.message : errorMsg);
      }
    } finally {
      console.log('🔓 [UPLOAD] Releasing global lock: isProcessingUpload = false');
      // ✅ FIX: Release global lock using sessionStorage
      sessionStorage.removeItem('isProcessingUpload');
      sessionStorage.removeItem('isProcessingUploadTimestamp');
      setUploading(false);
      setCurrentPage(0);
      setTotalPages(0);
      setProcessingSupplier('');
      setProcessingProductCount(0);
      event.target.value = '';
      console.log('🚀 [UPLOAD] ========== END UPLOAD ==========');
    }
  }, [products, suppliers, settings.country, settings.defaultCurrency, settings.storeName, t, setProducts, setSuppliers, onSaveInvoiceRequest, onScanComplete]);



  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        disabled={uploading}
        onChange={handleFileUpload}
      />
      {/* OCR Loading Dialog - Pure Glassmorphism WITHOUT dark overlay */}
      {uploading && (
        <Dialog open={uploading} onOpenChange={() => {}}>
          <DialogOverlay className="!bg-transparent backdrop-blur-sm" />
          <DialogContent 
            className="w-[calc(100%-2rem)] max-w-md !bg-transparent !backdrop-blur-2xl !border-2 !border-white/30 dark:!border-white/10 !shadow-[0_8px_32px_0_rgba(31,38,135,0.37)]"
            style={{
              backdropFilter: 'blur(25px) saturate(200%)',
              WebkitBackdropFilter: 'blur(25px) saturate(200%)',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
            }}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 sm:gap-3 text-base sm:text-lg font-semibold">
                <div className="relative">
                  <div className="absolute inset-0 rounded-full bg-blue-500/30 blur-lg animate-pulse"></div>
                  <div className="relative animate-spin rounded-full h-6 w-6 sm:h-7 sm:w-7 border-3 border-transparent border-t-blue-500 border-r-blue-500 shadow-lg"></div>
                </div>
                <span className="bg-gradient-to-r from-blue-600 via-purple-600 to-blue-600 bg-clip-text text-transparent font-bold text-sm sm:text-base">
                  {language === 'it' ? 'Analisi fattura in corso...' : 'Analyzing invoice...'}
                </span>
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3 sm:space-y-4 py-4 sm:py-6">
              {totalPages > 1 && (
                <div 
                  className="relative overflow-hidden rounded-xl p-4 sm:p-5 border border-white/20 shadow-xl"
                  style={{
                    background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(168, 85, 247, 0.15) 100%)',
                    backdropFilter: 'blur(10px)',
                    WebkitBackdropFilter: 'blur(10px)',
                  }}
                >
                  <div className="flex items-center gap-3 sm:gap-4">
                    <div className="text-2xl sm:text-3xl drop-shadow-lg">📄</div>
                    <div>
                      <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-400 uppercase tracking-wider font-semibold">
                        {language === 'it' ? 'Pagina' : 'Page'}
                      </p>
                      <p className="text-xl sm:text-2xl font-black bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
                        {currentPage}/{totalPages}
                      </p>
                    </div>
                  </div>
                </div>
              )}
              
              {processingSupplier && (
                <div 
                  className="relative overflow-hidden rounded-xl p-4 sm:p-5 border border-white/20 shadow-xl animate-in fade-in slide-in-from-bottom-3 duration-500"
                  style={{
                    background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(5, 150, 105, 0.15) 100%)',
                    backdropFilter: 'blur(10px)',
                    WebkitBackdropFilter: 'blur(10px)',
                  }}
                >
                  <div className="flex items-center gap-3 sm:gap-4">
                    <div className="text-2xl sm:text-3xl drop-shadow-lg">🏢</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-400 uppercase tracking-wider font-semibold">
                        {language === 'it' ? 'Fornitore' : 'Supplier'}
                      </p>
                      <p className="text-lg sm:text-xl font-black bg-gradient-to-r from-green-600 to-emerald-600 bg-clip-text text-transparent truncate">
                        {processingSupplier}
                      </p>
                    </div>
                  </div>
                </div>
              )}
              
              {processingProductCount > 0 && (
                <div 
                  className="relative overflow-hidden rounded-xl p-4 sm:p-5 border border-white/20 shadow-xl animate-in fade-in slide-in-from-bottom-3 duration-500"
                  style={{
                    background: 'linear-gradient(135deg, rgba(251, 146, 60, 0.15) 0%, rgba(245, 158, 11, 0.15) 100%)',
                    backdropFilter: 'blur(10px)',
                    WebkitBackdropFilter: 'blur(10px)',
                  }}
                >
                  <div className="flex items-center gap-3 sm:gap-4">
                    <div className="text-2xl sm:text-3xl drop-shadow-lg">📦</div>
                    <div>
                      <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-400 uppercase tracking-wider font-semibold">
                        {language === 'it' ? 'Prodotti estratti' : 'Products extracted'}
                      </p>
                      <p className="text-xl sm:text-2xl font-black bg-gradient-to-r from-orange-600 to-amber-600 bg-clip-text text-transparent">
                        {processingProductCount}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      <OcrErrorDialog
        open={ocrErrorOpen}
        onOpenChange={setOcrErrorOpen}
        onRetry={() => {
          setOcrErrorOpen(false);
          fileInputRef.current?.click();
        }}
      />

      <SupplierConfirmationDialog
        isOpen={showSupplierConfirmation}
        detectedSupplierName={detectedSupplierName}
        existingSuppliers={suppliers}
        ocrHints={confirmHints}
        storeName={settings.storeName}
        onConfirm={(supplierId, supplierName, isNewSupplier) => {
          supplierConfirmWaiter.current?.resolve({ supplierId, supplierName, isNewSupplier });
        }}
        onCancel={() => {
          supplierConfirmWaiter.current?.reject(new Error('cancelled'));
        }}
      />

      <PostScanResultDialog
        open={postScanOpen}
        onOpenChange={setPostScanOpen}
        comparison={postScanComparison}
        items={postScanItems}
        supplierName={postScanSupplierName}
        invoiceNumber={postScanInvoiceNumber}
        total={postScanTotal}
        currency={settings.defaultCurrency || 'EUR'}
        plan={postScanPlan}
        remainingScans={postScanRemainingScans}
        onUpgrade={() => {
          setPostScanOpen(false);
          onOpenUpgrade?.();
        }}
      />

    </>
  );
});

export default InvoiceScanFlow;
