/**
 * Pure helpers that compare a newly scanned invoice against saved product prices.
 * Used by the post-scan summary card; this module never talks to storage or OCR.
 */

export const PRICE_HIKE_MIN_ABS = 0.01;
export const PRICE_HIKE_MIN_PCT = 0.5;
export const TOP_INCREASES_LIMIT = 3;

export type PriceComparisonStatus = 'hikes' | 'baseline' | 'stable';

export interface ExtractedInvoicePriceItem {
  name: string;
  unitPrice?: number;
  discounted_price?: number;
  unit_price?: number;
  price?: number;
  quantity?: number;
}

export interface SavedProductPrice {
  id?: string;
  name: string;
  price?: number;
  unit_price?: number;
  discounted_price?: number;
  supplier_id?: string;
  supplierName?: string;
}

export interface PriceIncreaseItem {
  name: string;
  previousUnitPrice: number;
  newUnitPrice: number;
  deltaPerUnit: number;
  pctIncrease: number;
  quantity: number;
  extraCostOnOrder: number;
}

export interface InvoicePriceComparison {
  status: PriceComparisonStatus;
  matchedCount: number;
  increasedCount: number;
  decreasedCount: number;
  totalExtraCostOnOrder: number;
  totalSavingsOnOrder: number;
  topIncreases: PriceIncreaseItem[];
  increases: PriceIncreaseItem[];
}

export interface CompareInvoicePricesInput {
  extractedItems: ExtractedInvoicePriceItem[];
  savedProducts: SavedProductPrice[];
  supplierId?: string | null;
  supplierName?: string | null;
}

export function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function normalizeMatchKey(value: string | null | undefined): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function getLastKnownUnitPrice(product: SavedProductPrice): number {
  const candidates = [product.discounted_price, product.unit_price, product.price];
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return 0;
}

export function getExtractedUnitPrice(item: ExtractedInvoicePriceItem): number {
  const candidates = [item.unitPrice, item.discounted_price, item.unit_price, item.price];
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return 0;
}

export function getItemQuantity(quantity: number | undefined): number {
  if (typeof quantity === 'number' && Number.isFinite(quantity) && quantity > 0) {
    return quantity;
  }
  return 1;
}

export function isSignificantPriceIncrease(previousUnitPrice: number, newUnitPrice: number): boolean {
  if (!(previousUnitPrice > 0) || !(newUnitPrice > previousUnitPrice)) {
    return false;
  }
  const delta = newUnitPrice - previousUnitPrice;
  if (delta < PRICE_HIKE_MIN_ABS) {
    return false;
  }
  const pctIncrease = (delta / previousUnitPrice) * 100;
  return pctIncrease >= PRICE_HIKE_MIN_PCT;
}

export function isSignificantPriceDecrease(previousUnitPrice: number, newUnitPrice: number): boolean {
  if (!(previousUnitPrice > 0) || !(newUnitPrice > 0) || !(newUnitPrice < previousUnitPrice)) {
    return false;
  }
  const delta = previousUnitPrice - newUnitPrice;
  if (delta < PRICE_HIKE_MIN_ABS) {
    return false;
  }
  const pctDecrease = (delta / previousUnitPrice) * 100;
  return pctDecrease >= PRICE_HIKE_MIN_PCT;
}

function namesMatch(left: string, right: string): boolean {
  const a = normalizeMatchKey(left);
  const b = normalizeMatchKey(right);
  return Boolean(a) && a === b;
}

function suppliersMatch(
  product: SavedProductPrice,
  supplierId?: string | null,
  supplierName?: string | null
): boolean {
  if (supplierId && product.supplier_id && product.supplier_id === supplierId) {
    return true;
  }
  if (supplierName && product.supplierName && namesMatch(product.supplierName, supplierName)) {
    return true;
  }
  return false;
}

export function findMatchingSavedProduct(
  itemName: string,
  savedProducts: SavedProductPrice[],
  supplierId?: string | null,
  supplierName?: string | null
): SavedProductPrice | null {
  const withHistory = savedProducts.filter((product) => getLastKnownUnitPrice(product) > 0);
  const named = withHistory.filter((product) => namesMatch(product.name, itemName));
  if (named.length === 0) {
    return null;
  }

  const supplierAvailable = Boolean(supplierId || supplierName);
  if (supplierAvailable) {
    const sameSupplier = named.find((product) => suppliersMatch(product, supplierId, supplierName));
    if (sameSupplier) {
      return sameSupplier;
    }
  }

  // Supplier missing or different: fall back to the normalized product name.
  return named[0] ?? null;
}

export function compareInvoicePrices(input: CompareInvoicePricesInput): InvoicePriceComparison {
  const increases: PriceIncreaseItem[] = [];
  let matchedCount = 0;
  let decreasedCount = 0;
  let totalSavingsOnOrder = 0;

  for (const item of input.extractedItems) {
    const newUnitPrice = getExtractedUnitPrice(item);
    if (!(newUnitPrice > 0) || !item.name?.trim()) {
      continue;
    }

    const matched = findMatchingSavedProduct(
      item.name,
      input.savedProducts,
      input.supplierId,
      input.supplierName
    );
    if (!matched) {
      continue;
    }

    const previousUnitPrice = getLastKnownUnitPrice(matched);
    if (!(previousUnitPrice > 0)) {
      continue;
    }

    matchedCount += 1;
    const quantity = getItemQuantity(item.quantity);

    if (isSignificantPriceIncrease(previousUnitPrice, newUnitPrice)) {
      const deltaPerUnit = newUnitPrice - previousUnitPrice;
      const pctIncrease = (deltaPerUnit / previousUnitPrice) * 100;
      increases.push({
        name: item.name,
        previousUnitPrice: roundMoney(previousUnitPrice),
        newUnitPrice: roundMoney(newUnitPrice),
        deltaPerUnit: roundMoney(deltaPerUnit),
        pctIncrease,
        quantity,
        extraCostOnOrder: roundMoney(deltaPerUnit * quantity),
      });
      continue;
    }

    if (isSignificantPriceDecrease(previousUnitPrice, newUnitPrice)) {
      decreasedCount += 1;
      totalSavingsOnOrder += (previousUnitPrice - newUnitPrice) * quantity;
    }
  }

  increases.sort((a, b) => b.extraCostOnOrder - a.extraCostOnOrder);

  const increasedCount = increases.length;
  const totalExtraCostOnOrder = roundMoney(
    increases.reduce((sum, item) => sum + item.extraCostOnOrder, 0)
  );

  let status: PriceComparisonStatus = 'stable';
  if (matchedCount === 0) {
    status = 'baseline';
  } else if (increasedCount > 0) {
    status = 'hikes';
  }

  return {
    status,
    matchedCount,
    increasedCount,
    decreasedCount,
    totalExtraCostOnOrder,
    totalSavingsOnOrder: roundMoney(totalSavingsOnOrder),
    topIncreases: increases.slice(0, TOP_INCREASES_LIMIT),
    increases,
  };
}
