import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Trash2, RefreshCw, AlertCircle, TrendingDown, TrendingUp, BarChart3 } from 'lucide-react';
import { getProductComparisons, deleteProductComparison, getProducts, getSuppliers, type ProductComparison } from '@/lib/storage';
import type { Product, Supplier } from '@/types';
import { toast } from 'sonner';
import { useLanguage, type Language } from '@/lib/i18n';
import { formatPrice } from '@/lib/currency';
import { useAuth } from '@/contexts/AuthContext';
import { demoProductComparisons } from '@/lib/demoData';

interface ComparisonWithDetails extends ProductComparison {
  product1?: Product;
  product2?: Product;
  supplier1?: Supplier;
  supplier2?: Supplier;
  priceDifference?: number;
  percentageDifference?: number;
}

interface SavedComparisonsSectionProps {
  products?: Product[];
  suppliers?: Supplier[];
  currency?: string;
}

const DATE_LOCALES: Record<Language, string> = {
  it: 'it-IT',
  en: 'en-GB',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  lt: 'lt-LT',
};

const DEMO_COMPARISONS_KEY = 'restos_demo_comparisons';

function readDemoComparisons(): ProductComparison[] {
  try {
    const stored = localStorage.getItem(DEMO_COMPARISONS_KEY);
    if (stored) {
      return JSON.parse(stored) as ProductComparison[];
    }
  } catch (error) {
    console.error('Error reading demo comparisons:', error);
  }
  localStorage.setItem(DEMO_COMPARISONS_KEY, JSON.stringify(demoProductComparisons));
  return demoProductComparisons;
}

function writeDemoComparisons(comparisons: ProductComparison[]) {
  localStorage.setItem(DEMO_COMPARISONS_KEY, JSON.stringify(comparisons));
}

export function SavedComparisonsSection({
  products: catalogProducts,
  suppliers: catalogSuppliers,
  currency = 'EUR',
}: SavedComparisonsSectionProps) {
  const { t, language } = useLanguage();
  const { isDemoMode } = useAuth();
  const [comparisons, setComparisons] = useState<ComparisonWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const enrichComparisons = (
    comparisonsData: ProductComparison[],
    products: Product[],
    suppliers: Supplier[]
  ): ComparisonWithDetails[] => {
    return comparisonsData.map((comparison) => {
      const product1 = products.find((p) => p.id === comparison.product_id_1);
      const product2 = products.find((p) => p.id === comparison.product_id_2);

      const supplier1 = product1 ? suppliers.find((s) => s.id === product1.supplier_id) : undefined;
      const supplier2 = product2 ? suppliers.find((s) => s.id === product2.supplier_id) : undefined;

      let priceDifference = 0;
      let percentageDifference = 0;

      if (product1 && product2) {
        priceDifference = Number(product2.price) - Number(product1.price);
        percentageDifference = Number(product1.price) > 0
          ? (priceDifference / Number(product1.price)) * 100
          : 0;
      }

      return {
        ...comparison,
        product1,
        product2,
        supplier1,
        supplier2,
        priceDifference,
        percentageDifference,
      };
    });
  };

  const loadComparisons = async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const products = catalogProducts?.length ? catalogProducts : (isDemoMode ? [] : await getProducts());
      const suppliers = catalogSuppliers?.length ? catalogSuppliers : (isDemoMode ? [] : await getSuppliers());
      const comparisonsData = isDemoMode ? readDemoComparisons() : await getProductComparisons();

      setComparisons(enrichComparisons(comparisonsData, products, suppliers));
    } catch (error) {
      console.error('Error loading comparisons:', error);
      toast.error(t('savedComparison.loadError'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadComparisons();
    // Reload when catalog data arrives from the parent dashboard
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, catalogProducts, catalogSuppliers]);

  const handleDelete = async (comparisonId: string) => {
    if (!window.confirm(t('savedComparison.confirmDelete'))) {
      return;
    }

    try {
      setDeleting(comparisonId);

      if (isDemoMode) {
        const next = readDemoComparisons().filter((comparison) => comparison.id !== comparisonId);
        writeDemoComparisons(next);
        setComparisons((prev) => prev.filter((c) => c.id !== comparisonId));
        toast.success(t('savedComparison.deleted'));
        return;
      }

      const success = await deleteProductComparison(comparisonId);

      if (success) {
        setComparisons((prev) => prev.filter((c) => c.id !== comparisonId));
      } else {
        toast.error(t('savedComparison.deleteError'));
      }
    } catch (error) {
      console.error('Error deleting comparison:', error);
      toast.error(t('savedComparison.deleteError'));
    } finally {
      setDeleting(null);
    }
  };

  const formatDate = (dateString?: string) => {
    if (!dateString) return '—';
    const date = new Date(dateString);
    return date.toLocaleDateString(DATE_LOCALES[language] || 'en-GB', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="p-8 sm:p-12">
          <div className="flex flex-col items-center justify-center space-y-4">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
            <p className="text-slate-600">{t('savedComparison.loading')}</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex min-w-0 items-center gap-2 text-lg sm:text-2xl">
            <BarChart3 className="h-5 w-5 text-indigo-600 shrink-0" />
            <span className="break-words">{t('savedComparisons')}</span>
            <Badge variant="secondary" className="shrink-0">{comparisons.length}</Badge>
          </CardTitle>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadComparisons(true)}
            disabled={refreshing}
            className="min-h-[44px] w-full sm:w-auto"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
            {t('refresh')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-4 sm:p-6 pt-0">
        {comparisons.length === 0 ? (
          <div className="text-center py-10 sm:py-12">
            <AlertCircle className="h-12 w-12 text-slate-300 mx-auto mb-4" />
            <p className="text-slate-600 mb-2">{t('noSavedComparisons')}</p>
            <p className="text-sm text-slate-500">
              {t('goToProductsToCompare')}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {comparisons.map((comparison) => {
              const { product1, product2, supplier1, supplier2, priceDifference, percentageDifference } = comparison;

              if (!product1 || !product2) {
                return (
                  <div
                    key={comparison.id}
                    className="p-4 border-2 border-red-200 rounded-lg bg-red-50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2 text-red-600">
                        <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                        <span className="text-sm font-medium break-words">
                          {t('savedComparison.productsNotFound')}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(comparison.id)}
                        disabled={deleting === comparison.id}
                        className="h-11 w-11 shrink-0 text-red-600 hover:text-red-700 hover:bg-red-100"
                        aria-label={t('savedComparison.deleteComparison')}
                        title={t('savedComparison.deleteComparison')}
                      >
                        <Trash2 className={`h-4 w-4 ${deleting === comparison.id ? 'animate-spin' : ''}`} />
                      </Button>
                    </div>
                  </div>
                );
              }

              const isCheaper = priceDifference! < 0;
              const isMoreExpensive = priceDifference! > 0;

              return (
                <div
                  key={comparison.id}
                  className="p-4 sm:p-5 border-2 border-slate-200 rounded-lg hover:border-indigo-300 transition-all hover:shadow-md"
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500">
                      {t('savedOn')} {formatDate(comparison.created_at)}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(comparison.id)}
                      disabled={deleting === comparison.id}
                      className="h-11 w-11 shrink-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                      aria-label={t('savedComparison.deleteComparison')}
                      title={t('savedComparison.deleteComparison')}
                    >
                      <Trash2 className={`h-4 w-4 ${deleting === comparison.id ? 'animate-spin' : ''}`} />
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 min-w-0 rounded-lg bg-slate-50 p-3">
                      <Badge variant="outline" className="text-xs">{t('savedComparison.product1')}</Badge>
                      <div>
                        <p className="font-semibold text-slate-800 text-base sm:text-lg break-words">{product1.name}</p>
                        <p className="text-sm text-slate-600 break-words">
                          {supplier1?.name || t('savedComparison.unknownSupplier')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-xl sm:text-2xl font-bold text-slate-900">
                          {formatPrice(Number(product1.price), currency)}
                        </span>
                        <span className="text-sm text-slate-500">
                          / {product1.unit || t('savedComparison.defaultUnit')}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 min-w-0 rounded-lg bg-slate-50 p-3">
                      <Badge variant="outline" className="text-xs">{t('savedComparison.product2')}</Badge>
                      <div>
                        <p className="font-semibold text-slate-800 text-base sm:text-lg break-words">{product2.name}</p>
                        <p className="text-sm text-slate-600 break-words">
                          {supplier2?.name || t('savedComparison.unknownSupplier')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-xl sm:text-2xl font-bold text-slate-900">
                          {formatPrice(Number(product2.price), currency)}
                        </span>
                        <span className="text-sm text-slate-500">
                          / {product2.unit || t('savedComparison.defaultUnit')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-200">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <span className="text-sm font-medium text-slate-600">{t('savedComparison.difference')}:</span>
                        {isCheaper && (
                          <>
                            <TrendingDown className="h-5 w-5 text-green-600" />
                            <span className="text-lg font-bold text-green-600">
                              {formatPrice(Math.abs(priceDifference!), currency)}
                            </span>
                            <Badge variant="default" className="bg-green-100 text-green-700 hover:bg-green-100">
                              -{Math.abs(Number(percentageDifference) || 0).toFixed(1)}%
                            </Badge>
                          </>
                        )}
                        {isMoreExpensive && (
                          <>
                            <TrendingUp className="h-5 w-5 text-red-600" />
                            <span className="text-lg font-bold text-red-600">
                              +{formatPrice(priceDifference!, currency)}
                            </span>
                            <Badge variant="default" className="bg-red-100 text-red-700 hover:bg-red-100">
                              +{(Number(percentageDifference) || 0).toFixed(1)}%
                            </Badge>
                          </>
                        )}
                        {!isCheaper && !isMoreExpensive && (
                          <span className="text-lg font-bold text-slate-600">
                            {t('savedComparison.samePrice')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
