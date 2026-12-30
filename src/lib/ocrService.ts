import { supabase } from './supabase'
import { compressImageForOCR } from './imageCompression'
import { preprocessImageForOCR } from './imagePreprocessor'

// SWITCHED TO KLIPPA (OPTIMIZED)
const EDGE_FUNCTION_URL = 'https://tmxmkvinsvuzbzrjrucw.supabase.co/functions/v1/klippa_ocr_v2'

const SUPPORTED_CURRENCIES = {
  'EUR': { symbol: '€', decimals: 2, position: 'after' },
  'USD': { symbol: '$', decimals: 2, position: 'before' },
  'GBP': { symbol: '£', decimals: 2, position: 'before' },
  'CHF': { symbol: 'CHF', decimals: 2, position: 'after' },
  'CAD': { symbol: 'C$', decimals: 2, position: 'before' },
  'AUD': { symbol: 'A$', decimals: 2, position: 'before' },
  'JPY': { symbol: '¥', decimals: 0, position: 'before' },
  'SEK': { symbol: 'kr', decimals: 2, position: 'after' },
  'NOK': { symbol: 'kr', decimals: 2, position: 'after' },
  'DKK': { symbol: 'kr', decimals: 2, position: 'after' },
  'PLN': { symbol: 'zł', decimals: 2, position: 'after' },
  'CZK': { symbol: 'Kč', decimals: 2, position: 'after' },
  'HUF': { symbol: 'Ft', decimals: 0, position: 'after' },
  'RON': { symbol: 'lei', decimals: 2, position: 'after' },
  'BGN': { symbol: 'лв', decimals: 2, position: 'after' },
  'HRK': { symbol: 'kn', decimals: 2, position: 'after' },
  'RSD': { symbol: 'дин', decimals: 2, position: 'after' },
  'TRY': { symbol: '₺', decimals: 2, position: 'after' },
  'RUB': { symbol: '₽', decimals: 2, position: 'after' },
  'UAH': { symbol: '₴', decimals: 2, position: 'after' },
  'BRL': { symbol: 'R$', decimals: 2, position: 'before' },
  'MXN': { symbol: 'MX$', decimals: 2, position: 'before' },
  'CNY': { symbol: '¥', decimals: 2, position: 'before' },
  'INR': { symbol: '₹', decimals: 2, position: 'before' },
  'KRW': { symbol: '₩', decimals: 0, position: 'before' },
  'SGD': { symbol: 'S$', decimals: 2, position: 'before' },
  'THB': { symbol: '฿', decimals: 2, position: 'before' },
  'MYR': { symbol: 'RM', decimals: 2, position: 'before' },
  'IDR': { symbol: 'Rp', decimals: 0, position: 'before' },
  'PHP': { symbol: '₱', decimals: 2, position: 'before' },
  'VND': { symbol: '₫', decimals: 0, position: 'after' },
  'ZAR': { symbol: 'R', decimals: 2, position: 'before' },
  'EGP': { symbol: 'E£', decimals: 2, position: 'before' },
  'AED': { symbol: 'د.إ', decimals: 2, position: 'before' },
  'SAR': { symbol: 'ر.س', decimals: 2, position: 'before' },
  'ILS': { symbol: '₪', decimals: 2, position: 'before' },
  'NZD': { symbol: 'NZ$', decimals: 2, position: 'before' }
}

export interface OcrResult {
  success: boolean;
  supplier?: { 
    name: string; 
    phone?: string;
    mobile?: string;
    email?: string;
    address?: string;
  };
  orderItems: Array<{
    name: string;
    quantity: number;
    price: number;
    unit?: string;
    vatRate?: number;
    discountPercent?: number;
    totalLine?: number;
    sku?: string;
    code_description?: string;
    ean_code?: string;
  }>;
  totalAmount?: number;
  invoiceNumber?: string;
  invoiceDate?: string;
}

export interface InvoiceDataExtracted {
  success: boolean;
  supplier?: {
    name: string;
    phone?: string;
    mobile?: string;
    email?: string;
    address?: string;
    vat_number?: string;
  };
  supplier_candidates?: string[];
  raw_text_hint?: string;
  invoiceNumber?: string;
  date?: string;
  items: Array<{
    name: string;
    quantity: number;
    price: number;
    unit_price?: number;
    discounted_price?: number;
    discount_amount?: number;
    discount_percent?: number;
    unit?: string;
    vatRate?: number;
    sku?: string;
    code_description?: string;
  }>;
  totalAmount?: number;
}

export interface ExtractedInvoiceItem {
  name: string;
  quantity: number;
  price: number;
  unit_price?: number;
  discounted_price?: number;
  discount_amount?: number;
  discount_percent?: number;
  unit?: string;
  vatRate?: number;
  sku?: string;
  code_description?: string;
}

interface KlippaProduct {
  name?: string;
  unit_price?: number;
  discounted_price?: number;
  discount_amount?: number;
  discount_percent?: number;
  quantity?: number;
  vatRate?: number;
  vat_rate?: number;
  category?: string;
  total_amount?: number;
  sku?: string;
  code_description?: string;
  unit?: string;
  supplier_id?: string;
}

interface LoadingContext {
  setOCRProcessing: (processing: boolean) => void;
  updateOCRProgress: (progress: { currentState: string; productsFound: number; supplierName: string }) => void;
}

export type OcrErrorCode = 'network' | 'timeout' | 'api' | 'unreadable' | 'no_items';

export class OcrError extends Error {
  readonly code: OcrErrorCode;

  constructor(code: OcrErrorCode, message: string) {
    super(message);
    this.name = 'OcrError';
    this.code = code;
  }
}

export function isOcrError(error: unknown): error is OcrError {
  return error instanceof OcrError || (error instanceof Error && error.name === 'OcrError');
}

const OCR_REQUEST_TIMEOUT_MS = 90_000;

function classifyOcrFailure(error: unknown): OcrError {
  if (error instanceof OcrError) return error;

  if (error instanceof DOMException && error.name === 'AbortError') {
    return new OcrError('timeout', 'OCR request timed out');
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (error.name === 'AbortError' || message.includes('timed out') || message.includes('timeout')) {
      return new OcrError('timeout', error.message);
    }
    if (
      error.name === 'TypeError' ||
      message.includes('failed to fetch') ||
      message.includes('network') ||
      message.includes('offline')
    ) {
      return new OcrError('network', error.message);
    }
    if (message.includes('no readable') || message.includes('no data extracted') || message.includes('no products')) {
      return new OcrError('no_items', error.message);
    }
    return new OcrError('api', error.message);
  }

  return new OcrError('api', 'OCR request failed');
}

/**
 * Extract data from image - OPTIMIZED FOR SPEED + IMAGE PREPROCESSING
 * 1. Image preprocessing (auto-rotate, enhance, optimize)
 * 2. Compression happens BEFORE base64 conversion to save time
 * 3. ✅ REMOVED: Redundant de-duplication (frontend already handles it)
 * 4. ✅ NEW: Extract code_description field from Klippa
 * 5. ✅ ENHANCED: Extract phone, mobile, and email from supplier
 * 6. ✅ FIX: Split merged products that have multiple codes in code_description
 */
export async function extractDataFromImage(
  file: File, 
  type: 'order' | 'invoice' = 'order',
  progressCallback?: (progress: number) => void,
  loadingContext?: LoadingContext
): Promise<{ success: boolean; data?: { products: KlippaProduct[]; supplier?: Record<string, unknown>; supplier_candidates?: string[]; raw_text_hint?: string; invoice?: Record<string, unknown>; processing_time?: number; preprocessing_stats?: Record<string, unknown>; compression_stats?: Record<string, unknown> } }> {
  try {
    const perfStart = performance.now();
    console.log('🖼️ [OCR] Starting image preprocessing...')
    
    // Step 1: Pre-processa l'immagine (auto-rotate, enhance, optimize)
    const preprocessingResult = await preprocessImageForOCR(file)
    const perfPreprocess = performance.now();
    console.log(`✅ [OCR] Preprocessing complete in ${(perfPreprocess - perfStart).toFixed(0)}ms: ${preprocessingResult.improvements.join(', ')}`)
    console.log(`📊 [OCR] Size: ${(preprocessingResult.originalSize / 1024).toFixed(2)} KB → ${(preprocessingResult.processedSize / 1024).toFixed(2)} KB`)
    
    // Step 2: Comprimi l'immagine preprocessata
    const compressionResult = await compressImageForOCR(preprocessingResult.processedFile)
    const perfCompress = performance.now();
    console.log(`✅ [OCR] Compression complete in ${(perfCompress - perfPreprocess).toFixed(0)}ms`)
    
    // Step 3: Converti in base64
    const imageBase64 = await fileToBase64(compressionResult.compressedFile)
    const perfBase64 = performance.now();
    console.log(`✅ [OCR] Base64 conversion complete in ${(perfBase64 - perfCompress).toFixed(0)}ms`)
    
    // Step 4: Invia a Klippa OCR
    const result = await extractDataFromImageBase64(imageBase64)
    const perfEdgeFunction = performance.now();
    console.log(`✅ [OCR] Edge Function complete in ${(perfEdgeFunction - perfBase64).toFixed(0)}ms`)
    
    if (result.success && result.data) {
      // 🔍 DEBUG: Log RAW Klippa data BEFORE any processing
      console.log('🔍 [KLIPPA RAW] ========== RAW DATA FROM KLIPPA ==========');
      console.log('🔍 [KLIPPA RAW] Total products:', result.data.products?.length || 0);
      console.log('🔍 [KLIPPA RAW] Invoice total_amount:', result.data.total_amount);
      console.log('🔍 [KLIPPA RAW] Supplier:', result.data.supplier);
      console.log('🔍 [KLIPPA RAW] First 3 products (RAW):');
      (result.data.products || []).slice(0, 3).forEach((p: KlippaProduct, idx: number) => {
        console.log(`🔍 [KLIPPA RAW] Product ${idx + 1}:`, {
          name: p.name,
          sku: p.sku,
          code_description: p.code_description,
          unit_price: p.unit_price,
          discounted_price: p.discounted_price,
          discount_amount: p.discount_amount,
          discount_percent: p.discount_percent,
          quantity: p.quantity,
          vatRate: p.vatRate || p.vat_rate,
          category: p.category,
          total_amount: p.total_amount
        });
      });
      console.log('🔍 [KLIPPA RAW] ========================================');
      
      // ✅ USE KLIPPA'S DATA DIRECTLY - NO CALCULATIONS!
      // ✅ CRITICAL FIX: Map code_description to code_description field (NOT to code field)
      const rawProducts = (result.data.products || []).map((p: KlippaProduct) => {
        // 🔍 DEBUG: Log each product transformation
        const transformed = {
          name: p.name || '',
          description: p.name || '',
          code: p.sku || '',
          // ✅ FIX: Use sku as code_description fallback when code_description is empty
          // Klippa often returns the product code in 'sku' field, not 'code_description'
          code_description: p.code_description?.trim() || p.sku?.trim() || '',
          quantity: p.quantity || 0,
          quantity_unit: p.unit || 'U',
          unit: p.unit || '',
          // ✅ CRITICAL: Use Klippa's values DIRECTLY, no fallbacks that could cause calculations
          unit_price: p.unit_price || 0,
          discounted_price: p.discounted_price || 0,
          discount_amount: p.discount_amount || 0,
          discount_percent: p.discount_percent || 0,
          vat_rate: p.vatRate || p.vat_rate || 0,
          vatRate: p.vatRate || p.vat_rate || 0,
          total_price: p.total_amount || 0,
          lot_number: '',
          category: p.category || '',
          supplier_id: p.supplier_id || ''
        };
        
        console.log(`🔍 [TRANSFORM] "${p.name}":`, {
          code: `${p.sku} → ${transformed.code}`,
          code_description: `"${p.code_description}" → "${transformed.code_description}"`,
          unit_price: `${p.unit_price} → ${transformed.unit_price}`,
          discounted_price: `${p.discounted_price} → ${transformed.discounted_price}`,
          discount_amount: `${p.discount_amount} → ${transformed.discount_amount}`,
          discount_percent: `${p.discount_percent} → ${transformed.discount_percent}`,
        });
        
        return transformed;
      });

      const perfTotal = performance.now();
      console.log(`\n⏱️ [OCR PERFORMANCE BREAKDOWN]`);
      console.log(`   Preprocessing: ${(perfPreprocess - perfStart).toFixed(0)}ms`);
      console.log(`   Compression: ${(perfCompress - perfPreprocess).toFixed(0)}ms`);
      console.log(`   Base64: ${(perfBase64 - perfCompress).toFixed(0)}ms`);
      console.log(`   Edge Function: ${(perfEdgeFunction - perfBase64).toFixed(0)}ms`);
      console.log(`   Total OCR: ${(perfTotal - perfStart).toFixed(0)}ms`);

      // ✅ SPLIT MERGED PRODUCTS: Klippa sometimes merges two adjacent invoice lines into one
      // entry with a combined name (e.g. "PROD A PROD B") and two space-separated codes
      // (e.g. code_description = "4165001 3536013"). We detect this and split them apart.
      type RawProduct = typeof rawProducts[0];
      const splitProducts: RawProduct[] = [];
      for (const p of rawProducts) {
        const codes = (p.code_description || '').trim().split(/\s+/).filter(Boolean);
        if (codes.length >= 2) {
          console.log(`🔀 [SPLIT] Product "${p.name}" has ${codes.length} codes: [${codes.join(', ')}] — attempting split`);
          const words = p.name.trim().split(/\s+/);
          const half = Math.ceil(words.length / 2);
          const nameA = words.slice(0, half).join(' ');
          const nameB = words.slice(half).join(' ');
          // Only split if both halves are non-trivial (at least 2 words each)
          if (nameA.split(/\s+/).length >= 2 && nameB.split(/\s+/).length >= 2) {
            console.log(`✅ [SPLIT] Splitting into: "${nameA}" (${codes[0]}) and "${nameB}" (${codes[1]})`);
            splitProducts.push({ ...p, name: nameA, description: nameA, code_description: codes[0] });
            splitProducts.push({ ...p, name: nameB, description: nameB, code_description: codes[1] });
          } else {
            // Can't split cleanly — keep only the first code to avoid showing multiple codes
            console.log(`⚠️ [SPLIT] Cannot split name cleanly, keeping first code only: ${codes[0]}`);
            splitProducts.push({ ...p, code_description: codes[0] });
          }
        } else {
          splitProducts.push(p);
        }
      }

      // ✅ Client-side safety filter: remove notes/comments that slipped through edge function
      const filteredProducts = splitProducts.filter((p: { name: string; unit_price: number; discounted_price: number; quantity: number }) => {
        const name = (p.name || '').trim();
        
        // Rule A (PRIORITY): Known non-product patterns - check BEFORE price/quantity
        const nonProductPatterns = [
          /^tel[.\s:]/i,                    // Phone numbers
          /^\+?\d[\d\s\-.]{7,}/,           // Raw phone numbers
          /^ojo[,\s:!]/i,                    // Notes: "OJO, EL LOCAL..."
          /\bojo\b/i,                        // Any "OJO" anywhere
          /^nota[:\s]/i,                     // Notes
          /^aviso[:\s]/i,                    // Notices
          /^cerrado/i,                       // "CERRADO" (closed)
          /\bcerrado\b/i,                    // "cerrado" anywhere
          /^total\b/i,                       // Total lines
          /^subtotal\b/i,                    // Subtotal lines
          /^iva\b/i,                         // VAT lines
          /^gracias/i,                       // Thank you message
          /\bllamar\b/i,                     // "llamar" (call) - delivery notes
          /\bhay\s+que\b/i,                  // "hay que" (must) - instructions
          /\batencion\b/i,                   // "atencion" - attention notes
          /\batenci[oó]n\b/i,               // "atención" - attention notes
          /\bel\s+local\b/i,                // "el local" - location notes
          /\best[aá]\s+cerrad/i,            // "está cerrado" - closed notes
        ];
        for (const pattern of nonProductPatterns) {
          if (pattern.test(name)) {
            console.log(`🚫 [CLIENT FILTER] Filtered "${name}" - matches non-product pattern: ${pattern}`);
            return false;
          }
        }
        
        // Rule B: Long text (>60 chars) with many words (>=6) and no unit indicators → likely a note
        if (name.length > 60) {
          const wordCount = name.split(/\s+/).length;
          const hasUnit = /\((UN|KG|LT|PZ|CF|BT|CT|GR|ML|CL|SC|PK)\)/i.test(name) || /\d+[.,]?\d*\s*(kg|g|gr|lt|l|ml|cl|pz|un|cf|bt|ct)\b/i.test(name);
          if (wordCount >= 6 && !hasUnit) {
            console.log(`🚫 [CLIENT FILTER] Filtered "${name}" - long text (${name.length} chars, ${wordCount} words), likely a note`);
            return false;
          }
        }
        
        // Rule C: Known note/comment patterns
        const notePatterns = [
          /\bautorizad[oa]\b/i,
          /\breparto\b.*\bautorizad/i,
          /\bobservaci[oó]n/i,
          /\bcomentario/i,
          /\bruta[s]?\s+de\s+la/i,
          /\ba\s+la\s+(ida|vuelta)\b/i,
          /\bpor\s+favor\b/i,
          /\besta\s+factura\b/i,
        ];
        for (const pattern of notePatterns) {
          if (pattern.test(name)) {
            console.log(`🚫 [CLIENT FILTER] Filtered "${name}" - matches note pattern: ${pattern}`);
            return false;
          }
        }
        return true;
      });
      
      console.log(`📦 [OCR] Extracted ${rawProducts.length} raw → ${splitProducts.length} after split → ${filteredProducts.length} after client filter (NO deduplication in OCR layer)`);
      
      return {
        success: true,
        data: {
          products: filteredProducts,
          supplier: result.data.supplier || {},
          supplier_candidates: Array.isArray(result.data.supplier_candidates) ? result.data.supplier_candidates as string[] : [],
          raw_text_hint: typeof result.data.raw_text_hint === 'string' ? result.data.raw_text_hint : '',
          invoice: {
            invoice_number: result.data.invoice_number,
            date: result.data.date,
            total_amount: result.data.total_amount,
            currency: result.data.currency
          },
          processing_time: result.data.processing_time,
          preprocessing_stats: {
            improvements: preprocessingResult.improvements,
            processingTime: preprocessingResult.processingTime
          },
          compression_stats: {
            originalSize: compressionResult.originalSize,
            compressedSize: compressionResult.compressedSize,
            compressionRatio: compressionResult.compressionRatio
          }
        }
      };
    }
    
    throw new OcrError('unreadable', 'No data extracted from OCR');
    
  } catch (error) {
    console.error('❌ [OCR] Error:', error);
    throw classifyOcrFailure(error);
  }
}

async function extractDataFromImageBase64(imageBase64: string, userId?: string): Promise<{ success: boolean; data?: { products: KlippaProduct[]; supplier?: Record<string, unknown>; supplier_candidates?: string[]; raw_text_hint?: string; invoice_number?: string; date?: string; total_amount?: number; currency?: string; processing_time?: number } }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OCR_REQUEST_TIMEOUT_MS);

  try {
    const { data: { session } } = await supabase.auth.getSession()
    const accessToken = session?.access_token
    if (!accessToken) {
      throw new OcrError('api', 'Authentication required for OCR')
    }
    
    const payload = {
      imageBase64: imageBase64,
      userId: userId || session?.user?.id
    }

    const response = await fetch(EDGE_FUNCTION_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
        'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY || ''
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new OcrError('api', `Edge Function failed: ${response.status} - ${errorText}`)
    }

    const result = await response.json()
    
    // 🔍 DEBUG: Log the raw response from Klippa Edge Function
    console.log('🔍 [EDGE FUNCTION] Raw response from Klippa:', {
      success: result.success,
      productsCount: result.data?.products?.length || 0,
      totalAmount: result.data?.total_amount,
      supplier: result.data?.supplier,
      firstProduct: result.data?.products?.[0]
    });

    if (!result?.success) {
      throw new OcrError('unreadable', result?.error || 'OCR service could not read the invoice');
    }
    
    return result;

  } catch (error) {
    console.error('❌ [OCR] Edge Function failed:', error);
    throw classifyOcrFailure(error);
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function extractInvoiceData(file: File): Promise<InvoiceDataExtracted> {
  try {
    const result = await extractDataFromImage(file, 'invoice');
    
    if (result.success && result.data) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawItems = (result.data.products || []).map((product: any) => ({
        name: product.name || '',
        quantity: product.quantity || 0,
        price: product.discounted_price || product.unit_price || 0,
        unit_price: product.unit_price || 0,
        discounted_price: product.discounted_price || 0,
        discount_amount: product.discount_amount || 0,
        discount_percent: product.discount_percent || 0,
        unit: product.unit || product.quantity_unit || '',
        vatRate: product.vatRate || product.vat_rate || 0,
        sku: product.code || product.sku || '',
        code_description: product.code_description || product.code || product.sku || '',
      }));

      return {
        success: true,
        supplier: result.data.supplier as { name: string; phone?: string; mobile?: string; email?: string; address?: string },
        supplier_candidates: result.data.supplier_candidates || [],
        raw_text_hint: result.data.raw_text_hint || '',
        items: rawItems,
        totalAmount: result.data.invoice?.total_amount as number || 0
      };
    }
    
    throw new OcrError('unreadable', 'No data extracted');
  } catch (error) {
    console.error('❌ [OCR] extractInvoiceData failed:', error);
    throw classifyOcrFailure(error);
  }
}

export async function extractInvoiceItems(file: File): Promise<ExtractedInvoiceItem[]> {
  try {
    const result = await extractInvoiceData(file);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return result.items.map((item: any) => ({
      name: item.name,
      quantity: item.quantity,
      price: item.price,
      unit_price: item.unit_price || 0,
      discounted_price: item.discounted_price || 0,
      discount_amount: item.discount_amount || 0,
      discount_percent: item.discount_percent || 0,
      unit: item.unit,
      vatRate: item.vatRate,
      sku: item.sku || '',
      code_description: item.code_description || item.sku || '',
    }));
  } catch (error) {
    console.error('❌ [OCR] extractInvoiceItems failed:', error);
    throw classifyOcrFailure(error);
  }
}

export function extractQuantityAndUnit(text: string): { quantity: number; unit: string } {
  return { quantity: 1, unit: '' };
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    
    reader.onload = (e) => {
      img.src = e.target?.result as string;
    };
    
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Failed to get canvas context'));
        return;
      }
      
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Failed to convert image to JPG'));
          return;
        }
        
        const blobReader = new FileReader();
        blobReader.onload = () => {
          const base64 = (blobReader.result as string).split(',')[1];
          resolve(base64);
        };
        blobReader.onerror = reject;
        blobReader.readAsDataURL(blob);
      }, 'image/jpeg', 0.95);
    };
    
    img.onerror = reject;
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function formatCurrency(amount: number, currency: string = 'EUR'): string {
  const config = SUPPORTED_CURRENCIES[currency as keyof typeof SUPPORTED_CURRENCIES] || SUPPORTED_CURRENCIES.EUR
  const formatted = amount.toFixed(config.decimals)
  
  return config.position === 'before' 
    ? `${config.symbol}${formatted}`
    : `${formatted} ${config.symbol}`
}

export { SUPPORTED_CURRENCIES }