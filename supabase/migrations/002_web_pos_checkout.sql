-- Atomic checkout for the authenticated Frency World web POS.
CREATE OR REPLACE FUNCTION public.complete_web_pos_sale(
  p_customer_name TEXT,
  p_payment_method TEXT,
  p_paid_amount_cents BIGINT,
  p_items JSONB
)
RETURNS public.sales_sync
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sale public.sales_sync;
  v_item JSONB;
  v_product public.products_sync;
  v_subtotal BIGINT := 0;
  v_cost BIGINT := 0;
  v_qty NUMERIC;
  v_sale_id TEXT := 'web-' || gen_random_uuid()::text;
  v_bill_number TEXT := 'WEB-' || to_char(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD-HH24MISS-MS');
BEGIN
  IF NOT (SELECT private.is_frency_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_payment_method NOT IN ('CASH', 'CARD', 'CREDIT') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'quantity')::NUMERIC;
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;

    SELECT * INTO v_product
    FROM public.products_sync
    WHERE id = v_item->>'product_id' AND is_active = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN RAISE EXCEPTION 'Product is unavailable'; END IF;
    IF v_product.stock_qty < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for %', v_product.name;
    END IF;

    v_subtotal := v_subtotal + ROUND(v_product.retail_price_cents * v_qty);
    v_cost := v_cost + ROUND(v_product.purchase_price_cents * v_qty);

    UPDATE public.products_sync
    SET stock_qty = stock_qty - v_qty,
        version = version + 1,
        updated_at = NOW()
    WHERE id = v_product.id;
  END LOOP;

  IF p_payment_method <> 'CREDIT' AND p_paid_amount_cents < v_subtotal THEN
    RAISE EXCEPTION 'Paid amount is insufficient';
  END IF;

  INSERT INTO public.sales_sync (
    id, bill_number, invoice_number, status, payment_status, payment_method,
    counter_number, cashier_id, cashier_name, customer_name, subtotal_cents,
    item_discount_cents, bill_discount_cents, total_discount_cents,
    tax_amount_cents, grand_total_cents, paid_amount_cents, outstanding_cents,
    total_cost_cents, gross_profit_cents, items_json, device_id, version, created_at
  ) VALUES (
    v_sale_id, v_bill_number, NULL, 'COMPLETED',
    CASE WHEN p_payment_method = 'CREDIT' THEN 'DUE' ELSE 'PAID' END,
    p_payment_method, 'Web POS', auth.uid()::text, 'Web Admin',
    NULLIF(BTRIM(p_customer_name), ''), v_subtotal, 0, 0, 0, 0, v_subtotal,
    CASE WHEN p_payment_method = 'CREDIT' THEN 0 ELSE p_paid_amount_cents END,
    CASE WHEN p_payment_method = 'CREDIT' THEN v_subtotal ELSE 0 END,
    v_cost, v_subtotal - v_cost, p_items, 'web-pos', 1, NOW()
  ) RETURNING * INTO v_sale;

  RETURN v_sale;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_web_pos_sale(TEXT, TEXT, BIGINT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_web_pos_sale(TEXT, TEXT, BIGINT, JSONB) TO authenticated;
