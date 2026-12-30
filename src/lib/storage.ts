import { supabase, isSupabaseConfigured, getCurrentUser } from './supabase';
import type { Product, Supplier, Order, Invoice, Settings, OrderItem } from '@/types';
import { getDefaultTemplates } from './messageTemplates';
import { toast } from 'sonner';
import { PriceHistoryService } from './priceHistoryService';
import { getLimitsForPlan, PLAN_LIMITS } from './subscriptionService';
import { shouldExtendPeriodOnExpiry } from './storePeriod';
import { t } from './i18n';
import { DEFAULT_PRICE_CHANGE_THRESHOLD, pricesEqual } from './productPriceChange';
import { dedupeCatalogProducts } from './invoiceProductMatching';
import {
  fetchPlanVisibilitySummary,
  filterInvoicesForCurrentPlan,
  filterProductsForCurrentPlan,
  invalidatePlanVisibilityCache,
} from './planVisibility';

// Constants for draft operations
const DRAFT_ID_SUFFIX = '-draft-current';
const CANCELLED_DRAFT_ID_SUFFIX = '-draft-cancelled';

// Fallback keys for localStorage
const LOCAL_DRAFT_KEY = 'draft_order';
const LOCAL_CANCELLED_KEY = 'cancelled_draft_order';

// Draft order structure
interface DraftOrderData {
  orderItems: OrderItem[];
  temporaryOcrProducts?: Product[];
  timestamp: string;
}

// Product Comparison interface - UPDATED to match Supabase schema
export interface ProductComparison {
  id: string;
  user_id: string;
  product_id_1: string;
  product_id_2: string;
  created_at?: string;
}

// Extended product type for internal use
interface ProductWithExtendedFields extends Product {
  unit_price?: number;
  discounted_price?: number;
  discount_percent?: number;
  discount_amount?: number;
  vatRate?: number;
  price_difference?: number;
}

// ✅ OPTIMIZED: Select only essential columns + price_difference + code_description + updated_at
const PRODUCT_DB_COLUMNS = 'id,name,price,category,supplier_id,vat_rate,unit,discount_percent,discount_amount,unit_price,discounted_price,price_difference,code_description,previous_price,created_at,updated_at,last_price_change';

// Safe column list that works even if some columns don't exist yet in the DB
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const PRODUCT_DB_COLUMNS_SAFE = 'id,name,price,category,supplier_id,vat_rate,unit,code_description,previous_price,created_at,updated_at';

// CRITICAL: Define the actual invoice table name
const INVOICES_TABLE = 'app_43909_invoices';

// ✅ FIX: Correct table name for product comparisons
const PRODUCT_COMPATIBILITY_TABLE = 'product_compatibility';

// ============================================================================
// SUBSCRIPTION LIMITS TRACKING
// ============================================================================

/**
 * Detailed limit check result
 */
export interface LimitCheckResult {
  allowed: boolean;
  currentCount: number;
  limit: number;
  remaining: number;
}

/**
 * Helper: Ensure user_subscriptions record exists for the current user.
 * Creates a free tier record ONLY if none exists. Uses INSERT (never upsert)
 * to prevent overwriting existing premium/paid records.
 */
const ensureSubscriptionRecord = async (userId: string): Promise<boolean> => {
  try {
    // Check if record exists using maybeSingle to avoid errors
    const { data, error } = await supabase
      .from('user_subscriptions')
      .select('id, current_period_end, subscription_type, store_platform, purchase_token, original_transaction_id')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      console.error('❌ Error checking subscription record:', error.message);
      return false;
    }

    if (data) {
      // Free plans roll to the end of the month. Paid store periods stay as the
      // store reported them; the server expiry job handles a missed renewal.
      if (data.current_period_end && new Date(data.current_period_end) < new Date()) {
        if (!shouldExtendPeriodOnExpiry(data)) {
          console.log('ℹ️ [SUBSCRIPTION] Paid/lifetime period elapsed; leaving current_period_end unchanged');
          return true;
        }
        console.log('🔄 [SUBSCRIPTION] Period expired, resetting monthly counters for user:', userId);
        const now = new Date();
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        
        await supabase
          .from('user_subscriptions')
          .update({
            scans_used: 0,
            invoices_this_month: 0,
            current_period_start: now.toISOString(),
            current_period_end: endOfMonth.toISOString(),
            updated_at: now.toISOString()
          })
          .eq('user_id', userId);
        
        console.log('✅ [SUBSCRIPTION] Monthly counters reset successfully');
      }
      return true; // Record exists
    }

    // Record doesn't exist - create free tier defaults using INSERT (NOT upsert)
    console.warn('⚠️ No subscription record found, creating free tier defaults for user:', userId);
    const now = new Date();
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

    const { error: insertError } = await supabase
      .from('user_subscriptions')
      .insert({
        user_id: userId,
        subscription_type: 'free',
        status: 'active',
        scans_limit: PLAN_LIMITS.free.scans,
        products_limit: PLAN_LIMITS.free.products,
        invoices_limit: PLAN_LIMITS.free.invoices,
        scans_used: 0,
        products_saved: 0,
        invoices_this_month: 0,
        current_period_start: now.toISOString(),
        current_period_end: endOfMonth.toISOString(),
        cancel_at_period_end: false,
      });

    if (insertError) {
      // If insert fails with duplicate key, that's fine - record already exists
      if (insertError.code === '23505') {
        console.log('ℹ️ Subscription record already exists (concurrent insert), skipping');
        return true;
      }
      console.error('❌ Error creating subscription record:', insertError.message);
      return false;
    }

    console.log('✅ Created free tier subscription record for user:', userId);
    return true;
  } catch (err) {
    console.error('❌ Exception in ensureSubscriptionRecord:', err);
    return false;
  }
};

/**
 * Get current subscription limits and usage for the authenticated user.
 * ✅ Includes automatic monthly counter reset when period has expired.
 */
export const getSubscriptionLimits = async () => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning unlimited limits');
    return {
      scans_used: 0,
      scans_limit: -1,
      products_saved: 0,
      products_limit: -1,
      invoices_this_month: 0,
      invoices_limit: -1,
      subscription_type: 'free',
      status: 'active',
      current_period_end: null,
    };
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return null;
    }

    // Ensure record exists before reading
    await ensureSubscriptionRecord(user.id);

    const { data, error } = await supabase
      .from('user_subscriptions')
      .select('*')
      .eq('user_id', user.id)
      .single();

    if (error) {
      console.error('❌ Error fetching subscription limits:', error);
      return null;
    }

    // Free plans roll to the end of the month. Paid store periods are not extended here.
    if (data.current_period_end && new Date(data.current_period_end) < new Date()) {
      if (!shouldExtendPeriodOnExpiry(data)) {
        console.log('ℹ️ [SUBSCRIPTION] Paid/lifetime period elapsed in getSubscriptionLimits; leaving current_period_end unchanged');
      } else {
        console.log('🔄 [SUBSCRIPTION] Period expired in getSubscriptionLimits, resetting counters...');
        const now = new Date();
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

        await supabase
          .from('user_subscriptions')
          .update({
            scans_used: 0,
            invoices_this_month: 0,
            current_period_start: now.toISOString(),
            current_period_end: endOfMonth.toISOString(),
            updated_at: now.toISOString()
          })
          .eq('user_id', user.id);

        // Update local data to reflect the reset
        data.scans_used = 0;
        data.invoices_this_month = 0;
        data.current_period_start = now.toISOString();
        data.current_period_end = endOfMonth.toISOString();

        console.log('✅ [SUBSCRIPTION] Counters reset in getSubscriptionLimits');
      }
    }

    const expectedLimits = getLimitsForPlan(data.subscription_type);
    data.scans_limit = expectedLimits.scans;
    data.products_limit = expectedLimits.products;
    data.invoices_limit = expectedLimits.invoices;

    return data;
  } catch (error) {
    console.error('❌ Exception fetching subscription limits:', error);
    return null;
  }
};

/**
 * Increment scan count after successful invoice OCR.
 * ✅ ROBUST: Tries RPC first, then direct update, then upsert as last resort.
 */
export const incrementScanCount = async (): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, scan count NOT incremented');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    // Ensure record exists first
    await ensureSubscriptionRecord(user.id);

    // Try RPC function first
    const { error: rpcError } = await supabase.rpc('increment_scan_count', {
      p_user_id: user.id,
    });

    if (!rpcError) {
      console.log('✅ Scan count incremented via RPC');
      return true;
    }

    console.warn('⚠️ RPC increment_scan_count failed, using direct update fallback:', rpcError.message);
    
    // Fallback: fetch current value and update directly
    const { data: currentData, error: fetchError } = await supabase
      .from('user_subscriptions')
      .select('scans_used')
      .eq('user_id', user.id)
      .single();

    if (fetchError || !currentData) {
      console.error('❌ Error fetching current scan count:', fetchError?.message);
      return false;
    }

    const newCount = (currentData.scans_used || 0) + 1;
    const { error: updateError } = await supabase
      .from('user_subscriptions')
      .update({ scans_used: newCount, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    if (updateError) {
      console.error('❌ Error updating scan count directly:', updateError.message);
      return false;
    }

    console.log('✅ Scan count incremented via direct update to', newCount);
    return true;
  } catch (error) {
    console.error('❌ Exception incrementing scan count:', error);
    return false;
  }
};

/**
 * Increment product count after adding a new product
 * ✅ ROBUST: Ensures record exists before incrementing
 */
export const incrementProductCount = async (): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, product count NOT incremented');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    await ensureSubscriptionRecord(user.id);

    const { error } = await supabase.rpc('increment_product_count', {
      p_user_id: user.id,
    });

    if (!error) {
      console.log('✅ Product count incremented via RPC');
      return true;
    }

    console.warn('⚠️ RPC increment_product_count failed, using direct update fallback:', error.message);
    
    // Fallback: fetch current value and update directly
    const { data: currentData, error: fetchError } = await supabase
      .from('user_subscriptions')
      .select('products_saved')
      .eq('user_id', user.id)
      .single();

    if (fetchError || !currentData) {
      console.error('❌ Error fetching current product count:', fetchError?.message);
      return false;
    }

    const newCount = (currentData.products_saved || 0) + 1;
    const { error: updateError } = await supabase
      .from('user_subscriptions')
      .update({ products_saved: newCount, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    if (updateError) {
      console.error('❌ Error updating product count directly:', updateError.message);
      return false;
    }

    console.log('✅ Product count incremented via direct update to', newCount);
    return true;
  } catch (error) {
    console.error('❌ Exception incrementing product count:', error);
    return false;
  }
};

/**
 * Increment invoice count after saving a new invoice
 * ✅ ROBUST: Ensures record exists before incrementing
 */
export const incrementInvoiceCount = async (): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, invoice count NOT incremented');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    await ensureSubscriptionRecord(user.id);

    const { error } = await supabase.rpc('increment_invoice_count', {
      p_user_id: user.id,
    });

    if (!error) {
      console.log('✅ Invoice count incremented via RPC');
      return true;
    }

    console.warn('⚠️ RPC increment_invoice_count failed, using direct update fallback:', error.message);
    
    // Fallback: fetch current value and update directly
    const { data: currentData, error: fetchError } = await supabase
      .from('user_subscriptions')
      .select('invoices_this_month')
      .eq('user_id', user.id)
      .single();

    if (fetchError || !currentData) {
      console.error('❌ Error fetching current invoice count:', fetchError?.message);
      return false;
    }

    const newCount = (currentData.invoices_this_month || 0) + 1;
    const { error: updateError } = await supabase
      .from('user_subscriptions')
      .update({ invoices_this_month: newCount, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    if (updateError) {
      console.error('❌ Error updating invoice count directly:', updateError.message);
      return false;
    }

    console.log('✅ Invoice count incremented via direct update to', newCount);
    return true;
  } catch (error) {
    console.error('❌ Exception incrementing invoice count:', error);
    return false;
  }
};

/**
 * Check if user has reached scan limit
 */
export const checkScanLimit = async (): Promise<boolean> => {
  const limits = await getSubscriptionLimits();
  if (!limits) return false; // Fail closed if limits cannot be read

  // -1 means unlimited
  if (limits.scans_limit === -1) return true;

  return limits.scans_used < limits.scans_limit;
};

/**
 * Check if user has reached product limit - DETAILED version
 * Counts actual products in the database for accuracy.
 */
export const checkProductLimitDetailed = async (): Promise<LimitCheckResult> => {
  // Default: allow everything
  const unlimited: LimitCheckResult = { allowed: true, currentCount: 0, limit: -1, remaining: Infinity };

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning unlimited');
    return unlimited;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return unlimited; // Allow if can't verify
    }

    // 1. Get subscription limits
    const { data: subData, error: subError } = await supabase
      .from('user_subscriptions')
      .select('products_limit, subscription_type')
      .eq('user_id', user.id)
      .single();

    // Prefer plan-type limits so enforcement matches the current catalog even if
    // a stored products_limit row is stale.
    const productsLimit = subData
      ? getLimitsForPlan(subData.subscription_type).products
      : PLAN_LIMITS.free.products;

    if (subError) {
      console.warn('⚠️ Could not fetch subscription, using free tier limit (150):', subError.message);
    }

    // Unlimited plan
    if (productsLimit === -1) {
      return { allowed: true, currentCount: 0, limit: -1, remaining: Infinity };
    }

    // Count ALL stored products, including rows hidden by the current plan.
    const summary = await fetchPlanVisibilitySummary();
    let actualCount = summary.products_total;
    if (!summary.products_total && summary.products_visible === 0) {
      const { count, error: countError } = await supabase
        .from('products')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id);

      if (!countError && count !== null && count !== undefined) {
        actualCount = count;
      } else {
        console.warn('⚠️ Product count head query failed, using fallback:', countError?.message);
        const { data: rows, error: fallbackError } = await supabase
          .from('products')
          .select('id')
          .eq('user_id', user.id);

        if (!fallbackError && rows) {
          actualCount = rows.length;
        } else {
          console.error('❌ Could not count products:', fallbackError?.message);
          return unlimited;
        }
      }
    }

    const remaining = Math.max(productsLimit - actualCount, 0);
    const allowed = actualCount < productsLimit;

    console.log(`📊 [LIMIT CHECK] Products: ${actualCount}/${productsLimit} (remaining: ${remaining}, allowed: ${allowed})`);

    return { allowed, currentCount: actualCount, limit: productsLimit, remaining };
  } catch (error) {
    console.error('❌ Exception checking product limit:', error);
    return unlimited;
  }
};

/**
 * Check if user has reached product limit (simple boolean for backward compatibility)
 */
export const checkProductLimit = async (): Promise<boolean> => {
  const result = await checkProductLimitDetailed();
  return result.allowed;
};

/**
 * Check if user has reached invoice limit - DETAILED version
 * Counts actual invoices in the database for accuracy.
 */
export const checkInvoiceLimitDetailed = async (): Promise<LimitCheckResult> => {
  const unlimited: LimitCheckResult = { allowed: true, currentCount: 0, limit: -1, remaining: Infinity };

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning unlimited');
    return unlimited;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return unlimited;
    }

    // 1. Get subscription limits
    const { data: subData, error: subError } = await supabase
      .from('user_subscriptions')
      .select('invoices_limit, subscription_type')
      .eq('user_id', user.id)
      .single();

    const subscriptionType = subData?.subscription_type ?? 'free';
    const invoicesLimit = getLimitsForPlan(subscriptionType).invoices;

    if (subError) {
      console.warn('⚠️ Could not fetch subscription, using free tier limit (10):', subError.message);
    }

    // Unlimited plan
    if (invoicesLimit === -1) {
      return { allowed: true, currentCount: 0, limit: -1, remaining: Infinity };
    }

    // Count ALL stored invoices, including rows hidden by the current plan.
    const summary = await fetchPlanVisibilitySummary();
    let actualCount = 0;

    if (subscriptionType === 'free') {
      actualCount = summary.invoices_total;
    } else {
      actualCount = summary.invoices_this_month;
    }

    if (actualCount === 0) {
      if (subscriptionType === 'free') {
        const { count, error: countError } = await supabase
          .from(INVOICES_TABLE)
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id);

        if (!countError && count !== null && count !== undefined) {
          actualCount = count;
        } else {
          const { data: rows, error: fallbackError } = await supabase
            .from(INVOICES_TABLE)
            .select('id')
            .eq('user_id', user.id);

          if (!fallbackError && rows) {
            actualCount = rows.length;
          } else {
            console.error('❌ Could not count invoices:', fallbackError?.message);
            return unlimited;
          }
        }
      } else {
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();

        const { count, error: countError } = await supabase
          .from(INVOICES_TABLE)
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .gte('created_at', startOfMonth)
          .lte('created_at', endOfMonth);

        if (!countError && count !== null && count !== undefined) {
          actualCount = count;
        } else {
          const { data: rows, error: fallbackError } = await supabase
            .from(INVOICES_TABLE)
            .select('id')
            .eq('user_id', user.id)
            .gte('created_at', startOfMonth)
            .lte('created_at', endOfMonth);

          if (!fallbackError && rows) {
            actualCount = rows.length;
          } else {
            console.error('❌ Could not count invoices:', fallbackError?.message);
            return unlimited;
          }
        }
      }
    }

    const remaining = Math.max(invoicesLimit - actualCount, 0);
    const allowed = actualCount < invoicesLimit;

    console.log(`📊 [LIMIT CHECK] Invoices: ${actualCount}/${invoicesLimit} (remaining: ${remaining}, allowed: ${allowed})`);

    return { allowed, currentCount: actualCount, limit: invoicesLimit, remaining };
  } catch (error) {
    console.error('❌ Exception checking invoice limit:', error);
    return unlimited;
  }
};

/**
 * Check if user has reached invoice limit (simple boolean for backward compatibility)
 */
export const checkInvoiceLimit = async (): Promise<boolean> => {
  const result = await checkInvoiceLimitDetailed();
  return result.allowed;
};

// ============================================================================
// PRODUCT COMPARISONS
// ============================================================================

/**
 * Save a product comparison to Supabase
 * ✅ FIXED: Now uses correct column names (product_id_1, product_id_2) matching Supabase schema
 */
export const saveProductComparison = async (
  productAId: string,
  productAName: string,
  productBId: string,
  productBName: string
): Promise<ProductComparison | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, comparison NOT saved');
    toast.error(t('savedComparison.saveError'));
    return null;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      toast.error(t('savedComparison.notAuthenticated'));
      return null;
    }

    console.log('💾 [COMPARISON] Saving comparison to Supabase...');
    console.log('💾 [COMPARISON] User ID:', user.id);
    console.log('💾 [COMPARISON] Product A:', productAName, productAId);
    console.log('💾 [COMPARISON] Product B:', productBName, productBId);
    console.log('💾 [COMPARISON] Table name:', PRODUCT_COMPATIBILITY_TABLE);

    // ✅ FIX: Use correct column names matching Supabase schema
    const comparisonData = {
      user_id: user.id,
      product_id_1: productAId,
      product_id_2: productBId
    };

    console.log('📝 [COMPARISON] Data to insert:', JSON.stringify(comparisonData, null, 2));

    const { data, error } = await supabase
      .from(PRODUCT_COMPATIBILITY_TABLE)
      .insert([comparisonData])
      .select()
      .single();

    if (error) {
      console.error('❌ [COMPARISON] Supabase error:', error);
      console.error('❌ [COMPARISON] Error message:', error.message);
      console.error('❌ [COMPARISON] Error code:', error.code);
      console.error('❌ [COMPARISON] Error details:', error.details);
      console.error('❌ [COMPARISON] Error hint:', error.hint);
      toast.error(t('savedComparison.saveError'));
      return null;
    }

    console.log('✅ [COMPARISON] Comparison saved successfully:', data);
    toast.success(t('savedComparison.created'));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('productComparisonsChanged'));
    }
    return data;

  } catch (error) {
    console.error('❌ [COMPARISON] Exception saving comparison:', error);
    console.error('❌ [COMPARISON] Exception type:', typeof error);
    console.error('❌ [COMPARISON] Exception details:', JSON.stringify(error, null, 2));
    toast.error(t('savedComparison.saveError'));
    return null;
  }
};

/**
 * Get all product comparisons for the current user
 */
export const getProductComparisons = async (): Promise<ProductComparison[]> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning empty comparisons');
    return [];
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return [];
    }

    console.log('📊 [COMPARISON] Fetching comparisons for user:', user.id);

    const { data, error } = await supabase
      .from(PRODUCT_COMPATIBILITY_TABLE)
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('❌ Error fetching comparisons:', error);
      toast.error(t('savedComparison.loadError'));
      return [];
    }

    console.log(`✅ [COMPARISON] Fetched ${data?.length || 0} comparisons from Supabase`);
    return data || [];

  } catch (error) {
    console.error('❌ Exception fetching comparisons:', error);
    toast.error(t('savedComparison.loadError'));
    return [];
  }
};

/**
 * Delete a product comparison
 */
export const deleteProductComparison = async (comparisonId: string): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, comparison NOT deleted');
    toast.error(t('savedComparison.deleteError'));
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated, cannot delete comparison');
      return false;
    }

    console.log('🗑️ [COMPARISON] Deleting comparison:', comparisonId);

    const { error } = await supabase
      .from(PRODUCT_COMPATIBILITY_TABLE)
      .delete()
      .eq('id', comparisonId)
      .eq('user_id', user.id);

    if (error) {
      console.error('❌ Error deleting comparison:', error);
      toast.error(t('savedComparison.deleteError'));
      return false;
    }

    console.log('✅ [COMPARISON] Comparison deleted successfully');
    toast.success(t('savedComparison.deleted'));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('productComparisonsChanged'));
    }
    return true;

  } catch (error) {
    console.error('❌ Exception deleting comparison:', error);
    toast.error(t('savedComparison.deleteError'));
    return false;
  }
};

// ============================================================================
// PRODUCTS - WITH BATCH OPERATIONS
// ============================================================================

/**
 * OPTIMIZED: Batch insert multiple products at once
 * Reduces database round trips from N to 1
 * ✅ ENFORCES subscription product limit before inserting
 * ✅ NEW: Include code_description field
 */
export const batchAddProducts = async (products: Omit<Product, 'id'>[]): Promise<Product[]> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, products NOT saved to cloud');
    return [];
  }

  try {
    const perfStart = performance.now();
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return [];
    }

    // ✅ ENFORCE PRODUCT LIMIT before inserting
    const limitCheck = await checkProductLimitDetailed();
    if (!limitCheck.allowed) {
      console.warn(`🚫 [LIMIT] Product limit reached: ${limitCheck.currentCount}/${limitCheck.limit}. Cannot add any products.`);
      return []; // Return empty - caller should check limit before calling
    }

    // If we can only add some products, truncate the list
    let productsToInsert = products;
    if (limitCheck.limit !== -1) {
      const canAdd = limitCheck.remaining;
      if (products.length > canAdd) {
        console.warn(`⚠️ [LIMIT] Can only add ${canAdd} of ${products.length} products (limit: ${limitCheck.limit}, current: ${limitCheck.currentCount})`);
        productsToInsert = products.slice(0, canAdd);
      }
    }

    if (productsToInsert.length === 0) {
      return [];
    }

    const dbProducts = productsToInsert.map(product => {
      const category = product.category || '';
      const extProduct = product as ProductWithExtendedFields;
      // Only include safe/core columns in the insert to avoid HTTP 400
      // when optional columns (unit_price, discounted_price, etc.) don't exist in DB yet.
      return {
        name: product.name,
        price: product.price,
        category: category,
        unit: product.unit || 'pz',
        supplier_id: product.supplier_id,
        vat_rate: product.vat_rate || extProduct.vatRate,
        code_description: product.code_description || '',
        user_id: user.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    });

    const { data, error } = await supabase
      .from('products')
      .insert(dbProducts)
      .select(PRODUCT_DB_COLUMNS_SAFE);

    invalidatePlanVisibilityCache();
    const perfEnd = performance.now();
    console.log(`⏱️ [DB] batchAddProducts: ${(perfEnd - perfStart).toFixed(0)}ms for ${productsToInsert.length} products`);

    if (error) {
      console.error('❌ Error batch adding products:', error);
      return [];
    }

    return (data || []).map(product => ({
      ...product,
      vatRate: product.vat_rate,
      unit_price: undefined,
      discounted_price: undefined,
      discount_percent: undefined,
      discount_amount: 0,
      price_difference: 0,
      code_description: product.code_description || '',
      updated_at: product.updated_at || product.created_at || new Date().toISOString(),
    }));

  } catch (error) {
    console.error('❌ Exception batch adding products:', error);
    return [];
  }
};

/**
 * ✅ NEW: Get product by ID to fetch old price
 */
export const getProductById = async (productId: string): Promise<Product | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured');
    return null;
  }

  try {
    const { data, error } = await supabase
      .from('products')
      .select(PRODUCT_DB_COLUMNS)
      .eq('id', productId)
      .single();

    if (error) {
      console.error('❌ Error fetching product:', error);
      return null;
    }

    if (!data) return null;
    const visible = await filterProductsForCurrentPlan([data]);
    if (!visible.length) return null;

    return {
      ...data,
      vatRate: data.vat_rate,
      unit_price: data.unit_price,
      discounted_price: data.discounted_price,
      discount_percent: data.discount_percent,
      discount_amount: data.discount_amount || 0,
      price_difference: data.price_difference || 0,
      code_description: data.code_description || '',
      updated_at: data.updated_at || data.created_at || new Date().toISOString(),
    };

  } catch (error) {
    console.error('❌ Exception fetching product:', error);
    return null;
  }
};

/**
 * OPTIMIZED: Batch update multiple products at once
 * REWRITTEN: Uses .update() per-product (not upsert) with full payload + safe-column fallback
 * Runs all updates in parallel with Promise.all for maximum speed
 * Gracefully handles missing optional columns (HTTP 400) by retrying with safe columns only
 */
export const batchUpdateProducts = async (updates: { id: string; updates: Partial<Product> }[]): Promise<Product[]> => {
  if (!isSupabaseConfigured()) {
    console.warn('Supabase not configured, products NOT updated');
    return [];
  }

  try {
    const perfStart = performance.now();
    // Strip price_history AND priceHistory (camelCase) from all updates to prevent HTTP 400
    updates = updates.map(u => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { price_history, priceHistory, ...cleanUpdates } = u.updates as Record<string, unknown>;
      void price_history;
      void priceHistory;
      return { id: u.id, updates: cleanUpdates };
    });
    const SAFE_COLS = 'id,name,price,category,supplier_id,vat_rate,unit,code_description,previous_price,created_at,updated_at';

    // Fetch old prices for price_difference calculation
    const productIds = updates.map(u => u.id);
    const { data: existingProducts } = await supabase
      .from('products')
      .select('id,name,price,supplier_id')
      .in('id', productIds);

    const oldProductsMap = new Map<string, { id: string; name: string; price: number; supplier_id: string }>();
    (existingProducts || []).forEach(p => oldProductsMap.set(p.id, p));

    // Process all updates in parallel
    const results = await Promise.all(updates.map(async ({ id, updates: productUpdates }) => {
      const extUpdates = productUpdates as ProductWithExtendedFields;
      const oldProduct = oldProductsMap.get(id);
      const newPrice = productUpdates.price;
      const oldPrice = oldProduct?.price;

      // Build FULL payload (includes optional columns that may not exist in DB)
      const fullPayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (productUpdates.name !== undefined) fullPayload.name = productUpdates.name;
      if (newPrice !== undefined) fullPayload.price = newPrice;
      if (productUpdates.category !== undefined) fullPayload.category = productUpdates.category || '';
      if (productUpdates.vat_rate !== undefined || extUpdates.vatRate !== undefined) {
        fullPayload.vat_rate = productUpdates.vat_rate ?? extUpdates.vatRate;
      }
      if (productUpdates.unit !== undefined) fullPayload.unit = productUpdates.unit;
      if (productUpdates.supplier_id !== undefined) fullPayload.supplier_id = productUpdates.supplier_id;
      if (productUpdates.code_description !== undefined) fullPayload.code_description = productUpdates.code_description;

      // previous_price: explicit or computed
      if ((productUpdates as Record<string, unknown>).previous_price !== undefined) {
        fullPayload.previous_price = (productUpdates as Record<string, unknown>).previous_price;
      } else if (newPrice !== undefined && oldPrice && oldPrice > 0 && !pricesEqual(newPrice, oldPrice)) {
        fullPayload.previous_price = oldPrice;
      }

      // IMPORTANT: optional columns (unit_price, discounted_price, discount_percent,
      // discount_amount, price_difference) are NOT included in fullPayload
      // to avoid HTTP 400 when those columns don't exist in the DB yet.
      // Compute price_difference locally for return value only (not sent in main payload).
      let computedPriceDiff = 0;
      if (newPrice !== undefined && oldPrice && oldPrice > 0) {
        computedPriceDiff = !pricesEqual(newPrice, oldPrice)
          ? Math.round(((newPrice - oldPrice) / oldPrice) * 10000) / 100
          : 0;
        if (!pricesEqual(newPrice, oldPrice)) {
          console.log('[PRICE DIFF] Product ' + id + ': ' + oldPrice + ' -> ' + newPrice + ' (' + computedPriceDiff + '%)');
        }
      }

      // Try full update first
      const { data: fullData, error: fullError } = await supabase
        .from('products')
        .update(fullPayload)
        .eq('id', id)
        .select(SAFE_COLS)
        .single();

      if (!fullError && fullData) {
        console.log('[UPDATE] Product ' + id + ' updated (full payload)');
        // Fire-and-forget: update optional columns separately (may not exist in DB)
        // ✅ FIX: Only write unit_price/discounted_price/discount_percent/discount_amount
        // when they are valid (> 0) to avoid overwriting good DB values with zeros from OCR.
        const optionalPayload: Record<string, unknown> = {};
        if (extUpdates.unit_price !== undefined && (extUpdates.unit_price as number) > 0) optionalPayload.unit_price = extUpdates.unit_price;
        if (extUpdates.discounted_price !== undefined && (extUpdates.discounted_price as number) > 0) optionalPayload.discounted_price = extUpdates.discounted_price;
        if (extUpdates.discount_percent !== undefined && (extUpdates.discount_percent as number) > 0) optionalPayload.discount_percent = extUpdates.discount_percent;
        if (extUpdates.discount_amount !== undefined && (extUpdates.discount_amount as number) > 0) optionalPayload.discount_amount = extUpdates.discount_amount;
        if (newPrice !== undefined && oldPrice !== undefined) optionalPayload.price_difference = computedPriceDiff;
        if (Object.keys(optionalPayload).length > 0) {
          supabase.from('products').update(optionalPayload).eq('id', id)
            .then(({ error: optErr }) => {
              if (optErr) console.warn('[optional cols] Some columns may not exist in DB:', optErr.message);
              else console.log('[optional cols] Updated for product', id);
            });
        }
        // ✅ FIX: Only inject unit_price/discounted_price/discount_percent from OCR
        // if they are valid (> 0), otherwise keep DB values to avoid overwriting with zeros.
        const validUnitPrice = extUpdates.unit_price && (extUpdates.unit_price as number) > 0;
        const validDiscountedPrice = extUpdates.discounted_price && (extUpdates.discounted_price as number) > 0;
        const validDiscountPercent = extUpdates.discount_percent && (extUpdates.discount_percent as number) > 0;
        const validDiscountAmount = extUpdates.discount_amount && (extUpdates.discount_amount as number) > 0;
        return {
          ...fullData,
          vatRate: fullData.vat_rate,
          ...(validUnitPrice ? { unit_price: extUpdates.unit_price } : {}),
          ...(validDiscountedPrice ? { discounted_price: extUpdates.discounted_price } : {}),
          ...(validDiscountPercent ? { discount_percent: extUpdates.discount_percent } : {}),
          discount_amount: validDiscountAmount ? extUpdates.discount_amount : 0,
          price_difference: computedPriceDiff,
          updated_at: fullData.updated_at || new Date().toISOString(),
        } as Product;
      }
      // Fallback: full update failed, try safe columns only
      const safePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (productUpdates.name !== undefined) safePayload.name = productUpdates.name;
      if (productUpdates.price !== undefined) safePayload.price = productUpdates.price;
      if (productUpdates.category !== undefined) safePayload.category = productUpdates.category || '';
      if (productUpdates.vat_rate !== undefined || extUpdates.vatRate !== undefined) {
        safePayload.vat_rate = productUpdates.vat_rate ?? extUpdates.vatRate;
      }
      if (productUpdates.unit !== undefined) safePayload.unit = productUpdates.unit;
      if (productUpdates.supplier_id !== undefined) safePayload.supplier_id = productUpdates.supplier_id;
      if (productUpdates.code_description !== undefined) safePayload.code_description = productUpdates.code_description;
      // ✅ FIX: include previous_price in safePayload
      if ((productUpdates as Record<string, unknown>).previous_price !== undefined) {
        safePayload.previous_price = (productUpdates as Record<string, unknown>).previous_price;
      } else if (newPrice !== undefined && oldPrice && oldPrice > 0 && !pricesEqual(newPrice, oldPrice)) {
        safePayload.previous_price = oldPrice;
      }

      const { data: safeData, error: safeError } = await supabase
        .from('products')
        .update(safePayload)
        .eq('id', id)
        .select(SAFE_COLS)
        .single();

      if (!safeError && safeData) {
        console.log('[UPDATE] Product ' + id + ' updated (safe payload fallback)');
        return {
          ...safeData,
          vatRate: safeData.vat_rate,
          price_difference: computedPriceDiff,
          updated_at: safeData.updated_at || new Date().toISOString(),
        } as Product;
      }

      console.error('[UPDATE] Failed to update product ' + id + ':', safeError?.message);
      return null;
    }));

    const perfEnd = performance.now();
    console.log('[DB] batchUpdateProducts: ' + (perfEnd - perfStart).toFixed(0) + 'ms for ' + updates.length + ' products');

    return results.filter(Boolean) as Product[];

  } catch (error) {
    console.error('Exception batch updating products:', error);
    return [];
  }
};
export const addProduct = async (product: Omit<Product, 'id'>): Promise<Product | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, product NOT saved to cloud');
    toast.error('❌ Supabase non configurato. Impossibile salvare il prodotto.');
    return null;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      toast.error('❌ Utente non autenticato. Effettua il login.');
      return null;
    }

    // ✅ ENFORCE PRODUCT LIMIT before inserting
    const limitCheck = await checkProductLimitDetailed();
    if (!limitCheck.allowed) {
      console.warn(`🚫 [LIMIT] Product limit reached: ${limitCheck.currentCount}/${limitCheck.limit}. Cannot add product.`);
      // Don't toast here - let the caller handle the UI message
      return null;
    }

    const category = product.category || '';
    const extProduct = product as ProductWithExtendedFields;

    const dbProduct = {
      name: product.name,
      price: product.price,
      category: category,
      unit_price: extProduct.unit_price,
      discounted_price: extProduct.discounted_price,
      discount_percent: extProduct.discount_percent,
      discount_amount: extProduct.discount_amount || 0,
      unit: product.unit || 'pz',
      supplier_id: product.supplier_id,
      vat_rate: product.vat_rate || extProduct.vatRate,
      price_difference: 0, // New product has no price change
      code_description: product.code_description || '',
      user_id: user.id,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('products')
      .insert([dbProduct])
      .select(PRODUCT_DB_COLUMNS)
      .single();

    if (error) {
      console.error('❌ Error adding product:', error);
      toast.error(`❌ Errore salvando prodotto: ${error.message}`);
      return null;
    }

    return {
      ...data,
      vatRate: data.vat_rate,
      price_difference: data.price_difference || 0,
      code_description: data.code_description || '',
      updated_at: data.updated_at || data.created_at || new Date().toISOString(),
    };

  } catch (error) {
    console.error('❌ Exception adding product:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};


// ✅ NEW: Find product by code_description + supplier_id (most reliable matching)
export const getProductByCode = async (codeDescription: string, supplierId?: string): Promise<Product | null> => {
  if (!isSupabaseConfigured() || !codeDescription?.trim()) return null;
  try {
    const user = await getCurrentUser();
    if (!user) return null;
    // ✅ FIX: Use safe columns to avoid DB errors for columns not yet migrated
    const SAFE_COLS = 'id,name,price,category,supplier_id,vat_rate,unit,code_description,previous_price,created_at,updated_at';
    let query = supabase
      .from('products')
      .select(SAFE_COLS)
      .eq('user_id', user.id)
      .ilike('code_description', codeDescription.trim());
    if (supplierId) {
      query = query.eq('supplier_id', supplierId);
    }
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) {
      console.error('❌ getProductByCode DB error:', error.message);
      return null;
    }
    if (!data) return null;
    const visible = await filterProductsForCurrentPlan([data]);
    if (!visible.length) return null;
    return {
      id: data.id,
      name: data.name,
      price: data.price,
      category: data.category || '',
      supplier_id: data.supplier_id,
      vat_rate: data.vat_rate,
      vatRate: data.vat_rate,
      unit: data.unit,
      code_description: data.code_description || '',
      previous_price: data.previous_price,
      created_at: data.created_at,
      updated_at: data.updated_at,
    } as Product;
  } catch (e) {
    console.error('❌ getProductByCode error:', e);
    return null;
  }
};

/**
 * BATCH: Fetch all products for a given supplier (or all user products) in ONE DB call.
 * Used by handleFileUpload to replace per-product sequential DB lookups.
 */
export const getProductsBySupplier = async (supplierId?: string): Promise<Product[]> => {
  if (!isSupabaseConfigured()) return [];
  try {
    const user = await getCurrentUser();
    if (!user) return [];
    const SAFE_COLS = 'id,name,price,unit_price,discounted_price,discount_amount,discount_percent,category,supplier_id,vat_rate,unit,code_description,previous_price,created_at,updated_at';
    let query = supabase
      .from('products')
      .select(SAFE_COLS)
      .eq('user_id', user.id);
    if (supplierId) {
      query = query.eq('supplier_id', supplierId);
    }
    const { data, error } = await query;
    if (error) {
      console.error('❌ getProductsBySupplier DB error:', error.message);
      return [];
    }
    const mapped = (data || []).map(p => ({
      id: p.id,
      name: p.name,
      price: p.price,
      unit_price: p.unit_price,
      discounted_price: p.discounted_price,
      discount_amount: p.discount_amount,
      discount_percent: p.discount_percent,
      category: p.category || '',
      supplier_id: p.supplier_id,
      vat_rate: p.vat_rate,
      vatRate: p.vat_rate,
      unit: p.unit,
      code_description: p.code_description || '',
      previous_price: p.previous_price,
      created_at: p.created_at,
      updated_at: p.updated_at,
    } as Product));
    return filterProductsForCurrentPlan(mapped);
  } catch (e) {
    console.error('❌ getProductsBySupplier error:', e);
    return [];
  }
};

export const getProductByName = async (name: string, supplierId?: string): Promise<Product | null> => {
  if (!isSupabaseConfigured() || !name?.trim()) return null;
  try {
    const user = await getCurrentUser();
    if (!user) return null;
    // ✅ FIX: Use safe columns to avoid DB errors for columns not yet migrated
    const SAFE_COLS = 'id,name,price,category,supplier_id,vat_rate,unit,code_description,previous_price,created_at,updated_at';
    let query = supabase
      .from('products')
      .select(SAFE_COLS)
      .eq('user_id', user.id)
      .ilike('name', name.trim());
    if (supplierId) {
      query = query.eq('supplier_id', supplierId);
    }
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) {
      console.error('❌ getProductByName DB error:', error.message);
      return null;
    }
    if (!data) return null;
    const visible = await filterProductsForCurrentPlan([data]);
    if (!visible.length) return null;
    return {
      id: data.id,
      name: data.name,
      price: data.price,
      category: data.category || '',
      supplier_id: data.supplier_id,
      vat_rate: data.vat_rate,
      vatRate: data.vat_rate,
      unit: data.unit,
      code_description: data.code_description || '',
      previous_price: data.previous_price,
      created_at: data.created_at,
      updated_at: data.updated_at,
    } as Product;
  } catch (e) {
    console.error('❌ getProductByName error:', e);
    return null;
  }
};

export const getProducts = async (): Promise<Product[]> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning empty products');
    return [];
  }

  try {
    const perfStart = performance.now();
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return [];
    }

    console.log('🔍 [DATABASE] getProducts called - fetching from Supabase...');

    let { data, error } = await supabase
      .from('products')
      .select(PRODUCT_DB_COLUMNS)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('⚠️ getProducts full column select failed, retrying with safe columns:', error.message);
      const fallback = await supabase
        .from('products')
        .select(PRODUCT_DB_COLUMNS_SAFE)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      data = fallback.data as typeof data;
      error = fallback.error;
    }

    const perfEnd = performance.now();
    console.log(`⏱️ [DB] getProducts: ${(perfEnd - perfStart).toFixed(0)}ms for ${data?.length || 0} products`);

    if (error) {
      console.error('❌ Error fetching products:', error);
      toast.error(`❌ Errore caricando prodotti: ${error.message}`);
      return [];
    }

    // 🔥 FIX: Ensure all products have updated_at field
    const productsWithUpdatedAt = (data || []).map(product => {
      const result = {
        ...product,
        vatRate: product.vat_rate,
        unit_price: product.unit_price,
        discounted_price: product.discounted_price,
        discount_percent: product.discount_percent,
        discount_amount: product.discount_amount || 0,
        price_difference: product.price_difference || 0,
        code_description: product.code_description || '',
        // If updated_at is missing, use created_at or current timestamp
        updated_at: product.updated_at || product.created_at || new Date().toISOString()
      };
      
      console.log(`🔍 [DATABASE] Product "${product.name}":`, {
        has_updated_at: !!product.updated_at,
        updated_at_value: result.updated_at,
        created_at: product.created_at
      });
      
      return result;
    });

    // Deduplicate only true duplicates: same normalized name + supplier.
    // Distinct products that share a supplier code must remain visible.
    const dedupedProducts = dedupeCatalogProducts(productsWithUpdatedAt);
    if (dedupedProducts.length < productsWithUpdatedAt.length) {
      console.log(`🔥 [DEDUP] Removed ${productsWithUpdatedAt.length - dedupedProducts.length} duplicate products`);
    }

    const visibleProducts = await filterProductsForCurrentPlan(dedupedProducts);
    console.log(`🔍 [DATABASE] Returning ${visibleProducts.length} visible products with updated_at fixed`);
    return visibleProducts;

  } catch (error) {
    console.error('❌ Exception fetching products:', error);
    toast.error(`❌ Errore imprevisto caricando prodotti: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return [];
  }
};

export const saveProducts = async (products: Product[]): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, products NOT saved');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    // Use .update() with safe columns only (no upsert) to avoid HTTP 400
    // from optional columns that may not exist in the DB yet.
    const results = await Promise.all(products.map(async (product) => {
      const extProduct = product as ProductWithExtendedFields;
      const safePayload = {
        name: product.name,
        price: product.price,
        category: product.category || '',
        unit: product.unit || 'pz',
        supplier_id: product.supplier_id,
        vat_rate: product.vat_rate || extProduct.vatRate,
        code_description: product.code_description || '',
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('products')
        .update(safePayload)
        .eq('id', product.id)
        .eq('user_id', user.id);

      if (error) {
        console.error('❌ Error saving product:', error);
        return false;
      }
      return true;
    }));

    const allOk = results.every(r => r === true);
    if (!allOk) {
      toast.error('❌ Errore salvando alcuni prodotti');
    }
    return allOk;

  } catch (error) {
    console.error('❌ Exception saving products:', error);
    toast.error(`❌ Errore imprevisto salvando prodotti: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

export const updateProduct = async (id: string, updates: Partial<Product>): Promise<Product | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, product NOT updated');
    toast.error('❌ Supabase non configurato. Impossibile aggiornare il prodotto.');
    return null;
  }

  try {
    // Strip price_history to prevent HTTP 400
    const { price_history: _ph, ...safeUpdates } = updates as Record<string, unknown>;
    updates = safeUpdates as Partial<Product>;

    // ✅ STEP 1: Fetch old product data if price is being updated
    let priceDifference = 0;
    let oldProduct: Product | null = null;
    
    if (updates.price !== undefined) {
      const explicitPrevPrice = (updates as Record<string, unknown>).previous_price as number | undefined;
      if (explicitPrevPrice !== undefined && explicitPrevPrice > 0) {
        // Fast path: previous_price already provided (e.g. from invoice save) — skip extra DB fetch
        oldProduct = { price: explicitPrevPrice } as Product;
        if (!pricesEqual(updates.price, explicitPrevPrice)) {
          priceDifference = Math.round(((updates.price - explicitPrevPrice) / explicitPrevPrice) * 10000) / 100;
          console.log(`💰 [PRICE DIFF] Invoice update for product ${id}: ${explicitPrevPrice} → ${updates.price} (${priceDifference > 0 ? '+' : ''}${priceDifference}%)`);
        }
      } else {
        // Slow path: manual update — fetch from DB to compute diff
        oldProduct = await getProductById(id);
        if (oldProduct && oldProduct.price > 0 && !pricesEqual(updates.price, oldProduct.price)) {
          priceDifference = Math.round(((updates.price - oldProduct.price) / oldProduct.price) * 10000) / 100;
          console.log(`💰 [PRICE DIFF] Manual update for product ${id}: ${oldProduct.price} → ${updates.price} (${priceDifference > 0 ? '+' : ''}${priceDifference}%)`);
        }
      }
    }

    const dbUpdates: Record<string, unknown> = {};
    const extUpdates = updates as ProductWithExtendedFields;
    
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.price !== undefined) {
      dbUpdates.price = updates.price;
      // price_difference goes to the optional fire-and-forget path below to avoid HTTP 400
      dbUpdates.updated_at = new Date().toISOString();
    }
    if (updates.category !== undefined) dbUpdates.category = updates.category || '';
    // unit_price, discounted_price, discount_percent, discount_amount are optional columns
    // that may not exist in the DB yet — handled in the fire-and-forget path below.
    if (updates.unit !== undefined) dbUpdates.unit = updates.unit;
    if (updates.supplier_id !== undefined) dbUpdates.supplier_id = updates.supplier_id;
    if (updates.vat_rate !== undefined || extUpdates.vatRate !== undefined) {
      dbUpdates.vat_rate = updates.vat_rate || extUpdates.vatRate;
    }
    if (updates.code_description !== undefined) dbUpdates.code_description = updates.code_description;
    // ✅ FIX: persist previous_price when provided
    if ((updates as Record<string, unknown>).previous_price !== undefined) {
      dbUpdates.previous_price = (updates as Record<string, unknown>).previous_price;
    } else if (updates.price !== undefined && oldProduct && !pricesEqual(updates.price, oldProduct.price)) {
      // Auto-set previous_price when price changes
      dbUpdates.previous_price = oldProduct.price;
    }

    // ✅ FIX: Use SAFE columns first to avoid HTTP 400 when optional columns don't exist
    const { data, error } = await supabase
    .from('products')
    .update(dbUpdates)
    .eq('id', id)
    .select(PRODUCT_DB_COLUMNS_SAFE)
    .single();

    if (error) {
      console.error('❌ Error updating product:', error);
      toast.error(`❌ Errore aggiornando prodotto: ${error.message}`);
      return null;
    }

    // Fire-and-forget: update optional columns separately (may not exist in DB)
    const optionalPayload: Record<string, unknown> = {};
    if ((updates as Record<string, unknown>).unit_price !== undefined) optionalPayload.unit_price = (updates as Record<string, unknown>).unit_price;
    if ((updates as Record<string, unknown>).discounted_price !== undefined) optionalPayload.discounted_price = (updates as Record<string, unknown>).discounted_price;
    if ((updates as Record<string, unknown>).discount_percent !== undefined) optionalPayload.discount_percent = (updates as Record<string, unknown>).discount_percent;
    if ((updates as Record<string, unknown>).discount_amount !== undefined) optionalPayload.discount_amount = (updates as Record<string, unknown>).discount_amount;
    if (updates.price !== undefined) optionalPayload.price_difference = priceDifference;
    if ((updates as Record<string, unknown>).price_difference !== undefined) {
      optionalPayload.price_difference = (updates as Record<string, unknown>).price_difference;
    }
    if (Object.keys(optionalPayload).length > 0) {
      supabase.from('products').update(optionalPayload).eq('id', id)
        .then(({ error: optErr }) => {
          if (optErr) console.warn('[optional cols] Some columns may not exist in DB:', optErr.message);
          else console.log('[optional cols] Updated for product', id);
        });
    }

    // ✅ STEP 2: Track price change in price_history (async, don't wait)
    if (updates.price !== undefined && oldProduct && priceDifference !== 0) {
      // Get supplier name
      const { data: supplierData } = await supabase
        .from('suppliers')
        .select('name')
        .eq('id', oldProduct.supplier_id)
        .single();
      
      const supplierName = supplierData?.name || 'Unknown Supplier';
      
      PriceHistoryService.trackPriceChange(
        id,
        oldProduct.name,
        supplierName,
        oldProduct.price,
        updates.price
      ).catch(err => {
        console.error('❌ Error tracking price history:', err);
      });
    }

    return {
      ...data,
      vatRate: data.vat_rate,
      price_difference: (updates as Record<string, unknown>).price_difference ?? (priceDifference || data.price_difference || 0),
      code_description: data.code_description || '',
      previous_price: data.previous_price,
      updated_at: data.updated_at || data.created_at || new Date().toISOString(),
      // ✅ FIX: Explicitly map discounted_price and unit_price so they are never
      // lost when the DB returns a stale/null value — fall back to the updates we sent.
      discounted_price: data.discounted_price ?? (updates as Record<string, unknown>).discounted_price ?? data.price,
      unit_price: data.unit_price ?? (updates as Record<string, unknown>).unit_price ?? data.price,
    };

  } catch (error) {
    console.error('❌ Exception updating product:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};

export const deleteProduct = async (id: string): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, product NOT deleted');
    toast.error('❌ Supabase non configurato. Impossibile eliminare il prodotto.');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated, cannot delete product');
      toast.error('❌ Utente non autenticato. Impossibile eliminare il prodotto.');
      return false;
    }

    console.log(`🗑️ [DELETE] Deleting product ${id} for user ${user.id}...`);

    const { error, count } = await supabase
      .from('products')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) {
      console.error('❌ Error deleting product:', error);
      toast.error(`❌ Errore eliminando prodotto: ${error.message}`);
      return false;
    }

    console.log(`✅ [DELETE] Product ${id} deleted successfully (count: ${count})`);

    // ✅ Verify deletion
    const { data: verifyData } = await supabase
      .from('products')
      .select('id')
      .eq('id', id)
      .eq('user_id', user.id);

    if (verifyData && verifyData.length > 0) {
      console.error(`❌ [DELETE] VERIFICATION FAILED: Product ${id} still exists in database!`);
      toast.error('❌ Il prodotto non è stato eliminato dal database. Riprova.');
      return false;
    }

    console.log(`✅ [DELETE] Verification passed: Product ${id} no longer in database`);
    return true;

  } catch (error) {
    console.error('❌ Exception deleting product:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

// ============================================================================
// SUPPLIERS
// ============================================================================

export const addSupplier = async (supplier: Omit<Supplier, 'id'>): Promise<Supplier | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, supplier NOT saved');
    toast.error('❌ Supabase non configurato. Impossibile salvare il fornitore.');
    return null;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      toast.error('❌ Utente non autenticato. Effettua il login.');
      return null;
    }

    // 🔍 DETAILED LOGGING: Log exactly what data is being saved
    console.log('💾 [ADD SUPPLIER] ===== SAVING SUPPLIER TO DATABASE =====');
    console.log('💾 [ADD SUPPLIER] Supplier name:', supplier.name);
    console.log('💾 [ADD SUPPLIER] Phone:', supplier.phone || '(empty)');
    console.log('💾 [ADD SUPPLIER] Mobile:', supplier.mobile || '(empty)');
    console.log('💾 [ADD SUPPLIER] Email:', supplier.email || '(empty)');
    console.log('💾 [ADD SUPPLIER] Address:', supplier.address || '(empty)');
    console.log('💾 [ADD SUPPLIER] User ID:', user.id);
    console.log('💾 [ADD SUPPLIER] Full supplier object:', JSON.stringify(supplier, null, 2));

    const { data, error } = await supabase
      .from('suppliers')
      .insert([
        {
          ...supplier,
          user_id: user.id,
          created_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (error) {
      console.error('❌ [ADD SUPPLIER] Supabase error:', error);
      console.error('❌ [ADD SUPPLIER] Error message:', error.message);
      console.error('❌ [ADD SUPPLIER] Error code:', error.code);
      console.error('❌ [ADD SUPPLIER] Error details:', error.details);
      toast.error(`❌ Errore salvando fornitore: ${error.message}`);
      return null;
    }

    console.log('✅ [ADD SUPPLIER] Supplier saved successfully to database!');
    console.log('✅ [ADD SUPPLIER] Saved supplier ID:', data.id);
    console.log('✅ [ADD SUPPLIER] Saved supplier name:', data.name);
    console.log('✅ [ADD SUPPLIER] Saved phone:', data.phone || '(empty)');
    console.log('✅ [ADD SUPPLIER] Saved mobile:', data.mobile || '(empty)');
    console.log('✅ [ADD SUPPLIER] Saved email:', data.email || '(empty)');
    console.log('✅ [ADD SUPPLIER] Saved address:', data.address || '(empty)');
    console.log('✅ [ADD SUPPLIER] Full saved data:', JSON.stringify(data, null, 2));
    console.log('💾 [ADD SUPPLIER] ========================================');

    return data;

  } catch (error) {
    console.error('❌ [ADD SUPPLIER] Exception:', error);
    console.error('❌ [ADD SUPPLIER] Exception type:', typeof error);
    console.error('❌ [ADD SUPPLIER] Exception details:', JSON.stringify(error, null, 2));
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};

export const getSuppliers = async (): Promise<Supplier[]> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning empty suppliers');
    return [];
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return [];
    }

    const { data, error } = await supabase
      .from('suppliers')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('❌ Error fetching suppliers:', error);
      toast.error(`❌ Errore caricando fornitori: ${error.message}`);
      return [];
    }

    return data || [];

  } catch (error) {
    console.error('❌ Exception fetching suppliers:', error);
    toast.error(`❌ Errore imprevisto caricando fornitori: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return [];
  }
};

export const saveSuppliers = async (suppliers: Supplier[]): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, suppliers NOT saved');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    // Deduplicate suppliers by normalized name before saving
    const normalizeSupplierName = (name: string): string => {
      return name.toLowerCase().trim()
        .replace(/\b(s\.r\.l\.?|srl|s\.p\.a\.?|spa|s\.n\.c\.?|snc|s\.a\.s\.?|sas|ltd|llc|inc|s\.l\.?|s\.a\.?)\b/gi, '')
        .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const seenNames = new Map<string, Supplier>();
    for (const supplier of suppliers) {
      const key = normalizeSupplierName(supplier.name);
      if (!seenNames.has(key)) {
        seenNames.set(key, supplier);
      } else {
        console.log(`⚠️ [DEDUP] Skipping duplicate supplier: "${supplier.name}" (matches "${seenNames.get(key)!.name}")`);
      }
    }
    const deduplicatedSuppliers = Array.from(seenNames.values());

    for (const supplier of deduplicatedSuppliers) {
      const { error } = await supabase
        .from('suppliers')
        .upsert(
          {
            ...supplier,
            user_id: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );

      if (error) {
        console.error('❌ Error saving supplier:', error);
        toast.error(`❌ Errore salvando fornitore "${supplier.name}": ${error.message}`);
        return false;
      }
    }

    return true;

  } catch (error) {
    console.error('❌ Exception saving suppliers:', error);
    toast.error(`❌ Errore imprevisto salvando fornitori: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

export const updateSupplier = async (id: string, updates: Partial<Supplier>): Promise<Supplier | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, supplier NOT updated');
    toast.error('❌ Supabase non configurato. Impossibile aggiornare il fornitore.');
    return null;
  }

  try {
    // 🔍 DETAILED LOGGING: Log exactly what data is being updated
    console.log('🔄 [UPDATE SUPPLIER] ===== UPDATING SUPPLIER IN DATABASE =====');
    console.log('🔄 [UPDATE SUPPLIER] Supplier ID:', id);
    console.log('🔄 [UPDATE SUPPLIER] Updates object:', JSON.stringify(updates, null, 2));
    if (updates.phone !== undefined) console.log('🔄 [UPDATE SUPPLIER] New phone:', updates.phone || '(empty)');
    if (updates.mobile !== undefined) console.log('🔄 [UPDATE SUPPLIER] New mobile:', updates.mobile || '(empty)');
    if (updates.email !== undefined) console.log('🔄 [UPDATE SUPPLIER] New email:', updates.email || '(empty)');
    if (updates.address !== undefined) console.log('🔄 [UPDATE SUPPLIER] New address:', updates.address || '(empty)');

    const { data, error } = await supabase
    .from('suppliers')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

    if (error) {
      console.error('❌ [UPDATE SUPPLIER] Supabase error:', error);
      console.error('❌ [UPDATE SUPPLIER] Error message:', error.message);
      toast.error(`❌ Errore aggiornando fornitore: ${error.message}`);
      return null;
    }

    console.log('✅ [UPDATE SUPPLIER] Supplier updated successfully!');
    console.log('✅ [UPDATE SUPPLIER] Updated supplier ID:', data.id);
    console.log('✅ [UPDATE SUPPLIER] Updated phone:', data.phone || '(empty)');
    console.log('✅ [UPDATE SUPPLIER] Updated mobile:', data.mobile || '(empty)');
    console.log('✅ [UPDATE SUPPLIER] Updated email:', data.email || '(empty)');
    console.log('✅ [UPDATE SUPPLIER] Full updated data:', JSON.stringify(data, null, 2));
    console.log('🔄 [UPDATE SUPPLIER] ========================================');

    return data;

  } catch (error) {
    console.error('❌ [UPDATE SUPPLIER] Exception:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};

export const deleteSupplier = async (id: string): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, supplier NOT deleted');
    toast.error('❌ Supabase non configurato. Impossibile eliminare il fornitore.');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated, cannot delete supplier');
      toast.error('❌ Utente non autenticato. Impossibile eliminare il fornitore.');
      return false;
    }

    console.log(`🗑️ [DELETE] Deleting supplier ${id} for user ${user.id}...`);

    const { error } = await supabase
      .from('suppliers')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) {
      console.error('❌ Error deleting supplier:', error);
      toast.error(`❌ Errore eliminando fornitore: ${error.message}`);
      return false;
    }

    console.log(`✅ [DELETE] Supplier ${id} deleted successfully`);
    return true;

  } catch (error) {
    console.error('❌ Exception deleting supplier:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

// ============================================================================
// ORDERS
// ============================================================================

export const addOrder = async (order: Omit<Order, 'id'>): Promise<Order | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, order NOT saved');
    toast.error('❌ Supabase non configurato. Impossibile salvare l\'ordine.');
    return null;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      toast.error('❌ Utente non autenticato. Effettua il login.');
      return null;
    }

    const { data, error } = await supabase
      .from('orders')
      .insert([
        {
          ...order,
          user_id: user.id,
          created_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (error) {
      console.error('❌ Error adding order:', error);
      toast.error(`❌ Errore salvando ordine: ${error.message}`);
      return null;
    }

    return data;

  } catch (error) {
    console.error('❌ Exception adding order:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};

export const getOrders = async (): Promise<Order[]> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning empty orders');
    return [];
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return [];
    }

    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .eq('user_id', user.id)
      .neq('status', 'draft')
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('❌ Error fetching orders:', error);
      toast.error(`❌ Errore caricando ordini: ${error.message}`);
      return [];
    }

    return data || [];

  } catch (error) {
    console.error('❌ Exception fetching orders:', error);
    toast.error(`❌ Errore imprevisto caricando ordini: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return [];
  }
};

export const saveOrders = async (orders: Order[]): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, orders NOT saved');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    for (const order of orders) {
      const { error } = await supabase
        .from('orders')
        .upsert(
          {
            ...order,
            user_id: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );

      if (error) {
        console.error('❌ Error saving order:', error);
        toast.error(`❌ Errore salvando ordine: ${error.message}`);
        return false;
      }
    }

    return true;

  } catch (error) {
    console.error('❌ Exception saving orders:', error);
    toast.error(`❌ Errore imprevisto salvando ordini: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

export const updateOrder = async (id: string, updates: Partial<Order>): Promise<Order | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, order NOT updated');
    toast.error('❌ Supabase non configurato. Impossibile aggiornare l\'ordine.');
    return null;
  }

  try {
    const { data, error } = await supabase
    .from('orders')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

    if (error) {
      console.error('❌ Error updating order:', error);
      toast.error(`❌ Errore aggiornando ordine: ${error.message}`);
      return null;
    }

    return data;

  } catch (error) {
    console.error('❌ Exception updating order:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};

export const deleteOrder = async (id: string): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, order NOT deleted');
    toast.error('❌ Supabase non configurato. Impossibile eliminare l\'ordine.');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated, cannot delete order');
      toast.error('❌ Utente non autenticato. Impossibile eliminare l\'ordine.');
      return false;
    }

    console.log(`🗑️ [DELETE] Deleting order ${id} for user ${user.id}...`);

    const { error } = await supabase
      .from('orders')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) {
      console.error('❌ Error deleting order:', error);
      toast.error(`❌ Errore eliminando ordine: ${error.message}`);
      return false;
    }

    console.log(`✅ [DELETE] Order ${id} deleted successfully`);
    return true;

  } catch (error) {
    console.error('❌ Exception deleting order:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

// ============================================================================
// DRAFT ORDERS
// ============================================================================

export const saveDraftOrder = async (orderItems: OrderItem[], temporaryOcrProducts: Product[] = []): Promise<boolean> => {
  const draftData: DraftOrderData = {
    orderItems,
    temporaryOcrProducts,
    timestamp: new Date().toISOString()
  };

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, saving draft to localStorage');
    localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draftData));
    return true;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated, saving to localStorage');
      localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draftData));
      return true;
    }

    const draftId = `${user.id}${DRAFT_ID_SUFFIX}`;

    const { error } = await supabase
      .from('draft_orders')
      .upsert({
        id: draftId,
        user_id: user.id,
        order_items: orderItems,
        temporary_ocr_products: temporaryOcrProducts,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });

    if (error) {
      console.error('❌ Error saving draft order to Supabase:', error);
      localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draftData));
      return false;
    }

    localStorage.removeItem(LOCAL_DRAFT_KEY);
    return true;

  } catch (error) {
    console.error('❌ Exception saving draft order:', error);
    localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draftData));
    return false;
  }
};

export const getDraftOrder = async (): Promise<DraftOrderData | null> => {
  const localDraft = localStorage.getItem(LOCAL_DRAFT_KEY);
  if (localDraft) {
    try {
      const parsed = JSON.parse(localDraft);
      return parsed;
    } catch (error) {
      console.error('❌ Error parsing localStorage draft:', error);
    }
  }

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, no draft found');
    return null;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return null;
    }

    const draftId = `${user.id}${DRAFT_ID_SUFFIX}`;

    const { data, error } = await supabase
      .from('draft_orders')
      .select('*')
      .eq('id', draftId)
      .maybeSingle();

    if (error) {
      console.error('❌ Error fetching draft order:', error);
      return null;
    }

    if (!data) {
      return null;
    }

    const draftData: DraftOrderData = {
      orderItems: data.order_items || [],
      temporaryOcrProducts: data.temporary_ocr_products || [],
      timestamp: data.updated_at
    };

    return draftData;

  } catch (error) {
    console.error('❌ Exception fetching draft order:', error);
    return null;
  }
};

export const clearDraftOrder = async (): Promise<boolean> => {
  localStorage.removeItem(LOCAL_DRAFT_KEY);

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, localStorage draft cleared');
    return true;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return true;
    }

    const draftId = `${user.id}${DRAFT_ID_SUFFIX}`;

    const { error } = await supabase
      .from('draft_orders')
      .delete()
      .eq('id', draftId);

    if (error) {
      console.error('❌ Error deleting draft order:', error);
      return false;
    }

    return true;

  } catch (error) {
    console.error('❌ Exception clearing draft order:', error);
    return false;
  }
};

// ============================================================================
// CANCELLED DRAFT ORDERS
// ============================================================================

export const saveCancelledDraft = async (orderItems: OrderItem[], temporaryOcrProducts: Product[] = []): Promise<boolean> => {
  const cancelledData = {
    orderItems,
    temporaryOcrProducts,
    timestamp: new Date().toISOString()
  };

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, saving cancelled draft to localStorage');
    localStorage.setItem(LOCAL_CANCELLED_KEY, JSON.stringify(cancelledData));
    return true;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated, saving to localStorage');
      localStorage.setItem(LOCAL_CANCELLED_KEY, JSON.stringify(cancelledData));
      return true;
    }

    const cancelledId = `${user.id}${CANCELLED_DRAFT_ID_SUFFIX}`;

    const { error } = await supabase
      .from('cancelled_draft_orders')
      .upsert({
        id: cancelledId,
        user_id: user.id,
        order_items: orderItems,
        temporary_ocr_products: temporaryOcrProducts,
        cancelled_at: new Date().toISOString(),
      }, { onConflict: 'id' });

    if (error) {
      console.error('❌ Error saving cancelled draft:', error);
      localStorage.setItem(LOCAL_CANCELLED_KEY, JSON.stringify(cancelledData));
      return false;
    }

    localStorage.removeItem(LOCAL_CANCELLED_KEY);
    return true;

  } catch (error) {
    console.error('❌ Exception saving cancelled draft:', error);
    localStorage.setItem(LOCAL_CANCELLED_KEY, JSON.stringify(cancelledData));
    return false;
  }
};

export const getCancelledDraft = async (): Promise<DraftOrderData | null> => {
  const localCancelled = localStorage.getItem(LOCAL_CANCELLED_KEY);
  if (localCancelled) {
    try {
      const parsed = JSON.parse(localCancelled);
      return parsed;
    } catch (error) {
      console.error('❌ Error parsing localStorage cancelled draft:', error);
    }
  }

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, no cancelled draft found');
    return null;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return null;
    }

    const cancelledId = `${user.id}${CANCELLED_DRAFT_ID_SUFFIX}`;

    const { data, error } = await supabase
      .from('cancelled_draft_orders')
      .select('*')
      .eq('id', cancelledId)
      .maybeSingle();

    if (error) {
      console.error('❌ Error fetching cancelled draft:', error);
      return null;
    }

    if (!data) {
      return null;
    }

    const cancelledData: DraftOrderData = {
      orderItems: data.order_items || [],
      temporaryOcrProducts: data.temporary_ocr_products || [],
      timestamp: data.cancelled_at
    };

    return cancelledData;

  } catch (error) {
    console.error('❌ Exception fetching cancelled draft:', error);
    return null;
  }
};

export const clearCancelledDraft = async (): Promise<boolean> => {
  localStorage.removeItem(LOCAL_CANCELLED_KEY);

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, localStorage cancelled draft cleared');
    return true;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return true;
    }

    const cancelledId = `${user.id}${CANCELLED_DRAFT_ID_SUFFIX}`;

    const { error } = await supabase
      .from('cancelled_draft_orders')
      .delete()
      .eq('id', cancelledId);

    if (error) {
      console.error('❌ Error deleting cancelled draft:', error);
      return false;
    }

    return true;

  } catch (error) {
    console.error('❌ Exception clearing cancelled draft:', error);
    return false;
  }
};

// ============================================================================
// INVOICES
// ============================================================================

function convertDateToISO(dateStr: string): string {
  if (!dateStr) return new Date().toISOString().split('T')[0];
  
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr;
  }
  
  const parts = dateStr.split('/');
  if (parts.length === 3) {
    const [day, month, year] = parts;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  
  return new Date().toISOString().split('T')[0];
}

export const addInvoice = async (invoice: Omit<Invoice, 'id'>): Promise<Invoice | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, invoice NOT saved');
    toast.error('❌ Supabase non configurato. Impossibile salvare la fattura.');
    return null;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      toast.error('❌ Utente non autenticato. Effettua il login.');
      return null;
    }

    // ✅ ENFORCE INVOICE LIMIT before inserting
    const limitCheck = await checkInvoiceLimitDetailed();
    if (!limitCheck.allowed) {
      console.warn(`🚫 [LIMIT] Invoice limit reached: ${limitCheck.currentCount}/${limitCheck.limit}. Cannot add invoice.`);
      // Don't toast here - let the caller handle the UI message
      return null;
    }

    // Use supplier_name already on the invoice — no extra DB round-trip needed.
    // Caller (handleAddInvoice) always sets supplier_name via suppliersRef.
    const supplierName = invoice.supplier_name || 'Unknown Supplier';

    const itemsJsonb = typeof invoice.items === 'string' 
      ? JSON.parse(invoice.items) 
      : invoice.items;

    const isoDate = convertDateToISO(invoice.date);

    const dbInvoice = {
      user_id: user.id,
      invoice_number: invoice.invoice_number,
      // CRITICAL FIX: persist supplier_id so each invoice stays linked to the canonical
      // supplier record. Without it the Invoices section had to fall back on the raw
      // OCR-detected name, which produced duplicate supplier entries.
      supplier_id: invoice.supplier_id || null,
      supplier_name: supplierName,
      date: isoDate,
      total_amount: parseFloat(String(invoice.amount)),
      is_paid: invoice.paid || false,
      payment_date: null,
      notes: invoice.notes || '',
      items: itemsJsonb,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from(INVOICES_TABLE)
      .insert([dbInvoice])
      .select()
      .single();

    if (error) {
      console.error('❌ Error adding invoice:', error);
      toast.error(`❌ Errore salvando fattura: ${error.message}`);
      return null;
    }

    invalidatePlanVisibilityCache();
    // ✅ Increment invoice count after successful save
    await incrementInvoiceCount();

    const savedInvoice: Invoice = {
      id: data.id,
      supplier_id: data.supplier_id || invoice.supplier_id || '',
      supplier_name: data.supplier_name || supplierName,
      invoice_number: data.invoice_number,
      date: data.date,
      amount: parseFloat(String(data.total_amount)),
      items: data.items || [],
      paid: data.is_paid,
      notes: data.notes || '',
      created_at: data.created_at,
      updated_at: data.updated_at,
      user_id: data.user_id
    };

    return savedInvoice;

  } catch (error) {
    console.error('❌ Exception adding invoice:', error);
    toast.error(`❌ Errore imprevisto salvando fattura: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};

export const getInvoices = async (): Promise<Invoice[]> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning empty invoices');
    return [];
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return [];
    }

    const { data, error } = await supabase
      .from(INVOICES_TABLE)
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('❌ Error fetching invoices:', error);
      toast.error(`❌ Errore caricando fatture: ${error.message}`);
      return [];
    }

    // FIX: Removed getSuppliers() call — supplier_name is already on the invoice row.
    // This eliminates an extra DB round-trip on every getInvoices() call.
    const invoices: Invoice[] = (data || []).map(dbInvoice => {
      return {
        id: dbInvoice.id,
        supplier_id: dbInvoice.supplier_id || '',
        supplier_name: dbInvoice.supplier_name,
        invoice_number: dbInvoice.invoice_number,
        date: dbInvoice.date,
        amount: parseFloat(String(dbInvoice.total_amount || 0)),
        total_amount: parseFloat(String(dbInvoice.total_amount || 0)),
        vat_amount: 0,
        vat_breakdown: [],
        items: dbInvoice.items,
        paid: dbInvoice.is_paid,
        is_paid: dbInvoice.is_paid,
        payment_date: dbInvoice.payment_date,
        notes: dbInvoice.notes || '',
        created_at: dbInvoice.created_at,
        updated_at: dbInvoice.updated_at,
        user_id: dbInvoice.user_id
      };
    });

    return filterInvoicesForCurrentPlan(invoices);

  } catch (error) {
    console.error('❌ Exception fetching invoices:', error);
    toast.error(`❌ Errore imprevisto caricando fatture: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return [];
  }
};



export const saveInvoices = async (invoices: Invoice[]): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, invoices NOT saved');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    // Build all DB rows first — use supplier_name already on the invoice, no extra lookups
    const dbInvoices = invoices.map(invoice => ({
      id: invoice.id,
      user_id: user.id,
      invoice_number: invoice.invoice_number,
      // CRITICAL FIX: keep the canonical supplier link on bulk saves too
      supplier_id: invoice.supplier_id || null,
      supplier_name: invoice.supplier_name || 'Unknown Supplier',
      date: convertDateToISO(invoice.date),
      total_amount: parseFloat(String(invoice.amount || invoice.total_amount || 0)),
      is_paid: invoice.paid || invoice.is_paid || false,
      payment_date: invoice.payment_date || null,
      items: typeof invoice.items === 'string' ? JSON.parse(invoice.items) : (invoice.items || []),
      notes: invoice.notes || '',
      updated_at: new Date().toISOString(),
    }));

    const { error } = await supabase
      .from(INVOICES_TABLE)
      .upsert(dbInvoices, { onConflict: 'id' });

    if (error) {
      const errMsg = error.message || error.details || error.hint || JSON.stringify(error);
      console.error('❌ Error saving invoices:', errMsg, '| Full error:', JSON.stringify(error, null, 2));
      toast.error(`❌ Errore salvando fatture: ${errMsg}`);
      return false;
    }

    return true;

  } catch (error) {
    const errMsg = error instanceof Error ? error.message : JSON.stringify(error);
    console.error('❌ Exception saving invoices:', errMsg);
    toast.error(`❌ Errore imprevisto salvando fatture: ${errMsg}`);
    return false;
  }
};

export const updateInvoice = async (id: string, updates: Partial<Invoice>): Promise<Invoice | null> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, invoice NOT updated');
    toast.error('❌ Supabase non configurato. Impossibile aggiornare la fattura.');
    return null;
  }

  try {
    const dbUpdates: Record<string, unknown> = {};
    
    if (updates.invoice_number) dbUpdates.invoice_number = updates.invoice_number;
    if (updates.date) dbUpdates.date = convertDateToISO(updates.date);
    if (updates.amount !== undefined) dbUpdates.total_amount = parseFloat(String(updates.amount));
    if (updates.paid !== undefined) dbUpdates.is_paid = updates.paid;
    if (updates.payment_date !== undefined) dbUpdates.payment_date = updates.payment_date;
    if (updates.items) dbUpdates.items = typeof updates.items === 'string' ? JSON.parse(updates.items) : updates.items;
    
    if (updates.supplier_id) {
      // CRITICAL FIX: persist the supplier link so re-assignments stay in sync
      dbUpdates.supplier_id = updates.supplier_id;
      // CRITICAL FIX: Use supplier_name already on the updates object if available.
      // Avoid an extra GET to suppliers table per invoice (was causing N+1 requests).
      if (updates.supplier_name) {
        dbUpdates.supplier_name = updates.supplier_name;
      } else {
        // Only fall back to DB lookup when supplier_name is not provided
        const { data: supplierData } = await supabase
          .from('suppliers')
          .select('name')
          .eq('id', updates.supplier_id)
          .single();
        if (supplierData) {
          dbUpdates.supplier_name = supplierData.name;
        }
      }
    }
    
    dbUpdates.updated_at = new Date().toISOString();

    const { data, error } = await supabase
    .from(INVOICES_TABLE)
    .update(dbUpdates)
    .eq('id', id)
    .select()
    .single();

    if (error) {
      console.error('❌ Error updating invoice:', error);
      toast.error(`❌ Errore aggiornando fattura: ${error.message}`);
      return null;
    }

    // Use supplier_id from updates — no extra getSuppliers() round-trip needed.
    const updatedInvoice: Invoice = {
      id: data.id,
      supplier_id: updates.supplier_id || '',
      supplier_name: data.supplier_name,
      invoice_number: data.invoice_number,
      date: data.date,
      amount: parseFloat(String(data.total_amount)),
      total_amount: parseFloat(String(data.total_amount)),
      vat_amount: 0,
      vat_breakdown: [],
      items: data.items,
      paid: data.is_paid,
      is_paid: data.is_paid,
      payment_date: data.payment_date,
      notes: data.notes || '',
      created_at: data.created_at,
      updated_at: data.updated_at,
      user_id: data.user_id
    };

    return updatedInvoice;

  } catch (error) {
    console.error('❌ Exception updating invoice:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return null;
  }
};

export const deleteInvoice = async (id: string): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, invoice NOT deleted');
    toast.error('❌ Supabase non configurato. Impossibile eliminare la fattura.');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated, cannot delete invoice');
      toast.error('❌ Utente non autenticato. Impossibile eliminare la fattura.');
      return false;
    }

    console.log(`🗑️ [DELETE] Deleting invoice ${id} for user ${user.id}...`);

    const { error } = await supabase
      .from(INVOICES_TABLE)
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) {
      console.error('❌ Error deleting invoice:', error);
      toast.error(`❌ Errore eliminando fattura: ${error.message}`);
      return false;
    }

    console.log(`✅ [DELETE] Invoice ${id} deleted successfully`);
    return true;

  } catch (error) {
    console.error('❌ Exception deleting invoice:', error);
    toast.error(`❌ Errore imprevisto: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
};

// ============================================================================
// SETTINGS
// ============================================================================

export const getSettings = async (): Promise<Settings> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, returning default settings');
    const defaultTemplates = getDefaultTemplates('it');
    return {
      country: 'IT',
      defaultCurrency: 'EUR',
      storeName: 'Il Mio Ristorante',
      theme: 'light',
      language: 'it',
      fontSize: 'medium',
      layoutMode: 'expanded',
      messageTemplates: defaultTemplates,
      notifications: {
        price_change_threshold: DEFAULT_PRICE_CHANGE_THRESHOLD,
        recurring_order_reminder_days: 3,
        enable_recurring_reminders: true,
      },
    };
  }

  try {
    const user = await getCurrentUser();
    
    if (!user) {
      console.error('❌ User not authenticated, returning default settings');
      const defaultTemplates = getDefaultTemplates('it');
      return {
        country: 'IT',
        defaultCurrency: 'EUR',
        storeName: 'Il Mio Ristorante',
        theme: 'light',
        language: 'it',
        fontSize: 'medium',
        layoutMode: 'expanded',
        messageTemplates: defaultTemplates,
        notifications: {
          price_change_threshold: DEFAULT_PRICE_CHANGE_THRESHOLD,
          recurring_order_reminder_days: 3,
          enable_recurring_reminders: true,
        },
      };
    }

    const { data, error } = await supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      console.error('❌ Error fetching settings:', error);
      const defaultTemplates = getDefaultTemplates('it');
      return {
        country: 'IT',
        defaultCurrency: 'EUR',
        storeName: 'Il Mio Ristorante',
        theme: 'light',
        language: 'it',
        fontSize: 'medium',
        layoutMode: 'expanded',
        messageTemplates: defaultTemplates,
        notifications: {
          price_change_threshold: DEFAULT_PRICE_CHANGE_THRESHOLD,
          recurring_order_reminder_days: 3,
          enable_recurring_reminders: true,
        },
      };
    }

    if (!data) {
      const defaultTemplates = getDefaultTemplates('it');
      const defaultSettings = {
        user_id: user.id,
        country: 'IT',
        default_currency: 'EUR',
        store_name: 'Il Mio Ristorante',
        theme: 'light',
        language: 'it',
        font_size: 'medium',
        layout_mode: 'expanded',
        message_template_whatsapp: defaultTemplates.whatsapp,
        message_template_email: defaultTemplates.email,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { error: insertError } = await supabase.from('user_settings').insert([defaultSettings]);
      
      if (insertError) {
        console.error('❌ Error inserting default settings:', insertError);
      }
      
      return {
        country: defaultSettings.country,
        defaultCurrency: defaultSettings.default_currency,
        storeName: defaultSettings.store_name,
        theme: defaultSettings.theme,
        language: defaultSettings.language,
        fontSize: defaultSettings.font_size as 'small' | 'medium' | 'large',
        layoutMode: defaultSettings.layout_mode as 'compact' | 'expanded',
        messageTemplates: defaultTemplates,
        notifications: {
          price_change_threshold: DEFAULT_PRICE_CHANGE_THRESHOLD,
          recurring_order_reminder_days: 3,
          enable_recurring_reminders: true,
        },
      };
    }

    const language = data.language || 'it';
    const defaultTemplates = getDefaultTemplates(language);
    
    const settings: Settings = {
      country: data.country || 'IT',
      defaultCurrency: data.default_currency || data.defaultCurrency || 'EUR',
      storeName: data.store_name || data.storeName || 'Il Mio Ristorante',
      theme: data.theme || 'light',
      language: language,
      fontSize: (data.font_size || data.fontSize || 'medium') as 'small' | 'medium' | 'large',
      layoutMode: (data.layout_mode || data.layoutMode || 'expanded') as 'compact' | 'expanded',
      messageTemplates: {
        whatsapp: data.message_template_whatsapp || defaultTemplates.whatsapp,
        email: data.message_template_email || defaultTemplates.email
      },
      notifications: {
        price_change_threshold: Number.isFinite(Number(data.price_change_threshold))
          ? Number(data.price_change_threshold)
          : DEFAULT_PRICE_CHANGE_THRESHOLD,
        recurring_order_reminder_days: Number.isFinite(Number(data.recurring_order_reminder_days))
          ? Number(data.recurring_order_reminder_days)
          : 3,
        enable_recurring_reminders: data.enable_recurring_reminders ?? true,
      },
    };

    return settings;

  } catch (error) {
    console.error('❌ Exception fetching settings:', error);
    const defaultTemplates = getDefaultTemplates('it');
    return {
      country: 'IT',
      defaultCurrency: 'EUR',
      storeName: 'Il Mio Ristorante',
      theme: 'light',
      language: 'it',
      fontSize: 'medium',
      layoutMode: 'expanded',
      messageTemplates: defaultTemplates,
      notifications: {
        price_change_threshold: DEFAULT_PRICE_CHANGE_THRESHOLD,
        recurring_order_reminder_days: 3,
        enable_recurring_reminders: true,
      },
    };
  }
};

export const saveSettings = async (settings: Settings): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, settings NOT saved');
    return false;
  }

  try {
    const user = await getCurrentUser();
    
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    const dbSettings = {
      user_id: user.id,
      country: settings.country,
      default_currency: settings.defaultCurrency,
      store_name: settings.storeName,
      theme: settings.theme,
      language: settings.language,
      font_size: settings.fontSize,
      layout_mode: settings.layoutMode,
      message_template_whatsapp: settings.messageTemplates?.whatsapp || '',
      message_template_email: settings.messageTemplates?.email || '',
      price_change_threshold: Number.isFinite(Number(settings.notifications?.price_change_threshold))
        ? Number(settings.notifications?.price_change_threshold)
        : DEFAULT_PRICE_CHANGE_THRESHOLD,
      recurring_order_reminder_days: Number.isFinite(Number(settings.notifications?.recurring_order_reminder_days))
        ? Number(settings.notifications?.recurring_order_reminder_days)
        : 3,
      enable_recurring_reminders: settings.notifications?.enable_recurring_reminders ?? true,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('user_settings')
      .upsert(dbSettings, { 
        onConflict: 'user_id',
        ignoreDuplicates: false
      });

    if (error) {
      console.error('❌ Error saving settings:', error);
      return false;
    }

    return true;

  } catch (error) {
    console.error('❌ Exception saving settings:', error);
    return false;
  }
};

export const loadSettings = async (): Promise<Settings> => {
  try {
    const settings = await getSettings();
    return settings;
  } catch (error) {
    console.error('❌ Error loading settings:', error);
    const defaultTemplates = getDefaultTemplates('it');
    return {
      country: 'IT',
      defaultCurrency: 'EUR',
      storeName: 'Il Mio Ristorante',
      theme: 'light',
      language: 'it',
      fontSize: 'medium',
      layoutMode: 'expanded',
      messageTemplates: defaultTemplates,
      notifications: {
        price_change_threshold: DEFAULT_PRICE_CHANGE_THRESHOLD,
        recurring_order_reminder_days: 3,
        enable_recurring_reminders: true,
      },
    };
  }
};

// ============================================================================
// BATCH OPERATIONS
// ============================================================================

export const clearAllData = async (): Promise<boolean> => {
  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase not configured, data NOT cleared');
    return false;
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      console.error('❌ User not authenticated');
      return false;
    }

    const tables = [
      INVOICES_TABLE,
      'draft_orders',
      'cancelled_draft_orders',
      'orders',
      'products',
      'suppliers',
      'user_settings',
      PRODUCT_COMPATIBILITY_TABLE,
      'price_history', // ✅ NEW: Clear price history when clearing all data
    ];

    for (const table of tables) {
      const { error } = await supabase
        .from(table)
        .delete()
        .eq('user_id', user.id);

      if (error) {
        console.error(`❌ Error deleting from ${table}:`, error);
      }
    }

    return true;

  } catch (error) {
    console.error('❌ Exception clearing data:', error);
    return false;
  }
};

// Legacy compatibility
export const getDraftOrders = async (): Promise<Order[]> => {
  console.warn('⚠️ getDraftOrders is deprecated, use getDraftOrder instead');
  return [];
};

export const deleteDraftOrder = async (draftOrderId: string): Promise<boolean> => {
  console.warn('⚠️ deleteDraftOrder is deprecated, use clearDraftOrder instead');
  return clearDraftOrder();
};

export const saveCancelledDraftOrder = saveCancelledDraft;
export const getCancelledDraftOrders = async (): Promise<Order[]> => {
  console.warn('⚠️ getCancelledDraftOrders is deprecated, use getCancelledDraft instead');
  return [];
};
export const clearCancelledDraftOrder = clearCancelledDraft;

export default {
  addProduct,
  getProducts,
  saveProducts,
  updateProduct,
  deleteProduct,
  batchAddProducts,
  batchUpdateProducts,
  getProductById,
  addSupplier,
  getSuppliers,
  saveSuppliers,
  updateSupplier,
  deleteSupplier,
  addOrder,
  getOrders,
  saveOrders,
  updateOrder,
  deleteOrder,
  saveDraftOrder,
  getDraftOrder,
  clearDraftOrder,
  saveCancelledDraft,
  getCancelledDraft,
  clearCancelledDraft,
  addInvoice,
  getInvoices,
  saveInvoices,
  updateInvoice,
  deleteInvoice,
  getSettings,
  loadSettings,
  saveSettings,
  clearAllData,
  saveProductComparison,
  getProductComparisons,
  deleteProductComparison,
  getSubscriptionLimits,
  incrementScanCount,
  incrementProductCount,
  incrementInvoiceCount,
  checkScanLimit,
  checkProductLimit,
  checkProductLimitDetailed,
  checkInvoiceLimit,
  checkInvoiceLimitDetailed,
};