-- =============================================================================
-- Frency World Smart POS & ERP Pro — Supabase PostgreSQL Cloud Sync Schema
-- Run this migration in your Supabase SQL Editor or via `supabase db push`.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;

CREATE TABLE IF NOT EXISTS public.admin_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Owner',
  role TEXT NOT NULL DEFAULT 'SUPER_ADMIN' CHECK (role IN ('SUPER_ADMIN', 'SUPERVISOR')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS private.owner_allowlist (
  email TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT 'Owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON private.owner_allowlist FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.register_allowed_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  allowed_owner private.owner_allowlist%ROWTYPE;
BEGIN
  SELECT * INTO allowed_owner
  FROM private.owner_allowlist
  WHERE email = LOWER(NEW.email);

  IF FOUND THEN
    INSERT INTO public.admin_profiles (id, email, full_name, role, is_active)
    VALUES (NEW.id, LOWER(NEW.email), allowed_owner.full_name, 'SUPER_ADMIN', TRUE)
    ON CONFLICT (id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.register_allowed_owner() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS on_allowed_owner_created ON auth.users;
CREATE TRIGGER on_allowed_owner_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.register_allowed_owner();

CREATE TABLE IF NOT EXISTS public.shop_devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  counter_number TEXT NOT NULL DEFAULT 'Counter 1',
  app_version TEXT NOT NULL DEFAULT '1.0.0',
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sync_at TIMESTAMPTZ,
  last_backup_at TIMESTAMPTZ,
  pending_sync_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.business_settings_sync (
  id TEXT PRIMARY KEY,
  business_name TEXT NOT NULL,
  business_category TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  whatsapp TEXT NOT NULL DEFAULT '',
  cashier_max_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 5,
  enable_credit_sales BOOLEAN NOT NULL DEFAULT TRUE,
  enable_split_payments BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.staff_accounts_sync (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN','SUPERVISOR','CASHIER')),
  permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.products_sync (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_si TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL,
  barcode TEXT,
  category_name TEXT,
  purchase_price_cents BIGINT NOT NULL DEFAULT 0,
  retail_price_cents BIGINT NOT NULL DEFAULT 0,
  stock_qty NUMERIC(12,3) NOT NULL DEFAULT 0,
  min_stock_level NUMERIC(12,3) NOT NULL DEFAULT 5,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sales_sync (
  id TEXT PRIMARY KEY,
  bill_number TEXT NOT NULL UNIQUE,
  invoice_number TEXT,
  status TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  counter_number TEXT NOT NULL,
  cashier_id TEXT NOT NULL,
  cashier_name TEXT NOT NULL,
  customer_name TEXT,
  subtotal_cents BIGINT NOT NULL,
  item_discount_cents BIGINT NOT NULL,
  bill_discount_cents BIGINT NOT NULL,
  total_discount_cents BIGINT NOT NULL,
  tax_amount_cents BIGINT NOT NULL DEFAULT 0,
  grand_total_cents BIGINT NOT NULL,
  paid_amount_cents BIGINT NOT NULL,
  outstanding_cents BIGINT NOT NULL,
  total_cost_cents BIGINT NOT NULL DEFAULT 0,
  gross_profit_cents BIGINT NOT NULL DEFAULT 0,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  device_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS public.expenses_sync (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  payment_method TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  expense_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_logs_sync (
  id TEXT PRIMARY KEY,
  user_name TEXT NOT NULL,
  device_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS public.backup_records_sync (
  id TEXT PRIMARY KEY,
  file_path TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  trigger_type TEXT NOT NULL,
  status TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

-- Indexes for fast mobile & dashboard queries
CREATE INDEX IF NOT EXISTS idx_sales_sync_created_at ON public.sales_sync(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_sync_stock ON public.products_sync(stock_qty, min_stock_level);
CREATE INDEX IF NOT EXISTS idx_expenses_sync_date ON public.expenses_sync(expense_date DESC);

-- Enable Row Level Security on all tables
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_accounts_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_records_sync ENABLE ROW LEVEL SECURITY;

-- Helper function: verify authenticated user is an active Admin/Supervisor
CREATE OR REPLACE FUNCTION private.is_frency_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_profiles
    WHERE id = auth.uid() AND is_active = TRUE
  );
$$;

REVOKE ALL ON FUNCTION private.is_frency_admin() FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_frency_admin() TO authenticated;

-- Strict RLS policies: only authenticated active admins can read/write
CREATE POLICY "admin_self_read" ON public.admin_profiles
  FOR SELECT TO authenticated USING (id = (SELECT auth.uid()));

CREATE POLICY "admin_all_devices" ON public.shop_devices
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

CREATE POLICY "admin_all_settings" ON public.business_settings_sync
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

CREATE POLICY "admin_all_staff" ON public.staff_accounts_sync
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

CREATE POLICY "admin_all_products" ON public.products_sync
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

CREATE POLICY "admin_all_sales" ON public.sales_sync
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

CREATE POLICY "admin_all_expenses" ON public.expenses_sync
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

CREATE POLICY "admin_all_audit" ON public.audit_logs_sync
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

CREATE POLICY "admin_all_backups" ON public.backup_records_sync
  FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

-- Enable Realtime on operational dashboard tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.shop_devices;
ALTER PUBLICATION supabase_realtime ADD TABLE public.sales_sync;
ALTER PUBLICATION supabase_realtime ADD TABLE public.products_sync;
ALTER PUBLICATION supabase_realtime ADD TABLE public.expenses_sync;
ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_accounts_sync;
