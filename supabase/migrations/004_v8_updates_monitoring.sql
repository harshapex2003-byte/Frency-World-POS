-- =============================================================================
-- Frency World Smart POS & ERP Pro V8.0 — Remote Software Update Monitoring
-- =============================================================================

ALTER TABLE public.shop_devices ADD COLUMN IF NOT EXISTS latest_version TEXT;
ALTER TABLE public.shop_devices ADD COLUMN IF NOT EXISTS update_available BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.shop_devices ADD COLUMN IF NOT EXISTS download_status TEXT NOT NULL DEFAULT 'IDLE';
ALTER TABLE public.shop_devices ADD COLUMN IF NOT EXISTS install_status TEXT NOT NULL DEFAULT 'UP_TO_DATE';
ALTER TABLE public.shop_devices ADD COLUMN IF NOT EXISTS last_update_at TIMESTAMPTZ;
ALTER TABLE public.shop_devices ADD COLUMN IF NOT EXISTS update_error TEXT;
