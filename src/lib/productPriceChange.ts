import type { Product, Settings } from '@/types';

export const PRICE_EQUALITY_TOLERANCE = 0.001;
export const DEFAULT_PRICE_CHANGE_THRESHOLD = 10;
export const ANOMALOUS_PRICE_CHANGE_PCT = 50;
export const DASHBOARD_PRICE_CHANGE_DAYS = 30;
export const DISCOUNT_EXPLAINED_PERCENT_TOLERANCE = 1.5;
export const DISCOUNT_EXPLAINED_PRICE_TOLERANCE = 0.03;

export interface PriceHistoryEntry {
  price: number;
  date: string;
  reason?: string;
}

export interface ProductPriceChange {
  previousPrice: number;
  currentPrice: number;
  changePercent: number;
  isIncrease: boolean;
  isDecrease: boolean;
  isAnomalous: boolean;
}

export function toFiniteNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(n) ? n : null;
}

export function pricesEqual(left: unknown, right: unknown, tolerance = PRICE_EQUALITY_TOLERANCE): boolean {
  const a = toFiniteNumber(left);
  const b = toFiniteNumber(right);
  if (a === null || b === null) return false;
  return Math.abs(a - b) <= tolerance;
}

export function getPriceChangeThreshold(settings?: Settings | null): number {
  const raw = settings?.notifications?.price_change_threshold;
  const n = toFiniteNumber(raw);
  if (n === null || n < 0) return DEFAULT_PRICE_CHANGE_THRESHOLD;
  return n;
}

export function getProductPriceHistory(product: Product | Partial<Product>): PriceHistoryEntry[] {
  const p = product as Product & { priceHistory?: PriceHistoryEntry[]; price_history?: PriceHistoryEntry[] };
  const history = p.priceHistory || p.price_history || [];
  return Array.isArray(history) ? history.filter((entry) => toFiniteNumber(entry?.price) !== null) : [];
}

export function getProductDiscountPercent(product: Product | Partial<Product>): number {
  const p = product as Product;
  for (const value of [p.discount_percent, p.discountPercent, p.discount]) {
    const n = toFiniteNumber(value);
    if (n !== null && n > 0) return n;
  }
  return 0;
}

/**
 * A drop is explained by the invoice discount when the new price matches
 * previousPrice * (1 - discountPercent/100) within rounding tolerance.
 * Price increases are never explained by a discount.
 */
export function isPriceDropExplainedByDiscount(
  previousPrice: number,
  currentPrice: number,
  changePercent: number,
  discountPercent: number
): boolean {
  if (!(discountPercent > 0) || !(currentPrice < previousPrice) || !(previousPrice > 0)) {
    return false;
  }
  const expectedPrice = previousPrice * (1 - discountPercent / 100);
  const percentMatch =
    Math.abs(changePercent + discountPercent) <= DISCOUNT_EXPLAINED_PERCENT_TOLERANCE;
  const priceMatch = Math.abs(expectedPrice - currentPrice) <= DISCOUNT_EXPLAINED_PRICE_TOLERANCE;
  return percentMatch || priceMatch;
}

function changeFromPair(
  previousPrice: number,
  currentPrice: number,
  discountPercent = 0
): ProductPriceChange | null {
  if (!(previousPrice > 0) || !Number.isFinite(currentPrice)) return null;
  if (pricesEqual(previousPrice, currentPrice)) return null;
  const changePercent = ((currentPrice - previousPrice) / previousPrice) * 100;
  const isLargeSwing = Math.abs(changePercent) >= ANOMALOUS_PRICE_CHANGE_PCT;
  const explainedByDiscount = isPriceDropExplainedByDiscount(
    previousPrice,
    currentPrice,
    changePercent,
    discountPercent
  );
  return {
    previousPrice,
    currentPrice,
    changePercent,
    isIncrease: changePercent > 0,
    isDecrease: changePercent < 0,
    isAnomalous: isLargeSwing && !explainedByDiscount,
  };
}

/**
 * Derive a price change from persisted previous_price vs price, honoring
 * price_history when it is present (in-session invoice updates).
 */
export function getProductPriceChange(
  product: Product | Partial<Product>,
  thresholdPercent = 0
): ProductPriceChange | null {
  const currentPrice = toFiniteNumber(product.price);
  if (currentPrice === null) return null;

  const previousPrice = toFiniteNumber(product.previous_price);
  const discountPercent = getProductDiscountPercent(product);
  let change: ProductPriceChange | null = null;

  if (previousPrice !== null && previousPrice > 0) {
    change = changeFromPair(previousPrice, currentPrice, discountPercent);
  }

  if (!change) {
    const history = getProductPriceHistory(product);
    if (history.length >= 2) {
      const sorted = [...history].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      const latest = toFiniteNumber(sorted[0]?.price);
      const prior = toFiniteNumber(sorted[1]?.price);
      if (latest !== null && prior !== null) {
        change = changeFromPair(prior, latest, discountPercent);
      }
    }
  }

  if (!change) return null;
  if (thresholdPercent > 0 && Math.abs(change.changePercent) < thresholdPercent) {
    return null;
  }
  return change;
}

export function isAnomalousPriceChange(product: Product | Partial<Product>): boolean {
  const change = getProductPriceChange(product, 0);
  return Boolean(change?.isAnomalous);
}

export function isRecentPriceChange(
  product: Product | Partial<Product>,
  days = DASHBOARD_PRICE_CHANGE_DAYS,
  now = Date.now()
): boolean {
  const stamp = product.last_price_change || product.updated_at || product.created_at;
  if (!stamp) return true;
  const ts = new Date(stamp).getTime();
  if (!Number.isFinite(ts)) return true;
  const daysSince = Math.floor((now - ts) / (1000 * 60 * 60 * 24));
  return daysSince <= days;
}

export function summarizeDashboardPriceChanges(
  products: Array<Product | Partial<Product>>,
  options?: { thresholdPercent?: number; days?: number; now?: number }
): { increases: number; decreases: number; recent: number } {
  const thresholdPercent = options?.thresholdPercent ?? 0;
  const days = options?.days ?? DASHBOARD_PRICE_CHANGE_DAYS;
  const now = options?.now ?? Date.now();

  let increases = 0;
  let decreases = 0;
  let recent = 0;

  for (const product of products) {
    const change = getProductPriceChange(product, thresholdPercent);
    if (!change) continue;
    if (!isRecentPriceChange(product, days, now)) continue;
    recent += 1;
    if (change.isIncrease) increases += 1;
    if (change.isDecrease) decreases += 1;
  }

  return { increases, decreases, recent };
}

export function buildManualProductEditUpdates(
  currentProduct: Product,
  editingProduct: Partial<Product>
): Partial<Product> {
  const parsedPrice = toFiniteNumber(editingProduct.price) ?? 0;
  const currentPrice = toFiniteNumber(currentProduct.price) ?? 0;
  const previousPrice = toFiniteNumber(currentProduct.previous_price);
  const priceChanged = !pricesEqual(currentPrice, parsedPrice);

  const updates: Partial<Product> = {
    name: editingProduct.name,
    price: parsedPrice,
    unit: editingProduct.unit,
    supplier_id: editingProduct.supplier_id,
    notes: editingProduct.notes,
    code_description: editingProduct.code_description,
    updated_at: new Date().toISOString(),
    discount_percent: currentProduct.discount_percent ?? 0,
    discounted_price: currentProduct.discounted_price,
    unit_price: currentProduct.unit_price,
    discount_amount: currentProduct.discount_amount ?? 0,
  };

  if (priceChanged) {
    updates.previous_price = currentPrice;
    updates.original_price = currentPrice;
    updates.last_price_change = updates.updated_at;
    updates.unit_price = parsedPrice;
    if (
      currentProduct.discount_percent &&
      currentProduct.discount_percent > 0 &&
      currentProduct.discounted_price &&
      currentProduct.unit_price
    ) {
      const ratio = currentProduct.unit_price > 0 ? parsedPrice / currentPrice : 1;
      updates.unit_price = Math.round(currentProduct.unit_price * (Number.isFinite(ratio) ? ratio : 1) * 100) / 100;
      updates.discounted_price = parsedPrice;
    } else {
      updates.discounted_price = parsedPrice;
    }
    const baseline = currentPrice > 0 ? currentPrice : previousPrice;
    updates.price_difference =
      baseline && baseline > 0
        ? Math.round(((parsedPrice - baseline) / baseline) * 10000) / 100
        : 0;
  } else if (previousPrice !== null && pricesEqual(parsedPrice, previousPrice)) {
    updates.price_difference = 0;
  } else if (previousPrice === null || pricesEqual(parsedPrice, currentPrice)) {
    if (previousPrice !== null && pricesEqual(currentPrice, previousPrice)) {
      updates.price_difference = 0;
    }
  }

  return updates;
}
