import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  TrendingDown,
  TrendingUp,
  Search,
  ArrowUpDown,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import {
  PriceComparisonService,
  buildPriceComparisons,
  buildSupplierRecommendations,
  buildSupplierComparison,
  buildComparisonCardSummary,
  priceDifferencePercent,
  type PriceComparisonResult,
  type SupplierRecommendation,
  type SupplierComparisonSummary,
  type SavedProductPair,
} from '@/lib/priceComparison';
import { getProductComparisons } from '@/lib/storage';
import { useAuth } from '@/contexts/AuthContext';
import { readDemoComparisons } from '@/lib/demoData';
import { formatPrice, getCurrencySymbol } from '@/lib/currency';
import { getSettings } from '@/lib/storage';
import { toast } from 'sonner';
import { useLanguage } from '@/lib/i18n';
import { SavedComparisonsSection } from '@/components/SavedComparisonsSection';
import type { Product, Supplier } from '@/types';

interface PriceComparisonDashboardProps {
  products?: Product[];
  suppliers?: Supplier[];
}

export function PriceComparisonDashboard({
  products = [],
  suppliers = [],
}: PriceComparisonDashboardProps) {
  const { t } = useLanguage();
  const { isDemoMode } = useAuth();
  const [currency, setCurrency] = useState('EUR');
  const [comparisons, setComparisons] = useState<PriceComparisonResult[]>([]);
  const [recommendations, setRecommendations] = useState<SupplierRecommendation[]>([]);
  const [supplierComparison, setSupplierComparison] = useState<SupplierComparisonSummary[]>([]);
  const [potentialSavings, setPotentialSavings] = useState({ total_savings: 0, savings_by_switching: 0, number_of_products: 0 });
  const [comparedProductCount, setComparedProductCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState<string>('all');
  const [minDifference, setMinDifference] = useState('5');
  const [sortBy, setSortBy] = useState<'savings' | 'difference' | 'name'>('savings');
  const [activeTab, setActiveTab] = useState('saved');

  const unknownSupplier = t('priceComparison.unknownSupplier');
  const hasCatalog = products.length > 0 || suppliers.length > 0;

  useEffect(() => {
    const loadCurrency = async () => {
      try {
        const settings = await getSettings();
        setCurrency(settings.defaultCurrency || 'EUR');
      } catch (error) {
        console.error('Error loading currency:', error);
      }
    };
    loadCurrency();
  }, []);

  const applyCatalog = (
    catalogProducts: Product[],
    catalogSuppliers: Supplier[],
    difference: number,
    pairs: SavedProductPair[]
  ) => {
    const priceComparisons = buildPriceComparisons(
      catalogProducts,
      catalogSuppliers,
      difference,
      50,
      unknownSupplier
    );
    const supplierRecommendations = buildSupplierRecommendations(
      buildPriceComparisons(catalogProducts, catalogSuppliers, 10, 40, unknownSupplier),
      10,
      20
    );
    const cardSummary = buildComparisonCardSummary(
      catalogProducts,
      catalogSuppliers,
      pairs,
      difference,
      unknownSupplier
    );

    setComparisons(priceComparisons);
    setRecommendations(supplierRecommendations);
    setSupplierComparison(buildSupplierComparison(catalogProducts, catalogSuppliers, unknownSupplier));
    setComparedProductCount(cardSummary.compared_products);
    setPotentialSavings({
      total_savings: cardSummary.total_savings,
      savings_by_switching: cardSummary.total_savings,
      number_of_products: cardSummary.number_of_products,
    });
  };

  const loadSavedPairs = async (): Promise<SavedProductPair[]> => {
    if (isDemoMode) {
      return readDemoComparisons();
    }
    return getProductComparisons();
  };

  const loadData = async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const difference = parseInt(minDifference, 10) || 5;
      const pairs = await loadSavedPairs();

      if (hasCatalog) {
        applyCatalog(products, suppliers, difference, pairs);
        return;
      }

      const [
        priceComparisons,
        supplierRecommendations,
        supplierStats,
        catalog,
      ] = await Promise.all([
        PriceComparisonService.getProductsWithPriceDifferences(difference, 50),
        PriceComparisonService.getRecommendedSwitches(10, 20),
        PriceComparisonService.getSupplierComparison(),
        PriceComparisonService.loadVisibleCatalog(),
      ]);

      const cardSummary = buildComparisonCardSummary(
        catalog.products,
        catalog.suppliers,
        pairs,
        difference,
        unknownSupplier
      );

      setComparisons(priceComparisons);
      setRecommendations(supplierRecommendations);
      setSupplierComparison(supplierStats);
      setComparedProductCount(cardSummary.compared_products);
      setPotentialSavings({
        total_savings: cardSummary.total_savings,
        savings_by_switching: cardSummary.total_savings,
        number_of_products: cardSummary.number_of_products,
      });
    } catch (error) {
      console.error('Error loading price comparison data:', error);
      toast.error(t('priceComparison.errorLoadingData'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    // Reload when catalog or minimum difference changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minDifference, products, suppliers, unknownSupplier, isDemoMode]);

  useEffect(() => {
    const refreshCards = () => {
      loadData(true);
    };
    window.addEventListener('productComparisonsChanged', refreshCards);
    return () => window.removeEventListener('productComparisonsChanged', refreshCards);
    // Reload summary cards when a comparison is saved or deleted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minDifference, products, suppliers, unknownSupplier, isDemoMode]);

  const filteredComparisons = comparisons.filter((comp) => {
    const matchesSearch = comp.product_name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesSupplier = selectedSupplier === 'all' ||
      comp.suppliers.some((s) => s.supplier_name === selectedSupplier);
    return matchesSearch && matchesSupplier;
  });

  const sortedComparisons = [...filteredComparisons].sort((a, b) => {
    switch (sortBy) {
      case 'savings':
        return b.potential_savings - a.potential_savings;
      case 'difference':
        return b.price_difference - a.price_difference;
      case 'name':
        return a.product_name.localeCompare(b.product_name);
      default:
        return 0;
    }
  });

  const formatCurrency = (amount: number) => formatPrice(amount, currency);

  const getBestSupplier = (comparison: PriceComparisonResult) => {
    return comparison.suppliers.find((s) => s.price === comparison.best_price);
  };

  const getWorstSupplier = (comparison: PriceComparisonResult) => {
    return comparison.suppliers.find((s) => s.price === comparison.worst_price);
  };

  const supplierChartData = useMemo(() => supplierComparison.map((s) => ({
    name: s.supplier_name.length > 10 ? `${s.supplier_name.substring(0, 10)}…` : s.supplier_name,
    fullName: s.supplier_name,
    [t('priceComparison.totalValue')]: s.total_value,
    [t('priceComparison.averagePrice')]: s.average_price,
  })), [supplierComparison, t]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center space-y-4">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mx-auto"></div>
          <p className="text-slate-600">{t('priceComparison.loadingComparison')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-4 sm:space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
        <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200 overflow-hidden">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-slate-600 mb-1">{t('priceComparison.potentialSavings')}</p>
                <p className="text-2xl sm:text-3xl font-bold text-green-600 break-words">
                  {formatCurrency(potentialSavings.total_savings)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {t('priceComparison.onProducts', { count: potentialSavings.number_of_products })}
                </p>
              </div>
              <span className="text-4xl sm:text-5xl font-bold text-green-600 opacity-50 shrink-0">{getCurrencySymbol(currency)}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-blue-50 to-indigo-50 border-2 border-blue-200 overflow-hidden">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-slate-600 mb-1">{t('priceComparison.comparedProducts')}</p>
                <p className="text-2xl sm:text-3xl font-bold text-blue-600">{comparedProductCount}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {t('priceComparison.withDifferences', { percent: minDifference })}
                </p>
              </div>
              <TrendingDown className="h-10 w-10 sm:h-12 sm:w-12 text-blue-600 opacity-50 shrink-0" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-purple-50 to-pink-50 border-2 border-purple-200 overflow-hidden">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-slate-600 mb-1">{t('priceComparison.analyzedSuppliers')}</p>
                <p className="text-2xl sm:text-3xl font-bold text-purple-600">{supplierComparison.length}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {t('priceComparison.inWhitelist', { count: supplierComparison.filter((s) => s.is_whitelisted).length })}
                </p>
              </div>
              <CheckCircle2 className="h-10 w-10 sm:h-12 sm:w-12 text-purple-600 opacity-50 shrink-0" />
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4 min-w-0">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 md:grid-cols-4">
          <TabsTrigger value="saved" className="h-auto min-h-[44px] whitespace-normal px-2 py-2 text-center text-xs leading-tight sm:text-sm">
            {t('savedComparisons')}
          </TabsTrigger>
          <TabsTrigger value="comparison" className="h-auto min-h-[44px] whitespace-normal px-2 py-2 text-center text-xs leading-tight sm:text-sm">
            {t('priceComparison.priceComparison')}
          </TabsTrigger>
          <TabsTrigger value="recommendations" className="h-auto min-h-[44px] whitespace-normal px-2 py-2 text-center text-xs leading-tight sm:text-sm">
            {t('priceComparison.recommendations')}
          </TabsTrigger>
          <TabsTrigger value="suppliers" className="h-auto min-h-[44px] whitespace-normal px-2 py-2 text-center text-xs leading-tight sm:text-sm">
            {t('priceComparison.suppliersAnalysis')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="saved" className="space-y-4 min-w-0">
          <SavedComparisonsSection
            products={products}
            suppliers={suppliers}
            currency={currency}
            onComparisonsChanged={() => loadData(true)}
          />
        </TabsContent>

        <TabsContent value="comparison" className="space-y-4 min-w-0">
          <Card className="overflow-hidden">
            <CardContent className="p-3 sm:p-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 sm:gap-4">
                <div className="md:col-span-2 min-w-0">
                  <Label className="text-sm mb-2 block">{t('priceComparison.searchProduct')}</Label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder={t('priceComparison.productNamePlaceholder')}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-10 min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <Label className="text-sm mb-2 block">{t('priceComparison.supplier')}</Label>
                  <Select value={selectedSupplier} onValueChange={setSelectedSupplier}>
                    <SelectTrigger className="min-h-[44px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('priceComparison.allSuppliers')}</SelectItem>
                      {supplierComparison.map((s) => (
                        <SelectItem key={s.supplier_name} value={s.supplier_name}>
                          {s.supplier_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="min-w-0">
                  <Label className="text-sm mb-2 block">{t('priceComparison.minDifference')}</Label>
                  <Select value={minDifference} onValueChange={setMinDifference}>
                    <SelectTrigger className="min-h-[44px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="5">≥ 5%</SelectItem>
                      <SelectItem value="10">≥ 10%</SelectItem>
                      <SelectItem value="15">≥ 15%</SelectItem>
                      <SelectItem value="20">≥ 20%</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSortBy('savings')}
                  className={`min-h-[44px] ${sortBy === 'savings' ? 'bg-indigo-50 border-indigo-300' : ''}`}
                >
                  <ArrowUpDown className="h-4 w-4 mr-2" />
                  {t('priceComparison.sortBySavings')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSortBy('difference')}
                  className={`min-h-[44px] ${sortBy === 'difference' ? 'bg-indigo-50 border-indigo-300' : ''}`}
                >
                  <ArrowUpDown className="h-4 w-4 mr-2" />
                  {t('priceComparison.sortByDifference')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSortBy('name')}
                  className={`min-h-[44px] ${sortBy === 'name' ? 'bg-indigo-50 border-indigo-300' : ''}`}
                >
                  <ArrowUpDown className="h-4 w-4 mr-2" />
                  {t('priceComparison.sortByName')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => loadData(true)}
                  disabled={refreshing}
                  className="min-h-[44px] ml-auto"
                >
                  <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
                  {t('refresh')}
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-3">
            {sortedComparisons.length === 0 ? (
              <Card>
                <CardContent className="p-8 sm:p-12 text-center">
                  <AlertCircle className="h-12 w-12 text-slate-300 mx-auto mb-4" />
                  <p className="text-slate-600">
                    {t('priceComparison.noProductsFound', { percent: minDifference })}
                  </p>
                </CardContent>
              </Card>
            ) : (
              sortedComparisons.map((comparison) => {
                const bestSupplier = getBestSupplier(comparison);
                const worstSupplier = getWorstSupplier(comparison);
                const savingsPercent = priceDifferencePercent(comparison.best_price, comparison.worst_price).toFixed(1);

                return (
                  <Card key={comparison.product_id} className="hover:shadow-lg transition-shadow overflow-hidden">
                    <CardContent className="p-4 sm:p-6">
                      <div className="flex flex-col gap-4">
                        <div className="min-w-0">
                          <h3 className="font-bold text-base sm:text-lg text-slate-800 mb-3 break-words">
                            {comparison.product_name}
                          </h3>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                            <div className="p-3 bg-green-50 border-2 border-green-200 rounded-lg min-w-0">
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <span className="text-sm font-medium text-slate-600">{t('priceComparison.bestPrice')}</span>
                                <Badge className="bg-green-600 hover:bg-green-700 shrink-0">
                                  <TrendingDown className="h-3 w-3 mr-1" />
                                  {t('priceComparison.cheapest')}
                                </Badge>
                              </div>
                              <p className="text-xl sm:text-2xl font-bold text-green-600">
                                {formatCurrency(comparison.best_price)}
                              </p>
                              <p className="text-sm text-slate-600 mt-1 break-words">
                                {bestSupplier?.supplier_name}
                              </p>
                            </div>

                            <div className="p-3 bg-red-50 border-2 border-red-200 rounded-lg min-w-0">
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <span className="text-sm font-medium text-slate-600">{t('priceComparison.maxPrice')}</span>
                                <Badge variant="destructive" className="shrink-0">
                                  <TrendingUp className="h-3 w-3 mr-1" />
                                  {t('priceComparison.mostExpensive')}
                                </Badge>
                              </div>
                              <p className="text-xl sm:text-2xl font-bold text-red-600">
                                {formatCurrency(comparison.worst_price)}
                              </p>
                              <p className="text-sm text-slate-600 mt-1 break-words">
                                {worstSupplier?.supplier_name}
                              </p>
                            </div>
                          </div>

                          <div className="mt-4">
                            <p className="text-sm font-medium text-slate-600 mb-2">
                              {t('priceComparison.allSuppliersCount', { count: comparison.suppliers.length })}:
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {[...comparison.suppliers]
                                .sort((a, b) => a.price - b.price)
                                .map((supplier) => (
                                  <div
                                    key={`${comparison.product_id}-${supplier.supplier_id}`}
                                    className={`min-w-0 max-w-full px-3 py-2 rounded-lg border-2 ${
                                      supplier.price === comparison.best_price
                                        ? 'bg-green-50 border-green-300'
                                        : supplier.price === comparison.worst_price
                                        ? 'bg-red-50 border-red-300'
                                        : 'bg-slate-50 border-slate-200'
                                    }`}
                                  >
                                    <p className="text-xs text-slate-600 break-words">{supplier.supplier_name}</p>
                                    <p className="text-sm font-bold">
                                      {formatCurrency(supplier.price)}
                                    </p>
                                  </div>
                                ))}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-row md:flex-col items-center justify-between md:justify-center gap-2 p-4 bg-gradient-to-br from-indigo-50 to-purple-50 border-2 border-indigo-200 rounded-lg">
                          <p className="text-sm text-slate-600">{t('priceComparison.potentialSavingsAmount')}</p>
                          <p className="text-2xl sm:text-3xl font-bold text-indigo-600">
                            {formatCurrency(comparison.potential_savings)}
                          </p>
                          <Badge className="bg-indigo-600 hover:bg-indigo-700">
                            {savingsPercent}%
                          </Badge>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </TabsContent>

        <TabsContent value="recommendations" className="space-y-4 min-w-0">
          <Card className="overflow-hidden">
            <CardHeader className="p-4 sm:p-6">
              <CardTitle className="flex items-center gap-2 text-lg sm:text-2xl">
                <TrendingDown className="h-5 w-5 text-green-600 shrink-0" />
                <span className="break-words">{t('priceComparison.supplierSwitchSuggestions')}</span>
              </CardTitle>
              <p className="text-sm text-slate-600">
                {t('priceComparison.saveBySwitching')}
              </p>
            </CardHeader>
            <CardContent className="p-4 sm:p-6 pt-0">
              {recommendations.length === 0 ? (
                <div className="text-center py-8">
                  <CheckCircle2 className="h-12 w-12 text-green-600 mx-auto mb-4" />
                  <p className="text-slate-600">
                    {t('priceComparison.alreadyBestSuppliers')}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {recommendations.map((rec) => (
                    <div
                      key={`${rec.product_id}-${rec.current_supplier}-${rec.recommended_supplier}`}
                      className="p-3 sm:p-4 border-2 border-slate-200 rounded-lg hover:border-indigo-300 transition-colors"
                    >
                      <div className="flex flex-col gap-3">
                        <h4 className="font-bold text-slate-800 break-words">{rec.product_name}</h4>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="p-3 bg-red-50 border border-red-200 rounded min-w-0">
                            <p className="text-xs text-slate-600 mb-1">{t('priceComparison.currentSupplier')}</p>
                            <p className="font-semibold text-slate-800 break-words">{rec.current_supplier}</p>
                            <p className="text-lg font-bold text-red-600">
                              {formatCurrency(rec.current_price)}
                            </p>
                          </div>

                          <div className="p-3 bg-green-50 border border-green-200 rounded min-w-0">
                            <p className="text-xs text-slate-600 mb-1">{t('priceComparison.recommendedSupplier')}</p>
                            <p className="font-semibold text-slate-800 break-words">{rec.recommended_supplier}</p>
                            <p className="text-lg font-bold text-green-600">
                              {formatCurrency(rec.recommended_price)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 p-3 bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200 rounded-lg">
                          <div>
                            <p className="text-xs text-slate-600 mb-1">{t('priceComparison.savings')}</p>
                            <p className="text-xl sm:text-2xl font-bold text-green-600">
                              {formatCurrency(rec.savings)}
                            </p>
                          </div>
                          <Badge className="bg-green-600 hover:bg-green-700">
                            -{(Number(rec.savings_percent) || 0).toFixed(1)}%
                          </Badge>
                        </div>
                      </div>
                    </div>
                  ))}

                  <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-300 overflow-hidden">
                    <CardContent className="p-4 sm:p-6">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-slate-600 mb-1">{t('priceComparison.totalAnnualSavings')}</p>
                          <p className="text-2xl sm:text-3xl font-bold text-green-600 break-words">
                            {formatCurrency(recommendations.reduce((sum, rec) => sum + rec.savings, 0))}
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            {t('priceComparison.bySwitchingProducts', { count: recommendations.length })}
                          </p>
                        </div>
                        <span className="text-4xl sm:text-6xl font-bold text-green-600 opacity-50 shrink-0">{getCurrencySymbol(currency)}</span>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="suppliers" className="space-y-4 min-w-0">
          <Card className="overflow-hidden">
            <CardHeader className="p-4 sm:p-6">
              <CardTitle className="text-lg sm:text-2xl break-words">{t('priceComparison.suppliersAnalysisTitle')}</CardTitle>
              <p className="text-sm text-slate-600">
                {t('priceComparison.statisticalComparison')}
              </p>
            </CardHeader>
            <CardContent className="p-4 sm:p-6 pt-0">
              {supplierComparison.length === 0 ? (
                <div className="text-center py-8">
                  <AlertCircle className="h-12 w-12 text-slate-300 mx-auto mb-4" />
                  <p className="text-slate-600">{t('priceComparison.noSupplierData')}</p>
                </div>
              ) : (
                <>
                  <div className="mb-6 w-full min-w-0 overflow-hidden">
                    <ResponsiveContainer width="100%" height={260}>
                      <BarChart data={supplierChartData} margin={{ top: 8, right: 8, left: 0, bottom: 24 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" interval={0} angle={-25} textAnchor="end" height={60} tick={{ fontSize: 11 }} />
                        <YAxis width={40} tick={{ fontSize: 11 }} />
                        <Tooltip
                          formatter={(value: number) => formatCurrency(value)}
                          labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                          contentStyle={{ backgroundColor: 'white', border: '1px solid #e2e8f0' }}
                        />
                        <Legend />
                        <Bar dataKey={t('priceComparison.totalValue')} fill="#6366f1" />
                        <Bar dataKey={t('priceComparison.averagePrice')} fill="#8b5cf6" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                    {supplierComparison.map((supplier) => (
                      <Card key={supplier.supplier_name} className="border-2 overflow-hidden">
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <h4 className="font-bold text-slate-800 break-words min-w-0">{supplier.supplier_name}</h4>
                            {supplier.is_whitelisted && (
                              <Badge className="bg-purple-600 hover:bg-purple-700 shrink-0">
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                {t('priceComparison.whitelist')}
                              </Badge>
                            )}
                          </div>

                          <div className="space-y-2">
                            <div className="flex justify-between gap-3 text-sm">
                              <span className="text-slate-600">{t('priceComparison.productsCount')}</span>
                              <span className="font-semibold">{supplier.product_count}</span>
                            </div>
                            <div className="flex justify-between gap-3 text-sm">
                              <span className="text-slate-600">{t('priceComparison.averagePriceLabel')}</span>
                              <span className="font-semibold">{formatCurrency(supplier.average_price)}</span>
                            </div>
                            <div className="flex justify-between gap-3 text-sm">
                              <span className="text-slate-600">{t('priceComparison.totalValueLabel')}</span>
                              <span className="font-semibold text-indigo-600">
                                {formatCurrency(supplier.total_value)}
                              </span>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
