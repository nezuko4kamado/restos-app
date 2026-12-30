-- Restrict internal plan visibility helpers and enforce ownership on user data.
-- Policies, views and app entry points already use auth.uid()-based SECURITY DEFINER wrappers.
-- service_role continues to bypass RLS.

REVOKE ALL ON FUNCTION public.plan_catalog_limits_for_user(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visible_product_ids_for_user(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visible_invoice_ids_for_user(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.plan_catalog_limits_for_user(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visible_product_ids_for_user(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visible_invoice_ids_for_user(uuid) TO service_role;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "“products_select_policy”" ON public.products;
DROP POLICY IF EXISTS "“products_insert_policy”" ON public.products;
DROP POLICY IF EXISTS "“products_update_policy”" ON public.products;
DROP POLICY IF EXISTS "“products_delete_policy”" ON public.products;

DROP POLICY IF EXISTS products_select_policy ON public.products;
CREATE POLICY products_select_policy ON public.products
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS products_insert_policy ON public.products;
CREATE POLICY products_insert_policy ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS products_update_policy ON public.products;
CREATE POLICY products_update_policy ON public.products
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS products_delete_policy ON public.products;
CREATE POLICY products_delete_policy ON public.products
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Related tables already have owner-only policies; remove the public overrides.
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read access to suppliers" ON public.suppliers;
DROP POLICY IF EXISTS "Allow public insert access to suppliers" ON public.suppliers;
DROP POLICY IF EXISTS "Allow public update access to suppliers" ON public.suppliers;
DROP POLICY IF EXISTS "Allow public delete access to suppliers" ON public.suppliers;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read access to orders" ON public.orders;
DROP POLICY IF EXISTS "Allow public insert access to orders" ON public.orders;
DROP POLICY IF EXISTS "Allow public update access to orders" ON public.orders;
DROP POLICY IF EXISTS "Allow public delete access to orders" ON public.orders;

ALTER POLICY allow_update_own_suppliers ON public.suppliers
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
ALTER POLICY "Users can update own suppliers" ON public.suppliers
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
ALTER POLICY "Users can update their own suppliers" ON public.suppliers
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

ALTER POLICY allow_update_own_orders ON public.orders
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
ALTER POLICY "Users can update own orders" ON public.orders
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
ALTER POLICY "Users can update their own orders" ON public.orders
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- INSERT ... RETURNING and upserts check SELECT policies before the new row is
-- visible to a subquery. Evaluate the row's own values when needed, using the
-- same ordering, so new rows within the plan limit can be returned to the app.
CREATE OR REPLACE FUNCTION public.current_user_product_row_within_limit(
  p_id uuid,
  p_updated_at timestamptz,
  p_last_price_change timestamptz,
  p_created_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_limit integer;
  v_ts timestamptz;
  v_before integer;
BEGIN
  IF v_user IS NULL THEN RETURN false; END IF;
  SELECT l.products_limit INTO v_limit FROM public.plan_catalog_limits_for_user(v_user) l;
  IF v_limit IS NULL OR v_limit = -1 THEN RETURN true; END IF;

  v_ts := GREATEST(
    COALESCE(p_updated_at, '-infinity'::timestamptz),
    COALESCE(p_last_price_change, '-infinity'::timestamptz),
    COALESCE(p_created_at, '-infinity'::timestamptz)
  );

  SELECT count(*) INTO v_before
  FROM (
    SELECT 1
    FROM public.products p
    WHERE p.user_id = v_user
      AND p.id <> p_id
      AND (
        GREATEST(COALESCE(p.updated_at, '-infinity'::timestamptz), COALESCE(p.last_price_change, '-infinity'::timestamptz), COALESCE(p.created_at, '-infinity'::timestamptz)),
        p.id
      ) > (v_ts, p_id)
    LIMIT v_limit
  ) preceding;
  RETURN v_before < v_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_invoice_row_within_limit(
  p_id uuid,
  p_created_at timestamptz,
  p_date date
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_limit integer;
  v_before integer;
BEGIN
  IF v_user IS NULL THEN RETURN false; END IF;
  SELECT l.invoices_visibility_limit INTO v_limit FROM public.plan_catalog_limits_for_user(v_user) l;
  IF v_limit IS NULL OR v_limit = -1 THEN RETURN true; END IF;

  -- Match descending order with NULLS FIRST, as used by visible_invoice_ids_for_user.
  SELECT count(*) INTO v_before
  FROM (
    SELECT 1
    FROM public.app_43909_invoices i
    WHERE i.user_id = v_user
      AND i.id <> p_id
      AND CASE
        WHEN i.created_at IS DISTINCT FROM p_created_at THEN
          i.created_at IS NULL OR (p_created_at IS NOT NULL AND i.created_at > p_created_at)
        WHEN i.date IS DISTINCT FROM p_date THEN
          i.date IS NULL OR (p_date IS NOT NULL AND i.date > p_date)
        ELSE i.id > p_id
      END
    LIMIT v_limit
  ) preceding;
  RETURN v_before < v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.current_user_product_row_within_limit(uuid,timestamptz,timestamptz,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_user_invoice_row_within_limit(uuid,timestamptz,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_product_row_within_limit(uuid,timestamptz,timestamptz,timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_user_invoice_row_within_limit(uuid,timestamptz,date) TO authenticated, service_role;

ALTER POLICY products_select_visible_for_plan ON public.products
  USING (
    user_id = auth.uid()
    AND (
      id IN (SELECT public.current_user_visible_product_ids())
      OR public.current_user_product_row_within_limit(id, updated_at, last_price_change, created_at)
    )
  );

ALTER POLICY invoices_select_visible_for_plan ON public.app_43909_invoices
  USING (
    user_id = auth.uid()
    AND (
      id IN (SELECT public.current_user_visible_invoice_ids())
      OR public.current_user_invoice_row_within_limit(id, created_at, date)
    )
  );
