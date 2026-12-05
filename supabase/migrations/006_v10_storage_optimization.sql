-- =============================================================================
-- Frency World Smart POS & ERP Pro V10.0 — Storage & Image Optimization,
-- Supabase Usage Telemetry RPC & Thumbnail Storage Bucket
-- =============================================================================

-- 1. Lightweight thumbnail hash/URL metadata on products_sync (no Base64 blobs in DB rows)
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS thumbnail_hash TEXT;
ALTER TABLE public.products_sync ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;

CREATE INDEX IF NOT EXISTS idx_products_sync_thumb_hash ON public.products_sync(thumbnail_hash) WHERE thumbnail_hash IS NOT NULL;

-- 2. Create Supabase Storage bucket for compressed deduplicated product thumbnails (~30-100 KB WebP)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('product-thumbs', 'product-thumbs', TRUE, 262144, ARRAY['image/webp', 'image/jpeg', 'image/png'])
    ON CONFLICT (id) DO UPDATE SET file_size_limit = 262144, allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png'];
  END IF;
EXCEPTION WHEN others THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    CREATE POLICY "frency_thumbs_public_read" ON storage.objects
      FOR SELECT TO authenticated, anon USING (bucket_id = 'product-thumbs');
  END IF;
EXCEPTION WHEN duplicate_object OR others THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    CREATE POLICY "frency_thumbs_admin_write" ON storage.objects
      FOR INSERT TO authenticated WITH CHECK (bucket_id = 'product-thumbs' AND (SELECT private.has_frency_permission('inventory.manage')));
  END IF;
EXCEPTION WHEN duplicate_object OR others THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    CREATE POLICY "frency_thumbs_admin_update" ON storage.objects
      FOR UPDATE TO authenticated USING (bucket_id = 'product-thumbs' AND (SELECT private.has_frency_permission('inventory.manage')));
  END IF;
EXCEPTION WHEN duplicate_object OR others THEN NULL;
END $$;

-- 3. Accurate measured Supabase database & file storage telemetry RPC
CREATE OR REPLACE FUNCTION public.get_supabase_storage_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
DECLARE
  v_db_bytes BIGINT := 0;
  v_storage_bytes BIGINT := 0;
  v_storage_count BIGINT := 0;
  v_sales_count BIGINT := 0;
  v_products_count BIGINT := 0;
  v_customers_count BIGINT := 0;
  v_movements_count BIGINT := 0;
BEGIN
  IF NOT (SELECT private.is_frency_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_db_bytes := pg_database_size(current_database());
  SELECT COUNT(*) INTO v_sales_count FROM public.sales_sync;
  SELECT COUNT(*) INTO v_products_count FROM public.products_sync;
  SELECT COUNT(*) INTO v_customers_count FROM public.customers_sync;
  SELECT COUNT(*) INTO v_movements_count FROM public.stock_movements_sync;

  BEGIN
    SELECT COALESCE(SUM(NULLIF(metadata->>'size', '')::bigint), 0), COUNT(*)
    INTO v_storage_bytes, v_storage_count
    FROM storage.objects
    WHERE bucket_id = 'product-thumbs';
  EXCEPTION WHEN others THEN
    v_storage_bytes := 0;
    v_storage_count := 0;
  END;

  RETURN jsonb_build_object(
    'db_bytes', v_db_bytes,
    'storage_bytes', v_storage_bytes,
    'storage_object_count', v_storage_count,
    'sales_count', v_sales_count,
    'products_count', v_products_count,
    'customers_count', v_customers_count,
    'movements_count', v_movements_count,
    'db_quota_bytes', 524288000,
    'storage_quota_bytes', 1073741824,
    'measured_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_supabase_storage_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_supabase_storage_stats() TO authenticated;
