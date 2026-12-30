import { supabase } from './supabase';
import type { Product, Supplier } from '@/types';
import { filterProductsForCurrentPlan } from './planVisibility';

export interface PriceComparisonResult {
  product_id: string;
  product_name: string;
  ean_code?: string;
  suppliers: Array<{
    supplier_id: string;
    supplier_name: string;
    price: number;
    last_updated: string;
    is_available: boolean;
    is_whitelisted: boolean;
  }>;
  best_price: number;
  worst_price: number;
  price_difference: number;
  potential_savings: number;
}

export interface SupplierRecommendation {
  product_id: string;
  product_name: string;
  current_supplier: string;
  current_price: number;
  recommended_supplier: string;
  recommended_price: number;
  savings: number;
  savings_percent: number;
}

export interface SupplierComparisonSummary {
  supplier_name: string;
  product_count: number;
  average_price: number;
  total_value: number;
  is_whitelisted: boolean;
}

export interface CatalogSupplier {
  id: string;
  name: string;
  is_whitelisted?: boolean;
}

const UNKNOWN_SUPPLIER = 'Unknown supplier';

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function supplierLookup(suppliers: CatalogSupplier[]) {
  const names = new Map<string, string>();
  const whitelist = new Set<string>();

  suppliers.forEach((supplier) => {
    names.set(supplier.id, supplier.name);
    if (supplier.is_whitelisted) {
      whitelist.add(supplier.id);
    }
  });

  return { names, whitelist };
}

function latestProductPerSupplier(group: Product[]): Product[] {
  const bySupplier = new Map<string, Product>();

  group.forEach((product) => {
    const supplierId = product.supplier_id || '';
    const existing = bySupplier.get(supplierId);
    if (!existing) {
      bySupplier.set(supplierId, product);
      return;
    }

    const existingTime = new Date(existing.updated_at || existing.created_at || 0).getTime();
    const nextTime = new Date(product.updated_at || product.created_at || 0).getTime();
    if (nextTime >= existingTime) {
      bySupplier.set(supplierId, product);
    }
  });

  return Array.from(bySupplier.values());
}

export function buildPriceComparisons(
  products: Product[],
  suppliers: CatalogSupplier[],
  minDifferencePercent: number = 5,
  limit: number = 50,
  unknownSupplierName: string = UNKNOWN_SUPPLIER
): PriceComparisonResult[] {
  if (!products.length) return [];

  const { names, whitelist } = supplierLookup(suppliers);
  const productGroups = new Map<string, Product[]>();

  products.forEach((product) => {
    const key = product.name.toLowerCase().trim();
    if (!key) return;
    const group = productGroups.get(key) || [];
    group.push(product);
    productGroups.set(key, group);
  });

  const comparisons: PriceComparisonResult[] = [];

  for (const group of productGroups.values()) {
    const uniqueSupplierProducts = latestProductPerSupplier(group);
    if (uniqueSupplierProducts.length < 2) continue;

    const supplierPrices = uniqueSupplierProducts.map((product) => ({
      supplier_id: product.supplier_id || '',
      supplier_name: names.get(product.supplier_id) || unknownSupplierName,
      price: toNumber(product.price),
      last_updated: product.updated_at || product.created_at,
      is_available: true,
      is_whitelisted: whitelist.has(product.supplier_id),
    }));

    const prices = supplierPrices.map((entry) => entry.price);
    const bestPrice = Math.min(...prices);
    const worstPrice = Math.max(...prices);
    const priceDiff = worstPrice - bestPrice;
    const diffPercent = bestPrice > 0 ? (priceDiff / bestPrice) * 100 : 0;

    if (diffPercent >= minDifferencePercent) {
      comparisons.push({
        product_id: uniqueSupplierProducts[0].id,
        product_name: uniqueSupplierProducts[0].name,
        ean_code: uniqueSupplierProducts[0].ean_code,
        suppliers: supplierPrices,
        best_price: bestPrice,
        worst_price: worstPrice,
        price_difference: priceDiff,
        potential_savings: priceDiff,
      });
    }
  }

  comparisons.sort((a, b) => b.potential_savings - a.potential_savings);
  return comparisons.slice(0, limit);
}

export function buildSupplierRecommendations(
  comparisons: PriceComparisonResult[],
  minSavingsPercent: number = 10,
  limit: number = 20
): SupplierRecommendation[] {
  const recommendations: SupplierRecommendation[] = [];

  for (const comparison of comparisons) {
    const currentSupplier = comparison.suppliers.find((supplier) => supplier.price === comparison.worst_price);
    const recommendedSupplier = comparison.suppliers.find((supplier) => supplier.price === comparison.best_price);

    if (!currentSupplier || !recommendedSupplier) continue;
    if (currentSupplier.supplier_id === recommendedSupplier.supplier_id) continue;

    const savings = currentSupplier.price - recommendedSupplier.price;
    const savingsPercent = currentSupplier.price > 0 ? (savings / currentSupplier.price) * 100 : 0;

    if (savingsPercent >= minSavingsPercent) {
      recommendations.push({
        product_id: comparison.product_id,
        product_name: comparison.product_name,
        current_supplier: currentSupplier.supplier_name,
        current_price: currentSupplier.price,
        recommended_supplier: recommendedSupplier.supplier_name,
        recommended_price: recommendedSupplier.price,
        savings,
        savings_percent: savingsPercent,
      });
    }
  }

  recommendations.sort((a, b) => b.savings - a.savings);
  return recommendations.slice(0, limit);
}

export function buildSupplierComparison(
  products: Product[],
  suppliers: CatalogSupplier[],
  unknownSupplierName: string = UNKNOWN_SUPPLIER
): SupplierComparisonSummary[] {
  if (!products.length) return [];

  const suppliersMap = new Map<string, { name: string; is_whitelisted: boolean }>();
  suppliers.forEach((supplier) => {
    suppliersMap.set(supplier.id, {
      name: supplier.name,
      is_whitelisted: Boolean(supplier.is_whitelisted),
    });
  });

  const supplierMap = new Map<string, { prices: number[]; count: number; supplier_id: string }>();

  products.forEach((product) => {
    const supplierInfo = suppliersMap.get(product.supplier_id);
    const supplierName = supplierInfo?.name || unknownSupplierName;

    if (!supplierMap.has(supplierName)) {
      supplierMap.set(supplierName, { prices: [], count: 0, supplier_id: product.supplier_id });
    }

    const data = supplierMap.get(supplierName)!;
    data.prices.push(toNumber(product.price));
    data.count++;
  });

  const comparison = Array.from(supplierMap.entries()).map(([name, data]) => {
    const totalValue = data.prices.reduce((sum, price) => sum + price, 0);
    const supplierInfo = suppliersMap.get(data.supplier_id);

    return {
      supplier_name: name,
      product_count: data.count,
      average_price: data.count > 0 ? totalValue / data.count : 0,
      total_value: totalValue,
      is_whitelisted: supplierInfo?.is_whitelisted || false,
    };
  });

  comparison.sort((a, b) => b.total_value - a.total_value);
  return comparison;
}

export function calculateSavingsFromRecommendations(recommendations: SupplierRecommendation[]) {
  const totalSavings = recommendations.reduce((sum, recommendation) => sum + recommendation.savings, 0);
  return {
    total_savings: totalSavings,
    savings_by_switching: totalSavings,
    number_of_products: recommendations.length,
  };
}

export interface SavedProductPair {
  product_id_1: string;
  product_id_2: string;
}

export interface ComparisonCardSummary {
  compared_products: number;
  total_savings: number;
  number_of_products: number;
}

function productTimestamp(product: Product): number {
  return new Date(product.updated_at || product.created_at || 0).getTime();
}

function normalizedProductName(name: string | undefined): string {
  return (name || '').toLowerCase().trim();
}

export function latestCatalogProduct(productId: string, products: Product[]): Product | undefined {
  const match = products.find((product) => product.id === productId);
  if (!match) return undefined;

  const matchName = normalizedProductName(match.name);
  const candidates = products.filter((product) => {
    if (product.id === productId) return true;
    return (
      Boolean(match.supplier_id) &&
      product.supplier_id === match.supplier_id &&
      normalizedProductName(product.name) === matchName
    );
  });

  return candidates.reduce((latest, product) =>
    productTimestamp(product) >= productTimestamp(latest) ? product : latest
  );
}

function pairKey(productId1: string, productId2: string): string {
  return [productId1, productId2].sort().join(':');
}

export function savedPairPriceDifference(product1: Product, product2: Product): {
  best_price: number;
  worst_price: number;
  difference: number;
  difference_percent: number;
} {
  const price1 = toNumber(product1.price);
  const price2 = toNumber(product2.price);
  const bestPrice = Math.min(price1, price2);
  const worstPrice = Math.max(price1, price2);
  const difference = worstPrice - bestPrice;
  return {
    best_price: bestPrice,
    worst_price: worstPrice,
    difference,
    difference_percent: priceDifferencePercent(bestPrice, worstPrice),
  };
}

export function buildComparisonCardSummary(
  products: Product[],
  suppliers: CatalogSupplier[],
  savedPairs: SavedProductPair[],
  minDifferencePercent: number = 5,
  unknownSupplierName: string = UNKNOWN_SUPPLIER
): ComparisonCardSummary {
  const exactComparisons = buildPriceComparisons(
    products,
    suppliers,
    minDifferencePercent,
    Number.MAX_SAFE_INTEGER,
    unknownSupplierName
  );
  const exactRecommendations = buildSupplierRecommendations(
    buildPriceComparisons(products, suppliers, minDifferencePercent, 100, unknownSupplierName),
    minDifferencePercent,
    100
  );
  const exactSavings = calculateSavingsFromRecommendations(exactRecommendations);
  const exactNames = new Set(exactComparisons.map((comparison) => normalizedProductName(comparison.product_name)));

  let extraCompared = 0;
  let extraSavings = 0;
  const seenPairs = new Set<string>();

  savedPairs.forEach((pair) => {
    const product1 = latestCatalogProduct(pair.product_id_1, products);
    const product2 = latestCatalogProduct(pair.product_id_2, products);
    if (!product1 || !product2) return;

    const key = pairKey(product1.id, product2.id);
    if (seenPairs.has(key)) return;
    seenPairs.add(key);

    const name1 = normalizedProductName(product1.name);
    const name2 = normalizedProductName(product2.name);
    if (name1 && name1 === name2 && exactNames.has(name1)) {
      return;
    }

    const { difference, difference_percent } = savedPairPriceDifference(product1, product2);
    if (difference_percent >= minDifferencePercent) {
      extraCompared += 1;
      extraSavings += difference;
    }
  });

  return {
    compared_products: exactComparisons.length + extraCompared,
    total_savings: exactSavings.total_savings + extraSavings,
    number_of_products: exactSavings.number_of_products + extraCompared,
  };
}

export function priceDifferencePercent(bestPrice: number, worstPrice: number): number {
  if (bestPrice <= 0) return 0;
  return ((worstPrice - bestPrice) / bestPrice) * 100;
}

export class PriceComparisonService {
  static async compareProductPrices(productName: string): Promise<PriceComparisonResult | null> {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      const { data: products, error: productsError } = await supabase
        .from('products')
        .select('*')
        .eq('user_id', user.id)
        .ilike('name', `%${productName}%`);

      if (productsError) throw productsError;
      const visibleProducts = await filterProductsForCurrentPlan((products || []) as Product[]);
      if (!visibleProducts.length) return null;

      const { data: suppliers } = await supabase
        .from('suppliers')
        .select('id, name, is_whitelisted')
        .eq('user_id', user.id);

      const comparisons = buildPriceComparisons(visibleProducts, (suppliers || []) as CatalogSupplier[], 0, 1);
      return comparisons[0] || null;
    } catch (error) {
      console.error('❌ Error comparing product prices:', error);
      return null;
    }
  }

  static async getProductsWithPriceDifferences(
    minDifferencePercent: number = 5,
    limit: number = 20
  ): Promise<PriceComparisonResult[]> {
    try {
      const { products, suppliers } = await this.loadVisibleCatalog();
      return buildPriceComparisons(products, suppliers, minDifferencePercent, limit);
    } catch (error) {
      console.error('❌ Error getting price differences:', error);
      return [];
    }
  }

  static async getRecommendedSwitches(
    minSavingsPercent: number = 10,
    limit: number = 20
  ): Promise<SupplierRecommendation[]> {
    try {
      const comparisons = await this.getProductsWithPriceDifferences(minSavingsPercent, limit * 2);
      return buildSupplierRecommendations(comparisons, minSavingsPercent, limit);
    } catch (error) {
      console.error('❌ Error getting supplier recommendations:', error);
      return [];
    }
  }

  static async getSupplierComparison(): Promise<SupplierComparisonSummary[]> {
    try {
      const { products, suppliers } = await this.loadVisibleCatalog();
      return buildSupplierComparison(products, suppliers);
    } catch (error) {
      console.error('❌ Error getting supplier comparison:', error);
      return [];
    }
  }

  static async calculatePotentialSavings(): Promise<{
    total_savings: number;
    savings_by_switching: number;
    number_of_products: number;
  }> {
    try {
      const recommendations = await this.getRecommendedSwitches(5, 100);
      return calculateSavingsFromRecommendations(recommendations);
    } catch (error) {
      console.error('❌ Error calculating potential savings:', error);
      return {
        total_savings: 0,
        savings_by_switching: 0,
        number_of_products: 0,
      };
    }
  }

  static async loadVisibleCatalog(): Promise<{ products: Product[]; suppliers: CatalogSupplier[] }> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return { products: [], suppliers: [] };
    }

    const [{ data: products, error }, { data: suppliers }] = await Promise.all([
      supabase.from('products').select('*').eq('user_id', user.id).order('name'),
      supabase.from('suppliers').select('id, name, is_whitelisted').eq('user_id', user.id),
    ]);

    if (error) throw error;

    return {
      products: await filterProductsForCurrentPlan((products || []) as Product[]),
      suppliers: (suppliers || []) as CatalogSupplier[],
    };
  }
}
