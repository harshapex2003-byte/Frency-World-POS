# ARCHITECTURE.md — Frency World Smart POS & ERP Pro

## Monorepo Layout (npm workspaces)
- `packages/shared`: Pure TypeScript domain types, minor-unit LKR currency utilities, canonical billing & discount engine, RBAC permissions matrix, Zod validators, EN/SI i18n dictionary, 58mm/80mm thermal receipt & A4 invoice HTML/ESC-POS builders.
- `apps/desktop`: Electron + Vite + React + Tailwind CSS + Lucide Icons + Recharts + SQLite (`better-sqlite3` / SQLite WAL) + `electron-builder` NSIS x64 `.exe`.
- `apps/web-admin`: Next.js App Router + Tailwind CSS + Lucide + Recharts + Supabase SSR/Auth (MFA) + Supabase Realtime.
- `supabase/migrations`: Complete PostgreSQL schema, indexes, RLS policies, and realtime publication setup.

## Database Architecture
- **Local Primary**: SQLite in `app.getPath('userData')/data/frency-world.db` with `PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;`.
- **Integer Money**: All monetary values stored as `INTEGER` LKR cents (`100` = `LKR 1.00`) to eliminate floating-point drift.
- **Canonical Sale Commit**: Every sale commits atomically inside `db.transaction()`:
  1. Validate shift, permissions, stock, and totals via `@frency/shared`.
  2. Insert `sales` header + `sale_items` (preserving historical `product_name`, `unit_price_cents`, `cost_price_cents`, `discount_cents`).
  3. Insert `payments` & `discounts` log.
  4. Deduct `products.stock_qty` (for physical items) or `service_materials` and append `stock_movements`.
  5. Insert `invoice_references` (if invoice generated) + `audit_logs` + `sync_outbox` entries.
  6. Clear active POS draft for the terminal/cashier.
- **Synchronization**: Outbox rows carry UUIDs, `entity_type`, `entity_id`, `version`, `payload_json`, `idempotency_key`, `attempts`, `next_retry_at`. Batched HTTP upserts go to Supabase using `ON CONFLICT (id)` / `version` checks. Remote admin permission/settings updates are pulled via `sync_metadata.last_pulled_at`.
- **Security**:
  - Renderer has zero Node access (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
  - Every `ipcMain.handle` validates session token, role/permission, and Zod payload before touching SQLite.
  - Supabase `anon` key only on web-admin client; Desktop uses authenticated device/owner sync session or secure env-configured sync credentials stored via Electron `safeStorage`.
