-- Hide products above the current plan catalog limit.
-- Free plans also hide invoices beyond the 10 most recent.
-- Paid plans keep every historical invoice visible; their invoice cap is monthly insert-only.
-- Rows are never deleted. Changing plan recalculates visibility.
-- Premium and lifetime_premium_accounts stay unlimited.
-- Existing insert triggers (trg_enforce_products_limit / trg_enforce_invoices_limit) are unchanged.

CREATE OR REPLACE FUNCTION public.plan_catalog_limits_for_user(p_user_id uuid)
RETURNS TABLE (
  subscription_type text,
  products_limit integer,
  invoices_limit integer,
  invoices_visibility_limit integer,
  is_unlimited boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type text;
  v_products integer;
  v_invoices integer;
BEGIN
  IF p_user_id IS NULL THEN
    subscription_type := 'free';
    products_limit := 150;
    invoices_limit := 10;
    invoices_visibility_limit := 10;
    is_unlimited := false;
    RETURN NEXT;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.lifetime_premium_accounts l WHERE l.user_id = p_user_id
  ) THEN
    subscription_type := 'premium';
    products_limit := -1;
    invoices_limit := -1;
    invoices_visibility_limit := -1;
    is_unlimited := true;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT us.subscription_type::text, us.products_limit, us.invoices_limit
    INTO v_type, v_products, v_invoices
  FROM public.user_subscriptions us
  WHERE us.user_id = p_user_id;

  -- Match the insert triggers: a missing subscription row is treated as unlimited.
  IF NOT FOUND THEN
    subscription_type := 'premium';
    products_limit := -1;
    invoices_limit := -1;
    invoices_visibility_limit := -1;
    is_unlimited := true;
    RETURN NEXT;
    RETURN;
  END IF;

  v_type := COALESCE(v_type, 'free');

  IF v_type IN ('premium', 'paid') OR v_products = -1 OR v_invoices = -1 THEN
    subscription_type := CASE WHEN v_type = 'paid' THEN 'premium' ELSE v_type END;
    products_limit := -1;
    invoices_limit := -1;
    invoices_visibility_limit := -1;
    is_unlimited := true;
    RETURN NEXT;
    RETURN;
  END IF;

  subscription_type := v_type;
  products_limit := CASE v_type
    WHEN 'basic' THEN 300
    WHEN 'pro' THEN 800
    ELSE 150
  END;
  invoices_limit := CASE v_type
    WHEN 'basic' THEN 20
    WHEN 'pro' THEN 50
    ELSE 10
  END;
  -- Paid invoice caps are monthly insert limits only. Visibility stays unlimited.
  invoices_visibility_limit := CASE WHEN v_type = 'free' THEN 10 ELSE -1 END;
  is_unlimited := false;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.visible_product_ids_for_user(p_user_id uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
BEGIN
  SELECT l.products_limit INTO v_limit
  FROM public.plan_catalog_limits_for_user(p_user_id) l;

  IF v_limit IS NULL OR v_limit = -1 THEN
    RETURN QUERY
      SELECT p.id
      FROM public.products p
      WHERE p.user_id = p_user_id;
    RETURN;
  END IF;

  RETURN QUERY
    SELECT ranked.id
    FROM (
      SELECT
        p.id,
        ROW_NUMBER() OVER (
          ORDER BY
            GREATEST(
              COALESCE(p.updated_at, '-infinity'::timestamptz),
              COALESCE(p.last_price_change, '-infinity'::timestamptz),
              COALESCE(p.created_at, '-infinity'::timestamptz)
            ) DESC,
            p.id DESC
        ) AS rn
      FROM public.products p
      WHERE p.user_id = p_user_id
    ) ranked
    WHERE ranked.rn <= v_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.visible_invoice_ids_for_user(p_user_id uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
BEGIN
  SELECT l.invoices_visibility_limit INTO v_limit
  FROM public.plan_catalog_limits_for_user(p_user_id) l;

  IF v_limit IS NULL OR v_limit = -1 THEN
    RETURN QUERY
      SELECT i.id
      FROM public.app_43909_invoices i
      WHERE i.user_id = p_user_id;
    RETURN;
  END IF;

  RETURN QUERY
    SELECT ranked.id
    FROM (
      SELECT
        i.id,
        ROW_NUMBER() OVER (
          ORDER BY
            i.created_at DESC,
            i.date DESC,
            i.id DESC
        ) AS rn
      FROM public.app_43909_invoices i
      WHERE i.user_id = p_user_id
    ) ranked
    WHERE ranked.rn <= v_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_visible_product_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.visible_product_ids_for_user(auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.current_user_visible_invoice_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.visible_invoice_ids_for_user(auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.product_is_visible_to_current_user(p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.id = p_product_id
      AND p.user_id = auth.uid()
      AND p.id IN (SELECT public.current_user_visible_product_ids())
  );
$$;

CREATE OR REPLACE FUNCTION public.invoice_is_visible_to_current_user(p_invoice_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_43909_invoices i
    WHERE i.id = p_invoice_id
      AND i.user_id = auth.uid()
      AND i.id IN (SELECT public.current_user_visible_invoice_ids())
  );
$$;

CREATE OR REPLACE FUNCTION public.get_plan_visibility_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_limits record;
  v_products_total integer := 0;
  v_products_visible integer := 0;
  v_invoices_total integer := 0;
  v_invoices_visible integer := 0;
  v_invoices_this_month integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_limits FROM public.plan_catalog_limits_for_user(v_user_id);

  SELECT COUNT(*) INTO v_products_total
  FROM public.products p
  WHERE p.user_id = v_user_id;

  SELECT COUNT(*) INTO v_products_visible
  FROM public.visible_product_ids_for_user(v_user_id);

  SELECT COUNT(*) INTO v_invoices_total
  FROM public.app_43909_invoices i
  WHERE i.user_id = v_user_id;

  SELECT COUNT(*) INTO v_invoices_visible
  FROM public.visible_invoice_ids_for_user(v_user_id);

  SELECT COUNT(*) INTO v_invoices_this_month
  FROM public.app_43909_invoices i
  WHERE i.user_id = v_user_id
    AND i.created_at >= date_trunc('month', NOW());

  RETURN jsonb_build_object(
    'subscription_type', v_limits.subscription_type,
    'products_limit', v_limits.products_limit,
    'invoices_limit', v_limits.invoices_limit,
    'invoices_visibility_limit', v_limits.invoices_visibility_limit,
    'is_unlimited', v_limits.is_unlimited,
    'products_total', v_products_total,
    'products_visible', v_products_visible,
    'products_hidden', GREATEST(v_products_total - v_products_visible, 0),
    'invoices_total', v_invoices_total,
    'invoices_visible', v_invoices_visible,
    'invoices_hidden', GREATEST(v_invoices_total - v_invoices_visible, 0),
    'invoices_this_month', v_invoices_this_month
  );
END;
$$;

CREATE OR REPLACE VIEW public.visible_products
WITH (security_invoker = true) AS
SELECT p.*
FROM public.products p
WHERE p.user_id = auth.uid()
  AND p.id IN (SELECT public.current_user_visible_product_ids());

CREATE OR REPLACE VIEW public.visible_invoices
WITH (security_invoker = true) AS
SELECT i.*
FROM public.app_43909_invoices i
WHERE i.user_id = auth.uid()
  AND i.id IN (SELECT public.current_user_visible_invoice_ids());

-- Restrictive SELECT policies hide overflow rows from normal client queries.
-- Existing permissive policies stay in place so INSERT/UPDATE/DELETE keep working.
DROP POLICY IF EXISTS products_select_visible_for_plan ON public.products;
CREATE POLICY products_select_visible_for_plan
  ON public.products
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    AND id IN (SELECT public.current_user_visible_product_ids())
  );

DROP POLICY IF EXISTS invoices_select_visible_for_plan ON public.app_43909_invoices;
CREATE POLICY invoices_select_visible_for_plan
  ON public.app_43909_invoices
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    AND id IN (SELECT public.current_user_visible_invoice_ids())
  );

REVOKE ALL ON FUNCTION public.plan_catalog_limits_for_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.visible_product_ids_for_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.visible_invoice_ids_for_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_user_visible_product_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_user_visible_invoice_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.product_is_visible_to_current_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.invoice_is_visible_to_current_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_plan_visibility_summary() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.current_user_visible_product_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_visible_invoice_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.product_is_visible_to_current_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_is_visible_to_current_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_plan_visibility_summary() TO authenticated;

GRANT SELECT ON public.visible_products TO authenticated;
GRANT SELECT ON public.visible_invoices TO authenticated;

COMMENT ON VIEW public.visible_products IS
  'Products visible under the current plan. Overflow rows stay in public.products and reappear after an upgrade.';
COMMENT ON VIEW public.visible_invoices IS
  'Invoices visible under the current plan. Paid plans show every historical invoice. Free plans keep the 10 most recent and hide the rest without deleting them.';
COMMENT ON FUNCTION public.get_plan_visibility_summary() IS
  'Returns total, visible, and hidden product/invoice counts for the signed-in user. Used by limit checks and the hidden-items banner.';
