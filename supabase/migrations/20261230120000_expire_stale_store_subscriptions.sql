-- Server-side safeguard: paid store subscriptions whose current_period_end
-- plus a 3-day grace window has passed, with no renewal, return to Free limits.
-- Lifetime premium accounts are never touched. Existing products and invoices
-- are never deleted; only new inserts remain limited by the plan triggers.

CREATE OR REPLACE FUNCTION public.expire_stale_store_subscriptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  WITH expired AS (
    UPDATE public.user_subscriptions us
    SET
      subscription_type = 'free'::public.subscription_type_enum,
      status = 'canceled'::public.subscription_status_enum,
      scans_limit = 10,
      products_limit = 150,
      invoices_limit = 10,
      cancel_at_period_end = false,
      auto_renew_status = false,
      last_store_event_at = now(),
      last_store_event_type = 'SERVER_EXPIRY_GRACE_ELAPSED',
      updated_at = timezone('utc'::text, now())
    WHERE us.subscription_type IN (
        'basic'::public.subscription_type_enum,
        'pro'::public.subscription_type_enum,
        'premium'::public.subscription_type_enum
      )
      AND us.store_platform IN ('android', 'ios')
      AND us.current_period_end IS NOT NULL
      AND us.current_period_end + interval '3 days' < now()
      AND NOT EXISTS (
        SELECT 1
        FROM public.lifetime_premium_accounts l
        WHERE l.user_id = us.user_id
      )
    RETURNING us.user_id
  ),
  synced AS (
    UPDATE public.subscriptions s
    SET
      plan_type = 'free',
      status = 'canceled',
      cancel_at_period_end = false,
      auto_renew_status = false,
      last_store_event_at = now(),
      last_store_event_type = 'SERVER_EXPIRY_GRACE_ELAPSED',
      updated_at = now()
    FROM expired e
    WHERE s.user_id = e.user_id
    RETURNING s.user_id
  )
  SELECT COUNT(*) INTO v_count FROM expired;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_stale_store_subscriptions() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.expire_stale_store_subscriptions() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_store_subscriptions() TO postgres, service_role;

CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid)
  FROM cron.job
  WHERE jobname = 'expire-stale-store-subscriptions';

  PERFORM cron.schedule(
    'expire-stale-store-subscriptions',
    '20 3 * * *',
    'SELECT public.expire_stale_store_subscriptions();'
  );
END $$;
