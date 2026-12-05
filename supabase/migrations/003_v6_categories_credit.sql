-- =============================================================================
-- Frency World Smart POS & ERP Pro V6.0 — Categories & Customer Credit Sync
-- Safe additive migration for existing Supabase projects.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.categories_sync (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_si TEXT NOT NULL DEFAULT '',
  parent_id TEXT,
  icon TEXT NOT NULL DEFAULT 'Tag',
  color TEXT NOT NULL DEFAULT '#172554',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.customers_sync (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  credit_limit_cents BIGINT NOT NULL DEFAULT 0,
  credit_period_days INTEGER NOT NULL DEFAULT 30,
  outstanding_balance_cents BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.customer_payments_sync (
  id TEXT PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  sale_id TEXT,
  bill_number TEXT,
  amount_cents BIGINT NOT NULL,
  method TEXT NOT NULL,
  reference TEXT,
  previous_balance_cents BIGINT NOT NULL,
  new_balance_cents BIGINT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS due_date TEXT;

ALTER TABLE public.categories_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_payments_sync ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "admin_all_categories" ON public.categories_sync
    FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "admin_all_customers" ON public.customers_sync
    FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "admin_all_customer_payments" ON public.customer_payments_sync
    FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories_sync, public.customers_sync, public.customer_payments_sync TO authenticated;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.categories_sync;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.customers_sync;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.customer_payments_sync;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
