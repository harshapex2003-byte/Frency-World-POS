-- =============================================================================
-- Frency World Smart POS & ERP Pro V9.0 — Full Web Admin Control,
-- True Bidirectional Realtime Sync, Remote Printing & Server-Side RBAC/RPCs
-- =============================================================================

-- 1. Expand admin_profiles to support Supervisor/Cashier remote RBAC cleanly
ALTER TABLE public.admin_profiles ADD COLUMN IF NOT EXISTS permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb;
DO $$ BEGIN
  ALTER TABLE public.admin_profiles DROP CONSTRAINT IF EXISTS admin_profiles_role_check;
  ALTER TABLE public.admin_profiles ADD CONSTRAINT admin_profiles_role_check CHECK (role IN ('SUPER_ADMIN','SUPERVISOR','CASHIER'));
EXCEPTION WHEN others THEN NULL; END $$;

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

CREATE OR REPLACE FUNCTION private.has_frency_permission(p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
DECLARE
  v_prof public.admin_profiles%ROWTYPE;
BEGIN
  SELECT * INTO v_prof FROM public.admin_profiles WHERE id = auth.uid() AND is_active = TRUE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;
  IF v_prof.role = 'SUPER_ADMIN' THEN
    RETURN TRUE;
  END IF;
  IF v_prof.permissions_json ? p_perm THEN
    RETURN TRUE;
  END IF;
  IF v_prof.role = 'SUPERVISOR' AND p_perm IN (
    'pos.sell','pos.discount.item','pos.discount.bill','pos.discount.override','pos.hold_resume',
    'pos.invoice.generate','pos.return.process','pos.history.view','inventory.view','inventory.manage',
    'inventory.adjust','inventory.approve','inventory.stock_count','inventory.labels','services.manage',
    'customers.manage','suppliers.manage','cash.shift','cash.expenses','reports.view','reports.export'
  ) THEN
    RETURN TRUE;
  END IF;
  IF v_prof.role = 'CASHIER' AND p_perm IN (
    'pos.sell','pos.discount.item','pos.discount.bill','pos.hold_resume','pos.invoice.generate',
    'pos.history.view','inventory.view','cash.shift'
  ) THEN
    RETURN TRUE;
  END IF;
  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION private.has_frency_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_frency_permission(TEXT) TO authenticated;

-- 2. Extend existing sync tables with V9.0 bidirectional fields
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS wholesale_price_cents BIGINT;
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS unit_of_measure TEXT NOT NULL DEFAULT 'pcs';
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS size TEXT NOT NULL DEFAULT '';
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS colour TEXT NOT NULL DEFAULT '';
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS variant_group TEXT NOT NULL DEFAULT '';
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS supplier_id TEXT;
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS is_frequently_sold BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS last_modified_by TEXT NOT NULL DEFAULT 'desktop';

ALTER TABLE public.categories_sync ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.customers_sync ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
ALTER TABLE public.customers_sync ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
ALTER TABLE public.customers_sync ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.customer_payments_sync ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.customer_payments_sync ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_payments_idemp ON public.customer_payments_sync(idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS receipt_footer_message TEXT NOT NULL DEFAULT 'Thank you for shopping at Frency World!';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS return_policy_text TEXT NOT NULL DEFAULT 'Items can be exchanged within 7 days with original receipt.';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS invoice_terms_text TEXT NOT NULL DEFAULT 'Thank you for your business.';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS default_paper_size TEXT NOT NULL DEFAULT '80mm';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS auto_print_receipt BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS silent_print_receipt BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS print_receipt_logo BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS receipt_copies INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS tax_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS tax_label TEXT NOT NULL DEFAULT 'VAT';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS tax_reg_number TEXT NOT NULL DEFAULT '';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS invoice_prefix TEXT NOT NULL DEFAULT 'INV';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS receipt_prefix TEXT NOT NULL DEFAULT 'FW';
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS logo_data_url TEXT;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS business_stamp_data_url TEXT;
ALTER TABLE public.business_settings_sync ADD COLUMN IF NOT EXISTS authorized_signature_data_url TEXT;

ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS customer_id TEXT;
ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS customer_phone TEXT;
ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS customer_address TEXT;
ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS cash_received_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS change_given_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.sales_sync ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_sync_idemp ON public.sales_sync(idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.expenses_sync ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.shop_devices ADD COLUMN IF NOT EXISTS conflict_count INTEGER NOT NULL DEFAULT 0;

-- 3. New V9.0 bidirectional ERP & operational tables
CREATE TABLE IF NOT EXISTS public.suppliers_sync (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  outstanding_balance_cents BIGINT NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stock_movements_sync (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  movement_type TEXT NOT NULL,
  qty_change NUMERIC(12,3) NOT NULL,
  previous_qty NUMERIC(12,3) NOT NULL DEFAULT 0,
  new_qty NUMERIC(12,3) NOT NULL DEFAULT 0,
  unit_cost_cents BIGINT NOT NULL DEFAULT 0,
  reference_id TEXT,
  reason TEXT NOT NULL DEFAULT '',
  performed_by TEXT NOT NULL,
  source_origin TEXT NOT NULL DEFAULT 'desktop',
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stock_counts_sync (
  id TEXT PRIMARY KEY,
  session_number TEXT NOT NULL,
  scope TEXT NOT NULL,
  category_id TEXT,
  status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL,
  approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.returns_sync (
  id TEXT PRIMARY KEY,
  return_number TEXT NOT NULL UNIQUE,
  sale_id TEXT NOT NULL,
  refund_amount_cents BIGINT NOT NULL,
  refund_method TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'APPROVED',
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_by TEXT NOT NULL,
  approved_by TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.remote_print_jobs (
  id TEXT PRIMARY KEY DEFAULT ('pj-' || gen_random_uuid()::text),
  sale_id TEXT,
  payment_id TEXT,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('THERMAL_58','THERMAL_80','A4_INVOICE','PAYMENT_RECEIPT')),
  paper_size TEXT NOT NULL DEFAULT '80mm',
  copies INTEGER NOT NULL DEFAULT 1,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  target_device_id TEXT,
  claimed_by_device_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','SUBMITTED','FAILED','CANCELLED','EXPIRED')),
  requires_confirm_after_offline BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '30 minutes'),
  error_message TEXT,
  requested_by TEXT NOT NULL DEFAULT 'Web Admin',
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.sync_conflicts_sync (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entity_label TEXT NOT NULL,
  local_version INTEGER NOT NULL DEFAULT 1,
  remote_version INTEGER NOT NULL DEFAULT 1,
  local_payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  remote_payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  resolution_status TEXT NOT NULL DEFAULT 'OPEN' CHECK (resolution_status IN ('OPEN','RESOLVED_LOCAL','RESOLVED_REMOTE','MERGED')),
  resolved_by TEXT,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_products_sync_updated ON public.products_sync(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_categories_sync_updated ON public.categories_sync(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_customers_sync_updated ON public.customers_sync(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_sync_created ON public.stock_movements_sync(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_remote_print_jobs_status ON public.remote_print_jobs(status, created_at ASC);

-- Enable RLS on all new tables
ALTER TABLE public.suppliers_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_counts_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.returns_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remote_print_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_conflicts_sync ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "admin_all_suppliers" ON public.suppliers_sync FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.has_frency_permission('suppliers.manage')));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "admin_all_stock_movements" ON public.stock_movements_sync FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "admin_all_stock_counts" ON public.stock_counts_sync FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.has_frency_permission('inventory.stock_count')));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "admin_all_returns" ON public.returns_sync FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.has_frency_permission('pos.return.process')));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "admin_all_remote_print_jobs" ON public.remote_print_jobs FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "admin_all_sync_conflicts" ON public.sync_conflicts_sync FOR ALL TO authenticated USING ((SELECT private.is_frency_admin())) WITH CHECK ((SELECT private.is_frency_admin()));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.suppliers_sync, public.stock_movements_sync, public.stock_counts_sync,
  public.returns_sync, public.remote_print_jobs, public.sync_conflicts_sync
TO authenticated;

-- Enable Realtime on bidirectional ERP & remote print tables
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.suppliers_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.stock_movements_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.stock_counts_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.returns_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.remote_print_jobs; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.sync_conflicts_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.business_settings_sync; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4. Atomic Idempotent Server-Side RPCs

-- 4A. Delta-safe stock movement ingestion from Windows POS
CREATE OR REPLACE FUNCTION public.apply_desktop_stock_movement(
  p_id TEXT,
  p_product_id TEXT,
  p_movement_type TEXT,
  p_qty_change NUMERIC,
  p_unit_cost_cents BIGINT,
  p_reference_id TEXT,
  p_reason TEXT,
  p_performed_by TEXT,
  p_idempotency_key TEXT,
  p_created_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prod public.products_sync;
  v_prev NUMERIC;
  v_next NUMERIC;
BEGIN
  IF NOT (SELECT private.is_frency_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF EXISTS (SELECT 1 FROM public.stock_movements_sync WHERE id = p_id OR (p_idempotency_key IS NOT NULL AND idempotency_key = p_idempotency_key)) THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_prod FROM public.products_sync WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  v_prev := COALESCE(v_prod.stock_qty, 0);
  v_next := v_prev + p_qty_change;

  INSERT INTO public.stock_movements_sync (
    id, product_id, movement_type, qty_change, previous_qty, new_qty,
    unit_cost_cents, reference_id, reason, performed_by, source_origin, idempotency_key, created_at
  ) VALUES (
    p_id, p_product_id, p_movement_type, p_qty_change, v_prev, v_next,
    COALESCE(p_unit_cost_cents, 0), p_reference_id, COALESCE(p_reason, ''), COALESCE(p_performed_by, 'desktop'),
    'desktop', COALESCE(p_idempotency_key, p_id), COALESCE(p_created_at, NOW())
  );

  UPDATE public.products_sync
  SET stock_qty = GREATEST(0, v_next),
      version = version + 1,
      updated_at = NOW(),
      last_modified_by = 'desktop'
  WHERE id = p_product_id;

  IF v_next < 0 THEN
    INSERT INTO public.sync_conflicts_sync (
      id, entity_type, entity_id, entity_label, local_version, remote_version,
      local_payload_json, remote_payload_json, resolution_status, detected_at
    ) VALUES (
      'conf-' || gen_random_uuid()::text, 'STOCK', p_product_id, v_prod.name,
      v_prod.version, v_prod.version + 1,
      jsonb_build_object('movement_id', p_id, 'qty_change', p_qty_change, 'reason', p_reason),
      jsonb_build_object('cloud_prev_qty', v_prev, 'computed_qty', v_next),
      'OPEN', NOW()
    );
  END IF;

  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_desktop_stock_movement(TEXT, TEXT, TEXT, NUMERIC, BIGINT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_desktop_stock_movement(TEXT, TEXT, TEXT, NUMERIC, BIGINT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO authenticated;

-- 4B. Full Web Sale V9 (Cash, Card, Bank Transfer, Credit, Split Cash+Credit, Discounts, Invoices, Customer Credit Limit)
CREATE OR REPLACE FUNCTION public.complete_web_sale_v9(
  p_customer_id TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_address TEXT,
  p_payment_method TEXT,
  p_payments JSONB,
  p_cash_received_cents BIGINT,
  p_bill_discount_type TEXT,
  p_bill_discount_value NUMERIC,
  p_generate_invoice BOOLEAN,
  p_due_date TEXT,
  p_items JSONB,
  p_notes TEXT,
  p_idempotency_key TEXT,
  p_allow_credit_override BOOLEAN DEFAULT FALSE
)
RETURNS public.sales_sync
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.sales_sync;
  v_sale public.sales_sync;
  v_item JSONB;
  v_pay JSONB;
  v_product public.products_sync;
  v_customer public.customers_sync;
  v_settings public.business_settings_sync;
  v_subtotal BIGINT := 0;
  v_item_disc_total BIGINT := 0;
  v_after_item_disc BIGINT := 0;
  v_bill_disc BIGINT := 0;
  v_total_disc BIGINT := 0;
  v_grand_total BIGINT := 0;
  v_cost BIGINT := 0;
  v_qty NUMERIC;
  v_unit_price BIGINT;
  v_line_orig BIGINT;
  v_line_disc BIGINT;
  v_line_final BIGINT;
  v_disc_type TEXT;
  v_disc_val NUMERIC;
  v_paid_cents BIGINT := 0;
  v_credit_cents BIGINT := 0;
  v_change_cents BIGINT := 0;
  v_pay_status TEXT := 'PAID';
  v_sale_id TEXT := 'web-' || gen_random_uuid()::text;
  v_bill_number TEXT := 'WEB-' || to_char(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD-HH24MISS-MS');
  v_inv_number TEXT := NULL;
  v_computed_items JSONB := '[]'::jsonb;
  v_pay_amt BIGINT;
  v_pay_method TEXT;
BEGIN
  IF NOT (SELECT private.has_frency_permission('pos.sell')) THEN
    RAISE EXCEPTION 'Permission denied: pos.sell required';
  END IF;

  IF p_idempotency_key IS NOT NULL AND BTRIM(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.sales_sync WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;

  IF p_payment_method NOT IN ('CASH', 'CARD', 'BANK_TRANSFER', 'CREDIT', 'SPLIT') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart cannot be empty';
  END IF;

  SELECT * INTO v_settings FROM public.business_settings_sync WHERE id = 'default';

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'qty')::NUMERIC;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Invalid item quantity'; END IF;

    IF NULLIF(BTRIM(v_item->>'product_id'), '') IS NOT NULL THEN
      SELECT * INTO v_product FROM public.products_sync WHERE id = v_item->>'product_id' AND is_active = TRUE FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Product unavailable'; END IF;
      IF v_product.stock_qty < v_qty THEN
        RAISE EXCEPTION 'Insufficient stock for % (available: %)', v_product.name, v_product.stock_qty;
      END IF;
      v_unit_price := COALESCE((v_item->>'unit_price_cents')::BIGINT, v_product.retail_price_cents);
      v_cost := v_cost + ROUND(v_product.purchase_price_cents * v_qty);
    ELSE
      v_unit_price := COALESCE((v_item->>'unit_price_cents')::BIGINT, 0);
      v_cost := v_cost + ROUND(COALESCE((v_item->>'cost_price_cents')::BIGINT, 0) * v_qty);
    END IF;

    v_line_orig := ROUND(v_unit_price * v_qty);
    v_disc_type := COALESCE(NULLIF(v_item->>'discount_type', ''), 'PERCENT');
    v_disc_val := COALESCE((v_item->>'discount_value')::NUMERIC, 0);
    IF v_disc_type = 'PERCENT' THEN
      v_line_disc := LEAST(v_line_orig, ROUND(v_line_orig * LEAST(100, GREATEST(0, v_disc_val)) / 100.0));
    ELSE
      v_line_disc := LEAST(v_line_orig, GREATEST(0, ROUND(v_disc_val)));
    END IF;
    v_line_final := GREATEST(0, v_line_orig - v_line_disc);

    v_subtotal := v_subtotal + v_line_orig;
    v_item_disc_total := v_item_disc_total + v_line_disc;

    IF NULLIF(BTRIM(v_item->>'product_id'), '') IS NOT NULL THEN
      UPDATE public.products_sync
      SET stock_qty = stock_qty - v_qty, version = version + 1, updated_at = NOW(), last_modified_by = 'web-pos'
      WHERE id = v_product.id;

      INSERT INTO public.stock_movements_sync (
        id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
        reference_id, reason, performed_by, source_origin, idempotency_key, created_at
      ) VALUES (
        'sm-' || gen_random_uuid()::text, v_product.id, 'SALE', -v_qty, v_product.stock_qty, v_product.stock_qty - v_qty,
        v_product.purchase_price_cents, v_sale_id, 'Web POS Sale ' || v_bill_number,
        COALESCE(auth.email(), 'Web Admin'), 'web-pos', COALESCE(p_idempotency_key, v_sale_id) || '-' || v_product.id, NOW()
      );
    END IF;

    v_computed_items := v_computed_items || jsonb_build_object(
      'id', COALESCE(v_item->>'line_id', gen_random_uuid()::text),
      'itemType', COALESCE(v_item->>'item_type', 'PRODUCT'),
      'productId', NULLIF(BTRIM(v_item->>'product_id'), ''),
      'sku', COALESCE(v_item->>'sku', v_product.sku, ''),
      'barcode', COALESCE(v_item->>'barcode', v_product.barcode, ''),
      'name', COALESCE(v_item->>'name', v_product.name, 'Item'),
      'nameSi', COALESCE(v_item->>'name_si', v_product.name_si, ''),
      'qty', v_qty,
      'unitPriceCents', v_unit_price,
      'costPriceCents', COALESCE(v_product.purchase_price_cents, 0),
      'originalAmountCents', v_line_orig,
      'discountType', v_disc_type,
      'discountValue', v_disc_val,
      'discountCents', v_line_disc,
      'finalAmountCents', v_line_final
    );
  END LOOP;

  v_after_item_disc := GREATEST(0, v_subtotal - v_item_disc_total);
  IF COALESCE(p_bill_discount_type, 'PERCENT') = 'PERCENT' THEN
    v_bill_disc := LEAST(v_after_item_disc, ROUND(v_after_item_disc * LEAST(100, GREATEST(0, COALESCE(p_bill_discount_value, 0))) / 100.0));
  ELSE
    v_bill_disc := LEAST(v_after_item_disc, GREATEST(0, ROUND(COALESCE(p_bill_discount_value, 0))));
  END IF;
  v_total_disc := v_item_disc_total + v_bill_disc;
  v_grand_total := GREATEST(0, v_subtotal - v_total_disc);

  IF v_subtotal > 0 AND (v_total_disc::NUMERIC / v_subtotal::NUMERIC) * 100 > COALESCE(v_settings.cashier_max_discount_percent, 5) THEN
    IF NOT (SELECT private.has_frency_permission('pos.discount.override')) THEN
      RAISE EXCEPTION 'Discount exceeds limit and requires override permission';
    END IF;
  END IF;

  FOR v_pay IN SELECT value FROM jsonb_array_elements(COALESCE(p_payments, '[]'::jsonb))
  LOOP
    v_pay_amt := GREATEST(0, COALESCE((v_pay->>'amountCents')::BIGINT, (v_pay->>'amount_cents')::BIGINT, 0));
    v_pay_method := v_pay->>'method';
    IF v_pay_method = 'CREDIT' THEN
      v_credit_cents := v_credit_cents + v_pay_amt;
    ELSE
      v_paid_cents := v_paid_cents + v_pay_amt;
    END IF;
  END LOOP;

  IF p_payment_method = 'CREDIT' AND v_credit_cents = 0 AND v_paid_cents = 0 THEN
    v_credit_cents := v_grand_total;
  ELSIF p_payment_method <> 'CREDIT' AND v_paid_cents = 0 AND v_credit_cents = 0 THEN
    v_paid_cents := v_grand_total;
  END IF;

  IF (v_paid_cents + v_credit_cents) < v_grand_total THEN
    RAISE EXCEPTION 'Payment + credit total (%) is less than grand total (%)', (v_paid_cents + v_credit_cents), v_grand_total;
  END IF;

  v_credit_cents := GREATEST(0, v_grand_total - v_paid_cents);
  IF v_credit_cents > 0 THEN
    IF NULLIF(BTRIM(p_customer_id), '') IS NULL THEN
      RAISE EXCEPTION 'A registered customer is required for credit balance';
    END IF;
    SELECT * INTO v_customer FROM public.customers_sync WHERE id = p_customer_id AND is_active = TRUE FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Registered customer not found'; END IF;
    IF v_customer.credit_limit_cents > 0 AND (v_customer.outstanding_balance_cents + v_credit_cents) > v_customer.credit_limit_cents AND NOT COALESCE(p_allow_credit_override, FALSE) THEN
      RAISE EXCEPTION 'Customer credit limit exceeded';
    END IF;
    UPDATE public.customers_sync
    SET outstanding_balance_cents = outstanding_balance_cents + v_credit_cents,
        version = version + 1,
        updated_at = NOW()
    WHERE id = v_customer.id;
  END IF;

  IF v_paid_cents >= v_grand_total THEN
    v_pay_status := 'PAID';
  ELSIF v_paid_cents > 0 THEN
    v_pay_status := 'PARTIALLY_PAID';
  ELSE
    v_pay_status := 'UNPAID';
  END IF;

  v_change_cents := GREATEST(0, COALESCE(p_cash_received_cents, 0) - v_paid_cents);
  IF COALESCE(p_generate_invoice, FALSE) THEN
    v_inv_number := 'INV-WEB-' || to_char(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD-HH24MISS');
  END IF;

  INSERT INTO public.sales_sync (
    id, bill_number, invoice_number, status, payment_status, payment_method,
    counter_number, cashier_id, cashier_name, customer_id, customer_name, customer_phone, customer_address,
    subtotal_cents, item_discount_cents, bill_discount_cents, total_discount_cents,
    tax_amount_cents, grand_total_cents, paid_amount_cents, outstanding_cents,
    cash_received_cents, change_given_cents, total_cost_cents, gross_profit_cents,
    due_date, notes, items_json, device_id, version, idempotency_key, created_at, updated_at
  ) VALUES (
    v_sale_id, v_bill_number, v_inv_number, 'COMPLETED', v_pay_status, p_payment_method,
    'Web POS', auth.uid()::text, COALESCE(auth.email(), 'Web Admin'),
    NULLIF(BTRIM(p_customer_id), ''), COALESCE(v_customer.name, NULLIF(BTRIM(p_customer_name), '')),
    COALESCE(v_customer.phone, NULLIF(BTRIM(p_customer_phone), '')), COALESCE(v_customer.address, NULLIF(BTRIM(p_customer_address), '')),
    v_subtotal, v_item_disc_total, v_bill_disc, v_total_disc,
    0, v_grand_total, LEAST(v_grand_total, v_paid_cents), v_credit_cents,
    COALESCE(p_cash_received_cents, v_paid_cents), v_change_cents, v_cost, v_grand_total - v_cost,
    NULLIF(BTRIM(p_due_date), ''), NULLIF(BTRIM(p_notes), ''), v_computed_items,
    'web-pos', 1, NULLIF(BTRIM(p_idempotency_key), ''), NOW(), NOW()
  ) RETURNING * INTO v_sale;

  INSERT INTO public.audit_logs_sync (id, user_name, device_id, action, entity_type, entity_id, reason, created_at)
  VALUES ('aud-' || gen_random_uuid()::text, COALESCE(auth.email(), 'Web Admin'), 'web-pos', 'COMPLETE_SALE', 'SALE', v_sale_id, v_bill_number, NOW());

  RETURN v_sale;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_web_sale_v9(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, BIGINT, TEXT, NUMERIC, BOOLEAN, TEXT, JSONB, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_web_sale_v9(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, BIGINT, TEXT, NUMERIC, BOOLEAN, TEXT, JSONB, TEXT, TEXT, BOOLEAN) TO authenticated;

-- 4C. Customer Credit Repayment RPC (never counts as sale revenue, never modifies stock)
CREATE OR REPLACE FUNCTION public.record_web_customer_payment_v9(
  p_customer_id TEXT,
  p_amount_cents BIGINT,
  p_method TEXT,
  p_reference TEXT,
  p_sale_id TEXT,
  p_notes TEXT,
  p_idempotency_key TEXT
)
RETURNS public.customer_payments_sync
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.customer_payments_sync;
  v_rec public.customer_payments_sync;
  v_cust public.customers_sync;
  v_sale public.sales_sync;
  v_prev BIGINT;
  v_applied BIGINT;
  v_new_bal BIGINT;
  v_remaining BIGINT;
  v_alloc BIGINT;
  v_next_paid BIGINT;
  v_next_out BIGINT;
  v_next_st TEXT;
  v_bill_no TEXT := NULL;
  v_rcp_no TEXT := 'RCP-W' || to_char(NOW() AT TIME ZONE 'Asia/Colombo', 'YYMMDDHH24MISS');
  v_pay_id TEXT := 'cp-' || gen_random_uuid()::text;
BEGIN
  IF NOT (SELECT private.has_frency_permission('customers.manage')) THEN
    RAISE EXCEPTION 'Permission denied: customers.manage required';
  END IF;
  IF p_idempotency_key IS NOT NULL AND BTRIM(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.customer_payments_sync WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;
  IF p_amount_cents <= 0 THEN RAISE EXCEPTION 'Amount must be positive'; END IF;
  IF p_method NOT IN ('CASH', 'CARD', 'BANK_TRANSFER') THEN RAISE EXCEPTION 'Invalid payment method'; END IF;

  SELECT * INTO v_cust FROM public.customers_sync WHERE id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found'; END IF;

  v_prev := COALESCE(v_cust.outstanding_balance_cents, 0);
  v_applied := CASE WHEN v_prev > 0 THEN LEAST(p_amount_cents, v_prev) ELSE p_amount_cents END;
  v_new_bal := GREATEST(0, v_prev - v_applied);

  UPDATE public.customers_sync
  SET outstanding_balance_cents = v_new_bal, version = version + 1, updated_at = NOW()
  WHERE id = p_customer_id;

  IF NULLIF(BTRIM(p_sale_id), '') IS NOT NULL THEN
    SELECT * INTO v_sale FROM public.sales_sync WHERE id = p_sale_id FOR UPDATE;
    IF FOUND THEN
      v_bill_no := v_sale.bill_number;
      v_next_paid := LEAST(v_sale.grand_total_cents, v_sale.paid_amount_cents + v_applied);
      v_next_out := GREATEST(0, v_sale.grand_total_cents - v_next_paid);
      v_next_st := CASE WHEN v_next_out = 0 THEN 'PAID' WHEN v_next_paid > 0 THEN 'PARTIALLY_PAID' ELSE 'UNPAID' END;
      UPDATE public.sales_sync
      SET paid_amount_cents = v_next_paid, outstanding_cents = v_next_out, payment_status = v_next_st, version = version + 1, updated_at = NOW()
      WHERE id = p_sale_id;
    END IF;
  ELSE
    v_remaining := v_applied;
    FOR v_sale IN
      SELECT * FROM public.sales_sync
      WHERE (customer_id = p_customer_id OR customer_name = v_cust.name) AND outstanding_cents > 0
      ORDER BY created_at ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_alloc := LEAST(v_remaining, v_sale.outstanding_cents);
      v_next_paid := v_sale.paid_amount_cents + v_alloc;
      v_next_out := v_sale.outstanding_cents - v_alloc;
      v_next_st := CASE WHEN v_next_out = 0 THEN 'PAID' WHEN v_next_paid > 0 THEN 'PARTIALLY_PAID' ELSE 'UNPAID' END;
      UPDATE public.sales_sync
      SET paid_amount_cents = v_next_paid, outstanding_cents = v_next_out, payment_status = v_next_st, version = version + 1, updated_at = NOW()
      WHERE id = v_sale.id;
      v_remaining := v_remaining - v_alloc;
    END LOOP;
  END IF;

  INSERT INTO public.customer_payments_sync (
    id, receipt_number, customer_id, customer_name, sale_id, bill_number, amount_cents,
    method, reference, previous_balance_cents, new_balance_cents, recorded_by, notes, idempotency_key, created_at
  ) VALUES (
    v_pay_id, v_rcp_no, p_customer_id, v_cust.name, NULLIF(BTRIM(p_sale_id), ''), v_bill_no, v_applied,
    p_method, NULLIF(BTRIM(p_reference), ''), v_prev, v_new_bal, COALESCE(auth.email(), 'Web Admin'),
    NULLIF(BTRIM(p_notes), ''), NULLIF(BTRIM(p_idempotency_key), ''), NOW()
  ) RETURNING * INTO v_rec;

  INSERT INTO public.audit_logs_sync (id, user_name, device_id, action, entity_type, entity_id, reason, created_at)
  VALUES ('aud-' || gen_random_uuid()::text, COALESCE(auth.email(), 'Web Admin'), 'web-admin', 'CUSTOMER_PAYMENT', 'CUSTOMER', p_customer_id, v_rcp_no || ' ' || v_applied, NOW());

  RETURN v_rec;
END;
$$;
REVOKE ALL ON FUNCTION public.record_web_customer_payment_v9(TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_web_customer_payment_v9(TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 4D. Authorized Web Stock Adjustment / Receiving RPC
CREATE OR REPLACE FUNCTION public.adjust_web_stock_v9(
  p_product_id TEXT,
  p_movement_type TEXT,
  p_qty NUMERIC,
  p_unit_cost_cents BIGINT,
  p_supplier_id TEXT,
  p_reason TEXT,
  p_idempotency_key TEXT
)
RETURNS public.stock_movements_sync
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.stock_movements_sync;
  v_mov public.stock_movements_sync;
  v_prod public.products_sync;
  v_is_add BOOLEAN;
  v_delta NUMERIC;
  v_prev NUMERIC;
  v_next NUMERIC;
BEGIN
  IF NOT (SELECT private.has_frency_permission('inventory.adjust')) THEN
    RAISE EXCEPTION 'Permission denied: inventory.adjust required';
  END IF;
  IF p_idempotency_key IS NOT NULL AND BTRIM(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.stock_movements_sync WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;
  IF p_movement_type NOT IN ('PURCHASE','ADJUSTMENT_ADD','ADJUSTMENT_SUB','DAMAGED','MISSING','SUPPLIER_RETURN') THEN
    RAISE EXCEPTION 'Invalid movement type';
  END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be greater than zero'; END IF;

  SELECT * INTO v_prod FROM public.products_sync WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;

  v_is_add := p_movement_type IN ('PURCHASE', 'ADJUSTMENT_ADD');
  v_delta := CASE WHEN v_is_add THEN ABS(p_qty) ELSE -ABS(p_qty) END;
  v_prev := v_prod.stock_qty;
  v_next := GREATEST(0, v_prev + v_delta);

  UPDATE public.products_sync
  SET stock_qty = v_next,
      purchase_price_cents = CASE WHEN p_movement_type = 'PURCHASE' AND COALESCE(p_unit_cost_cents, 0) > 0 THEN p_unit_cost_cents ELSE purchase_price_cents END,
      version = version + 1,
      updated_at = NOW(),
      last_modified_by = 'web-admin'
  WHERE id = p_product_id;

  INSERT INTO public.stock_movements_sync (
    id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
    reference_id, reason, performed_by, source_origin, idempotency_key, created_at
  ) VALUES (
    'sm-' || gen_random_uuid()::text, p_product_id, p_movement_type, v_delta, v_prev, v_next,
    COALESCE(p_unit_cost_cents, v_prod.purchase_price_cents), NULLIF(BTRIM(p_supplier_id), ''),
    COALESCE(NULLIF(BTRIM(p_reason), ''), p_movement_type), COALESCE(auth.email(), 'Web Admin'),
    'web-admin', NULLIF(BTRIM(p_idempotency_key), ''), NOW()
  ) RETURNING * INTO v_mov;

  INSERT INTO public.audit_logs_sync (id, user_name, device_id, action, entity_type, entity_id, reason, created_at)
  VALUES ('aud-' || gen_random_uuid()::text, COALESCE(auth.email(), 'Web Admin'), 'web-admin', 'STOCK_ADJUSTMENT', 'PRODUCT', p_product_id, p_movement_type || ': ' || v_delta, NOW());

  RETURN v_mov;
END;
$$;
REVOKE ALL ON FUNCTION public.adjust_web_stock_v9(TEXT, TEXT, NUMERIC, BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_web_stock_v9(TEXT, TEXT, NUMERIC, BIGINT, TEXT, TEXT, TEXT) TO authenticated;

-- 4E. Authorized Web Return / Refund RPC
CREATE OR REPLACE FUNCTION public.process_web_return_v9(
  p_sale_id TEXT,
  p_items JSONB,
  p_refund_method TEXT,
  p_reason TEXT,
  p_idempotency_key TEXT
)
RETURNS public.returns_sync
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.returns_sync;
  v_ret public.returns_sync;
  v_sale public.sales_sync;
  v_item JSONB;
  v_prod public.products_sync;
  v_refund_total BIGINT := 0;
  v_line_refund BIGINT;
  v_qty NUMERIC;
  v_restore BOOLEAN;
  v_pid TEXT;
  v_ret_id TEXT := 'ret-' || gen_random_uuid()::text;
  v_ret_no TEXT := 'RET-W' || to_char(NOW() AT TIME ZONE 'Asia/Colombo', 'YYMMDDHH24MISS');
  v_new_status TEXT;
BEGIN
  IF NOT (SELECT private.has_frency_permission('pos.return.process')) THEN
    RAISE EXCEPTION 'Permission denied: pos.return.process required';
  END IF;
  IF p_idempotency_key IS NOT NULL AND BTRIM(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.returns_sync WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;
  IF p_refund_method NOT IN ('CASH', 'CARD', 'BANK_TRANSFER', 'CREDIT_ADJUSTMENT') THEN
    RAISE EXCEPTION 'Invalid refund method';
  END IF;

  SELECT * INTO v_sale FROM public.sales_sync WHERE id = p_sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'qty')::NUMERIC, 0);
    IF v_qty <= 0 THEN CONTINUE; END IF;
    v_line_refund := GREATEST(0, COALESCE((v_item->>'refund_cents')::BIGINT, 0));
    v_refund_total := v_refund_total + v_line_refund;
    v_restore := COALESCE((v_item->>'restore_stock')::BOOLEAN, TRUE);
    v_pid := NULLIF(BTRIM(v_item->>'product_id'), '');

    IF v_restore AND v_pid IS NOT NULL THEN
      SELECT * INTO v_prod FROM public.products_sync WHERE id = v_pid FOR UPDATE;
      IF FOUND THEN
        UPDATE public.products_sync
        SET stock_qty = stock_qty + v_qty, version = version + 1, updated_at = NOW()
        WHERE id = v_pid;

        INSERT INTO public.stock_movements_sync (
          id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
          reference_id, reason, performed_by, source_origin, idempotency_key, created_at
        ) VALUES (
          'sm-' || gen_random_uuid()::text, v_pid, 'RETURN', v_qty, v_prod.stock_qty, v_prod.stock_qty + v_qty,
          v_prod.purchase_price_cents, v_ret_id, COALESCE(p_reason, v_ret_no),
          COALESCE(auth.email(), 'Web Admin'), 'web-admin', COALESCE(p_idempotency_key, v_ret_id) || '-' || v_pid, NOW()
        );
      END IF;
    END IF;
  END LOOP;

  IF p_refund_method = 'CREDIT_ADJUSTMENT' AND v_sale.customer_id IS NOT NULL AND v_refund_total > 0 THEN
    UPDATE public.customers_sync
    SET outstanding_balance_cents = GREATEST(0, outstanding_balance_cents - v_refund_total),
        version = version + 1,
        updated_at = NOW()
    WHERE id = v_sale.customer_id;
  END IF;

  v_new_status := CASE WHEN v_refund_total >= v_sale.grand_total_cents THEN 'RETURNED' ELSE 'PARTIALLY_RETURNED' END;
  UPDATE public.sales_sync SET status = v_new_status, version = version + 1, updated_at = NOW() WHERE id = p_sale_id;

  INSERT INTO public.returns_sync (
    id, return_number, sale_id, refund_amount_cents, refund_method, reason, status,
    items_json, requested_by, approved_by, idempotency_key, created_at
  ) VALUES (
    v_ret_id, v_ret_no, p_sale_id, v_refund_total, p_refund_method, COALESCE(NULLIF(BTRIM(p_reason), ''), 'Remote Return'),
    'APPROVED', p_items, COALESCE(auth.email(), 'Web Admin'), COALESCE(auth.email(), 'Web Admin'),
    NULLIF(BTRIM(p_idempotency_key), ''), NOW()
  ) RETURNING * INTO v_ret;

  INSERT INTO public.audit_logs_sync (id, user_name, device_id, action, entity_type, entity_id, reason, created_at)
  VALUES ('aud-' || gen_random_uuid()::text, COALESCE(auth.email(), 'Web Admin'), 'web-admin', 'PROCESS_RETURN', 'RETURN', v_ret_id, v_ret_no || ': ' || v_refund_total, NOW());

  RETURN v_ret;
END;
$$;
REVOKE ALL ON FUNCTION public.process_web_return_v9(TEXT, JSONB, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_web_return_v9(TEXT, JSONB, TEXT, TEXT, TEXT) TO authenticated;

-- 4F. Atomic Remote Print Job Claim RPC (prevents duplicate printing across devices/retries)
CREATE OR REPLACE FUNCTION public.claim_remote_print_job(
  p_job_id TEXT,
  p_device_id TEXT
)
RETURNS public.remote_print_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job public.remote_print_jobs;
BEGIN
  IF NOT (SELECT private.is_frency_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  -- Mark expired jobs cleanly
  UPDATE public.remote_print_jobs
  SET status = 'EXPIRED', updated_at = NOW(), error_message = 'Job expired while shop PC was offline'
  WHERE status = 'PENDING' AND expires_at IS NOT NULL AND expires_at < NOW();

  UPDATE public.remote_print_jobs
  SET status = 'PROCESSING',
      claimed_by_device_id = p_device_id,
      updated_at = NOW()
  WHERE id = p_job_id
    AND status = 'PENDING'
    AND (target_device_id IS NULL OR target_device_id = p_device_id)
    AND (expires_at IS NULL OR expires_at >= NOW())
  RETURNING * INTO v_job;

  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_remote_print_job(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_remote_print_job(TEXT, TEXT) TO authenticated;

-- 5. Strict Role/Permission RLS Write Hardening on Core Sync Tables (prevents direct API privilege bypass)
DROP POLICY IF EXISTS "admin_all_products" ON public.products_sync;
CREATE POLICY "staff_read_products" ON public.products_sync FOR SELECT TO authenticated USING ((SELECT private.is_frency_admin()));
CREATE POLICY "mgr_write_products" ON public.products_sync FOR ALL TO authenticated
  USING ((SELECT private.has_frency_permission('inventory.manage')))
  WITH CHECK ((SELECT private.has_frency_permission('inventory.manage')));

DROP POLICY IF EXISTS "admin_all_categories" ON public.categories_sync;
CREATE POLICY "staff_read_categories" ON public.categories_sync FOR SELECT TO authenticated USING ((SELECT private.is_frency_admin()));
CREATE POLICY "mgr_write_categories" ON public.categories_sync FOR ALL TO authenticated
  USING ((SELECT private.has_frency_permission('inventory.manage')))
  WITH CHECK ((SELECT private.has_frency_permission('inventory.manage')));

DROP POLICY IF EXISTS "admin_all_customers" ON public.customers_sync;
CREATE POLICY "staff_read_customers" ON public.customers_sync FOR SELECT TO authenticated USING ((SELECT private.is_frency_admin()));
CREATE POLICY "mgr_write_customers" ON public.customers_sync FOR ALL TO authenticated
  USING ((SELECT private.has_frency_permission('customers.manage')))
  WITH CHECK ((SELECT private.has_frency_permission('customers.manage')));

DROP POLICY IF EXISTS "admin_all_staff" ON public.staff_accounts_sync;
CREATE POLICY "staff_read_staff" ON public.staff_accounts_sync FOR SELECT TO authenticated USING ((SELECT private.is_frency_admin()));
CREATE POLICY "mgr_write_staff" ON public.staff_accounts_sync FOR ALL TO authenticated
  USING ((SELECT private.has_frency_permission('users.manage')))
  WITH CHECK ((SELECT private.has_frency_permission('users.manage')));

DROP POLICY IF EXISTS "admin_all_settings" ON public.business_settings_sync;
CREATE POLICY "staff_read_settings" ON public.business_settings_sync FOR SELECT TO authenticated USING ((SELECT private.is_frency_admin()));
CREATE POLICY "mgr_write_settings" ON public.business_settings_sync FOR ALL TO authenticated
  USING ((SELECT private.has_frency_permission('settings.manage')))
  WITH CHECK ((SELECT private.has_frency_permission('settings.manage')));

DROP POLICY IF EXISTS "admin_all_expenses" ON public.expenses_sync;
CREATE POLICY "staff_read_expenses" ON public.expenses_sync FOR SELECT TO authenticated USING ((SELECT private.is_frency_admin()));
CREATE POLICY "mgr_write_expenses" ON public.expenses_sync FOR ALL TO authenticated
  USING ((SELECT private.has_frency_permission('cash.expenses')))
  WITH CHECK ((SELECT private.has_frency_permission('cash.expenses')));
