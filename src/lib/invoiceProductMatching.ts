import { normalizeMatchKey } from '@/lib/invoicePriceComparison';
import type { Product } from '@/types';

export interface InvoiceMatchItem {
  name: string;
  code_description?: string;
  discounted_price?: number;
  unit_price?: number;
  price?: number;
}

export function getInvoiceLinePrice(item: InvoiceMatchItem): number {
  const candidates = [item.discounted_price, item.unit_price, item.price];
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0.001) {
      return value;
    }
  }
  return 0;
}

export function namesAreCompatible(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = normalizeMatchKey(left);
  const b = normalizeMatchKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;

  const tokensA = a.split(' ').filter((token) => token.length > 2);
  const tokensB = b.split(' ').filter((token) => token.length > 2);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  const setB = new Set(tokensB);
  const overlap = tokensA.filter((token) => setB.has(token)).length;
  const minSize = Math.min(tokensA.length, tokensB.length);
  return overlap / minSize >= 0.6;
}

export function isNonProductInvoiceLine(item: InvoiceMatchItem): boolean {
  const price = getInvoiceLinePrice(item);
  if (!(price > 0.001)) return true;

  const name = normalizeMatchKey(item.name);
  if (!name) return true;
  if (/^(mercancia|merchandise|sconto|discount|abbuono|omaggio)\b/.test(name) && !(price > 0.001)) {
    return true;
  }
  return false;
}

export function dedupeInvoiceScanLines<T extends InvoiceMatchItem>(items: T[]): T[] {
  const seen = new Set<string>();
  const deduped: T[] = [];
  for (const item of items) {
    const key = `${normalizeMatchKey(item.name)}|${normalizeMatchKey(item.code_description || '')}|${getInvoiceLinePrice(item).toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  return deduped;
}

export function findExistingProductForInvoiceLine(
  extracted: InvoiceMatchItem,
  catalog: Product[],
  supplierId?: string | null
): Product | null {
  const extractedCode = extracted.code_description?.trim().toLowerCase() || '';

  if (extractedCode && supplierId) {
    const byCode = catalog.find((product) => {
      const productCode = product.code_description?.trim().toLowerCase();
      return (
        Boolean(productCode) &&
        productCode === extractedCode &&
        product.supplier_id === supplierId &&
        namesAreCompatible(product.name, extracted.name)
      );
    });
    if (byCode) return byCode;
  }

  const extractedName = normalizeMatchKey(extracted.name);
  if (!extractedName) return null;

  if (supplierId) {
    const byNameAndSupplier = catalog.find(
      (product) =>
        product.supplier_id === supplierId && namesAreCompatible(product.name, extracted.name)
    );
    if (byNameAndSupplier) return byNameAndSupplier;
    return null;
  }

  return catalog.find((product) => namesAreCompatible(product.name, extracted.name)) ?? null;
}

export function dedupeCatalogProducts<T extends { id?: string; name?: string; supplier_id?: string; updated_at?: string; created_at?: string }>(
  products: T[]
): T[] {
  const seen = new Map<string, T>();
  for (const product of products) {
    const normalizedName = normalizeMatchKey(product.name);
    const key = normalizedName
      ? `name:${normalizedName}:${product.supplier_id || ''}`
      : `id:${product.id || ''}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, product);
      continue;
    }
    const existingDate = new Date(existing.updated_at || existing.created_at || 0).getTime();
    const currentDate = new Date(product.updated_at || product.created_at || 0).getTime();
    if (currentDate > existingDate) {
      seen.set(key, product);
    }
  }
  return Array.from(seen.values());
}

export function productMatchesSearch(
  product: { name?: string; notes?: string; code_description?: string },
  supplierName: string | undefined,
  query: string
): boolean {
  const needle = normalizeMatchKey(query);
  if (!needle) return true;
  const haystacks = [
    product.name,
    supplierName,
    product.code_description,
    product.notes,
  ];
  return haystacks.some((value) => normalizeMatchKey(value).includes(needle));
}
