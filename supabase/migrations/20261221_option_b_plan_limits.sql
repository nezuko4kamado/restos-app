-- Option B plan limits
-- Free: 150 products, 10 invoices, 10 total scans
-- Basic: 300 products, 20 invoices, 20 scans/month
-- Pro: 800 products, 50 invoices, 50 scans/month
-- Premium: unlimited (-1)

UPDATE public.user_subscriptions
SET
  scans_limit = 10,
  products_limit = 150,
  invoices_limit = 10
WHERE subscription_type = 'free';

UPDATE public.user_subscriptions
SET
  scans_limit = 20,
  products_limit = 300,
  invoices_limit = 20
WHERE subscription_type = 'basic';

UPDATE public.user_subscriptions
SET
  scans_limit = 50,
  products_limit = 800,
  invoices_limit = 50
WHERE subscription_type = 'pro';

UPDATE public.user_subscriptions
SET
  scans_limit = -1,
  products_limit = -1,
  invoices_limit = -1
WHERE subscription_type IN ('premium', 'paid');

-- New registrations should receive the updated free-tier product cap.
CREATE OR REPLACE FUNCTION public.handle_new_user_subscription()
RETURNS TRIGGER AS $$
BEGIN
  BEGIN
    INSERT INTO public.user_subscriptions (
      user_id,
      subscription_type,
      status,
      current_period_start,
      current_period_end,
      scans_limit,
      products_limit,
      invoices_limit
    )
    VALUES (
      NEW.id,
      'free'::subscription_type_enum,
      'active'::subscription_status_enum,
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP + INTERVAL '1 year',
      10,
      150,
      10
    );
    RAISE NOTICE 'Successfully created subscription for user %', NEW.id;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Failed to create subscription for user %: % (SQLSTATE: %)', NEW.id, SQLERRM, SQLSTATE;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
