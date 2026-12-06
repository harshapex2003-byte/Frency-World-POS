-- =============================================================================
-- Frency World Smart POS & ERP Pro V11.0 — Unified Desktop + Web Admin ERP Sync
-- Strictly additive & idempotent: preserves all existing tables, columns, and rows.
-- =============================================================================

-- 1. Printing & Graphic Design Services Sync Table
CREATE TABLE IF NOT EXISTS public.services_sync (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_si TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'Printing',
  pricing_unit TEXT NOT NULL DEFAULT 'PAGE' CHECK (pricing_unit IN ('PAGE','SHEET','ITEM','SIZE','CUSTOM')),
  default_price_cents BIGINT NOT NULL DEFAULT 0,
  cost_estimate_cents BIGINT NOT NULL DEFAULT 0,
  material_product_id TEXT,
  material_qty_per_unit NUMERIC(12,3) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Cash Register Shifts & Cash Movements Sync Tables
CREATE TABLE IF NOT EXISTS public.cash_shifts_sync (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  counter_number TEXT NOT NULL DEFAULT 'Counter 1',
  status TEXT NOT NULL CHECK (status IN ('OPEN','CLOSED')),
  opening_cash_cents BIGINT NOT NULL DEFAULT 0,
  expected_cash_cents BIGINT NOT NULL DEFAULT 0,
  actual_cash_cents BIGINT,
  variance_cents BIGINT,
  notes TEXT NOT NULL DEFAULT '',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cash_movements_sync (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL REFERENCES public.cash_shifts_sync(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('CASH_IN','CASH_OUT')),
  amount_cents BIGINT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_services_sync_updated ON public.services_sync(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_shifts_sync_updated ON public.cash_shifts_sync(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_movements_sync_shift ON public.cash_movements_sync(created_at DESC);

-- 3. Extend business_settings_sync with Printer, Counter & Backup Retention fields
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS counter_number TEXT NOT NULL DEFAULT 'Counter 1';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS default_receipt_printer TEXT NOT NULL DEFAULT '';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS default_a4_printer TEXT NOT NULL DEFAULT '';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS default_label_printer TEXT NOT NULL DEFAULT '';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS open_cash_drawer_on_cash BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS auto_cut_receipt BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS backup_retention_daily INTEGER NOT NULL DEFAULT 7;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS backup_retention_weekly INTEGER NOT NULL DEFAULT 4;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS backup_retention_monthly INTEGER NOT NULL DEFAULT 3;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS storage_warning_threshold_percent INTEGER NOT NULL DEFAULT 85;

-- 4. Enable RLS & Enforce Server-Side Granular Role Permissions
ALTER TABLE public.services_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_shifts_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_movements_sync ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "admin_all_services" ON public.services_sync
    FOR ALL TO authenticated
    USING ((SELECT private.is_frency_admin()))
    WITH CHECK ((SELECT private.has_frency_permission('services.manage')));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "admin_all_cash_shifts" ON public.cash_shifts_sync
    FOR ALL TO authenticated
    USING ((SELECT private.is_frency_admin()))
    WITH CHECK ((SELECT private.has_frency_permission('cash.shift')));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "admin_all_cash_movements" ON public.cash_movements_sync
    FOR ALL TO authenticated
    USING ((SELECT private.is_frency_admin()))
    WITH CHECK ((SELECT private.has_frency_permission('cash.shift')));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Tighten existing broad policies to require exact RBAC permission on writes (SUPER_ADMIN always passes)
DROP POLICY IF EXISTS "admin_all_settings" ON public.business_settings_sync;
CREATE POLICY "admin_all_settings" ON public.business_settings_sync
  FOR ALL TO authenticated
  USING ((SELECT private.is_frency_admin()))
  WITH CHECK ((SELECT private.has_frency_permission('settings.manage')));

DROP POLICY IF EXISTS "admin_all_staff" ON public.staff_accounts_sync;
CREATE POLICY "admin_all_staff" ON public.staff_accounts_sync
  FOR ALL TO authenticated
  USING ((SELECT private.is_frency_admin()))
  WITH CHECK ((SELECT private.has_frency_permission('users.manage')));

DROP POLICY IF EXISTS "admin_all_products" ON public.products_sync;
CREATE POLICY "admin_all_products" ON public.products_sync
  FOR ALL TO authenticated
  USING ((SELECT private.is_frency_admin()))
  WITH CHECK ((SELECT private.has_frency_permission('inventory.manage')));

DROP POLICY IF EXISTS "admin_all_expenses" ON public.expenses_sync;
CREATE POLICY "admin_all_expenses" ON public.expenses_sync
  FOR ALL TO authenticated
  USING ((SELECT private.is_frency_admin()))
  WITH CHECK ((SELECT private.has_frency_permission('cash.expenses')));

DROP POLICY IF EXISTS "admin_all_backups" ON public.backup_records_sync;
CREATE POLICY "admin_all_backups" ON public.backup_records_sync
  FOR ALL TO authenticated
  USING ((SELECT private.is_frency_admin()))
  WITH CHECK ((SELECT private.has_frency_permission('backup.manage')));

DROP POLICY IF EXISTS "admin_all_sync_conflicts" ON public.sync_conflicts_sync;
CREATE POLICY "admin_all_sync_conflicts" ON public.sync_conflicts_sync
  FOR ALL TO authenticated
  USING ((SELECT private.is_frency_admin()))
  WITH CHECK ((SELECT private.has_frency_permission('sync.manage')));

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.services_sync, public.cash_shifts_sync, public.cash_movements_sync
TO authenticated;

-- 5. Enable Realtime for Services & Cash Register Shifts
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.services_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.cash_shifts_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.cash_movements_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
