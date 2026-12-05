# PROJECT_SPEC.md — Frency World Smart POS & ERP Pro (V5.0)

## 1. Business Profile
- **Business Name**: Frency World
- **Category**: Printing, Graphic Designing, Stationery and School Supplies
- **Phone / WhatsApp**: `076 289 2757` / `+94762892757`
- **Maps Reference**: `https://maps.app.goo.gl/SfWdmMGc1phStFBX7?g_st=ic`
- **Developer**: Harsh Apex Digital Solutions (`https://harshapex.com.lk`)
- **Currency**: LKR (stored as integer cents/minor units)
- **Timezone**: `Asia/Colombo`
- **Languages**: English & Sinhala (`en`, `si`)
- **Address Policy**: Configurable in Admin Settings; never invented if unavailable.

## 2. Core Functional Requirements
1. **Windows Desktop POS (`apps/desktop`)**: Windows 10/11 x64 NSIS EXE installer, custom icon, Desktop & Start Menu shortcuts, persistent `app.getPath('userData')` database preserving data across upgrades/uninstalls, first-run Setup Wizard.
2. **Authentication & RBAC**:
   - `SUPER_ADMIN` (full access, dashboard, reports, products, team/permissions, backup/restore, settings, security).
   - `SUPERVISOR` (daily operations dashboard, cashier review, stock management, discount/stock-adjustment/return approvals, daily closing, Admin-controlled permissions).
   - `CASHIER` (direct to POS billing after login, barcode/search, qty, authorized discounts, payments, receipt printing, authorized invoices, permitted sales history).
   - Secure scrypt password & PIN hashing, login history, account disable, session lock/logout, remote permission sync.
3. **Cashier POS**:
   - Top bar (logo, cashier, counter, live clock, online/offline, sync status, language toggle, lock, logout).
   - Auto-focused HID barcode scanner capture (EAN-13, EAN-8, UPC, Code 128, internal) + product search + categories + frequently sold + services (printing/laminating/mug/design/etc.).
   - Bill lines with qty +/-, remove, clear, hold/resume bills, draft autosave & power-failure recovery, walk-in or selected customer.
   - Item-level & bill-level discounts (% or fixed LKR) with cashier limits and Supervisor/Admin PIN approval override.
   - Payments: Cash (with change), Card, Bank Transfer, Credit (when enabled), Split Payment.
   - Keyboard shortcuts (`F2`-`F10`, `ESC`) with visible buttons and scanner-safe input handling.
4. **Thermal Printing (58mm & 80mm) & A4 PDF Invoices**:
   - Dedicated 58mm and 80mm templates (no A4 scaling), logo, address, items, item/bill discounts, total savings, payment breakdown, return policy, receipt barcode, copy watermark on reprints, Sinhala + English support.
   - Windows driver printing + ESC/POS support + cash drawer kick + print preview + failure recovery (sale commits before print).
   - Offline A4 PDF Invoice generator: multi-page with repeated headers, PAID/PARTIALLY PAID/UNPAID status from real payments, PDF preview/download/print/OS share.
5. **Inventory, Barcode Labels & Physical Stock Counting**:
   - Full product CRUD (EN/SI names, SKU, barcode, variants, size, colour, UOM, purchase/retail/wholesale prices, stock, min stock, image, status).
   - Internal barcode generator, duplicate prevention, single & batch barcode label PDF/thermal printing.
   - CSV/Excel import/export, stock receiving, adjustments, damaged/missing stock, customer & supplier returns, price history, movement audit trail.
   - Physical stock count sessions (all/by category, scan-to-count, draft/resume, variance report, Supervisor/Admin approval before stock adjustment).
6. **Cash Register, Expenses, Customers & Suppliers**:
   - Cashier shift open/close, cash in/out, expenses with categories, expected vs actual cash variance, daily reconciliation.
   - Lightweight customer credit & supplier purchase/balance tracking.
7. **Dashboards & Reports**:
   - Admin Main Dashboard (real SQLite data: today/yesterday/weekly/monthly sales, gross/net profit, COGS, discounts, expenses, balances, stock valuation, low/out-of-stock, category/product/service revenue, staff performance, backup & sync status).
   - Supervisor Dashboard (today sales, cashier activity, approvals queue, low stock, shift closing).
   - 18 Reports with filters, search, sort, pagination, CSV/Excel/PDF/A4 print.
8. **Backup, Power-Failure Recovery & Cloud Sync**:
   - SQLite WAL + atomic sale transactions + startup `PRAGMA integrity_check` + autosaved draft recovery.
   - Online `.backup()` daily scheduler (7-day / 30-day retention), missed-backup catchup, external USB/secondary path copy, optional encrypted backup, integrity verification, Admin-only restore with pre-restore safety backup.
   - Persistent `sync_outbox` with batched idempotent upserts to Supabase PostgreSQL, exponential backoff, conflict detection, manual sync, remote Admin permission/settings pull.
9. **Remote Online Admin Dashboard (`apps/web-admin`)**:
   - Responsive mobile-first Next.js app backed by Supabase Auth (with 2FA MFA enrollment/verification), Supabase PostgreSQL RLS, and Supabase Realtime.
   - Displays live status when shop PC is online, or last synced snapshot with clear offline indicator & timestamp when shop PC is off.

## 10. Master Updates V6.0–V10.0 Summary Extensions
- **V6.0–V8.0**: Direct silent 58mm/80mm thermal & ESC/POS hardware printing without dialog friction, dynamic hierarchical categories/subcategories, Cash+Credit mixed billing & repayment receipts, 3-month sales history & financial reports, `electron-updater` auto-updates with active billing lock & pre-update WAL backup, GitHub Actions CI/release workflows.
- **V9.0**: Full Web Admin ERP parity (`apps/web-admin` at `https://fancyworldpos.vercel.app`), `/pos` split Cash+Credit Web POS, true bidirectional incremental sync with delta stock reconciliation (`apply_desktop_stock_movement`), conflict resolution (`sync_conflicts`), remote print queue (`remote_print_jobs`), and strict RLS/atomic RPCs.
- **V10.0**: Local SQLite primary storage preserved outside app install dir, compressed `.db.gz`/`.db.gz.enc` backups with SHA-256 checksums, GFS retention (7 daily / 4 weekly / 3 monthly), automatic `VACUUM INTO` pre-migration snapshots, external/USB drive warnings, WebP image thumbnail optimization (`product-thumbs` SHA-256 deduplication; high-res local only), live local & Supabase Storage Monitoring (`get_supabase_storage_stats()`), and Authorized Safe Cleanup preserving all financial ledgers.
