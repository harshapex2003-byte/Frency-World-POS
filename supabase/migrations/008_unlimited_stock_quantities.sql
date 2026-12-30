-- One mistyped stock quantity (for example a barcode) must not stop a product from reaching the Web Admin.
ALTER TABLE public.products_sync
  ALTER COLUMN stock_qty TYPE NUMERIC,
  ALTER COLUMN min_stock_level TYPE NUMERIC;
ALTER TABLE public.stock_movements_sync
  ALTER COLUMN qty_change TYPE NUMERIC,
  ALTER COLUMN previous_qty TYPE NUMERIC,
  ALTER COLUMN new_qty TYPE NUMERIC;
