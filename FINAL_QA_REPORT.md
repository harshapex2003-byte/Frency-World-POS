# FINAL QA REPORT — Frency World Smart POS & ERP Pro (V10.0)

**Developer**: Harsh Apex Digital Solutions (`https://harshapex.com.lk`)  
**Business**: Frency World — Printing, Graphic Designing, Stationery and School Supplies  
**Audit Date**: 2026-12-06 (`Asia/Colombo`)  
**Audited Software Version**: `v1.0.0` (Branch `main`, inclusive of V5.0, V6.0, V7.0, V8.0, V9.0, and V10.0)

---

## 1. Automated Verification Summary

| Check | Scope | Result | Notes |
|---|---|---|---|
| TypeScript (`npm run typecheck`) | `@frency/shared`, `@frency/desktop` (renderer + main), `@frency/web-admin` | **PASS** | 0 errors across all 3 workspaces |
| Shared Core Unit Tests (`npm test --workspace=@frency/shared`) | LKR minor-unit math, billing, payment settlement, 58mm/80mm/A4 rendering, RBAC | **PASS** | 5 / 5 tests passed |
| Desktop Integration Tests (`npm test --workspace=@frency/desktop`) | Isolated temp SQLite V6.0 + V9.0 + V10.0 workflows, bidirectional sync reconciliation, delta stock math, conflict resolution, lossless `.db.gz`/`.db.gz.enc` backup/restore, `VACUUM INTO` pre-migration snapshot, Storage stats, Safe Cleanup & RBAC | **PASS** | 3 / 3 test suites passed (`rawBackup = 483,328 B` -> `.db.gz = 18,454 B`, `.db.gz.enc = 18,946 B`) |
| Web Admin Production Build (`npm run build:web`) | Next.js `15.5.29` routes `/`, `/login`, `/pos`, `/_not-found` | **PASS** | Compiled and prerendered cleanly (`6/6` static pages) |
| Desktop Production Build (`npm run build:desktop`) | Vite 7.3.8 renderer + `tsc -p tsconfig.node.json` | **PASS** | Built cleanly |
| Windows x64 Installer Build (`npm run package:win`) | NSIS `.exe`, `latest.yml`, `.blockmap` (`electron@45.6.1`) | **PASS** | Rebuilt on V10.0 final tree |
| Client/Backend Secret Scan | `apps/desktop`, `apps/web-admin`, `packages/shared` `.ts`/`.tsx` files | **PASS** | Zero `service_role`, `VERCEL_TOKEN`, `SUPABASE_ACCESS_TOKEN`, `RELEASE_PUBLISH_TOKEN`, or signing secrets found |
| Dependency Vulnerability Audit (`npm audit --omit=dev`) | Production dependency graph | **WARN (4 advisories: 1 moderate, 3 high, 0 critical)** | Tracked upstream advisories (`postcss`, `xlsx`, `zod`) |

---

## 2. Cross-Platform & Functional Test Matrix (Tests A–O)

| ID | Tested Feature | Test Procedure | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| **Test A** | Web → Windows Sync | Simulated Web category & product creation + online price/name/category edit reconciled via `SyncService.reconcileRemoteCategory` / `reconcileRemoteProduct` | Product and edits appear in local SQLite without overwriting stock | Confirmed in `services.test.ts`; price updated (`220000 -> 245000`), `stock_qty` preserved (`20`) | **PASS (Automated SQLite/Sync)** |
| **Test B** | Windows → Web Sync Outbox | Created category & product in Desktop `InventoryService` | Queued to `sync_outbox` with version & metadata; live push when authenticated | Verified local outbox emission + Realtime pull trigger; live remote delivery not executed (needs Shop PC Owner login + migration `005` applied) | **PASS (Local Outbox) / NOT TESTED (Live Cloud E2E)** |
| **Test C** | Cash Sale & Inventory Deduction | Completed cash sale on offline Desktop & audited `complete_web_sale_v9` RPC | Inventory decremented once cleanly; `STOCK_MOVEMENT` delta queued cleanly | Confirmed `stock_qty` decremented deterministically (`50 -> 40`, `20 -> 17`) with idempotent `STOCK_MOVEMENT` rows | **PASS (Desktop SQLite)** |
| **Test D** | Mixed Cash + Credit & Online Repayment | Completed split sale (`3,000` Cash + `1,500` Credit), applied online repayment `500` + local `1,000` | Credit balance drops accurately; repayment never double-counted as sales revenue; stock unchanged | Verified `totalSalesCents === 450000`, `creditCollectedCents === 150000`, `outstanding === 0`, duplicate replay rejected | **PASS (Automated SQLite/Sync)** |
| **Test E** | Offline POS & Restart Durability | Committed offline sale, closed SQLite DB, reopened fresh `LocalDatabase`, ran duplicate inbound check | Transaction & `PENDING` outbox persist across restarts; no duplicates on reconnect | Verified outbox items survived close/reopen; duplicate `reconcileRemoteSale` & `reconcileRemoteStockMovement` returned `false` | **PASS (Automated SQLite/Sync)** |
| **Test F** | Remote Offline Management | Applied remote Web `+10` stock movement + edits after Desktop offline sale | Remote edits/movements merge via incremental delta (`20 - 3 + 10 = 27`) | Confirmed exact `stock_qty === 27` after restart reconciliation | **PASS (Automated SQLite/Sync)** |
| **Test G** | Concurrent Edit Conflict & Stock Delta | Edited same product concurrently on Desktop & Web (`version 3`), resolved conflict via `resolveConflict(..., 'RESOLVED_REMOTE')` | Conflict recorded in `sync_conflicts` as `OPEN` without silent loss; explicit resolution applies cleanly | Confirmed conflict detected & resolved (`retailPriceCents -> 260000`, `OPEN -> 0`) | **PASS (Automated SQLite/Sync)** |
| **Test H** | 58mm / 80mm Thermal & A4 Printing | Rendered 58mm, 80mm thermal receipts & A4 invoice with Sinhala text, discounts, cash & credit balance; audited `PrinterService` | Bilingual HTML renders accurately; unavailable configured printer errors without routing to wrong default printer | HTML template rendering verified in unit/integration tests; physical USB/Bluetooth/LAN thermal hardware & cash drawer not attached on build host | **PASS (Templates & Logic) / NOT TESTED (Physical Hardware)** |
| **Test I** | Daily, Monthly & 3-Month Reports | Verified `getRangeFinancialSummary` & RBAC `runReport` + Web Admin report aggregator (CSV / Excel `.xlsx` / A4 PDF) | Reports reconcile sales, discounts, profit, expenses, and separate credit collections | Confirmed exact figures in `services.test.ts` and Web build | **PASS** |
| **Test J** | Backup & Isolated Restore | Executed WAL-safe `BackupService.createBackup`, verified SHA-256 checksum, opened copy in isolated SQLite DB | Backup checksum passes; restored DB preserves all sales, products & balances | Verified SHA-256 check `valid === true` and sale `grandTotalCents === 450000` in restored DB | **PASS** |
| **Test K** | Automatic Windows Software Updates | Audited `UpdateService` (`electron-updater`), active billing lock, pre-update WAL backup & Supabase device telemetry | Update check, billing guard, pre-update backup, installer & `latest.yml` validated | Build & packaging of `1.0.0` installer + `latest.yml` + `.blockmap` **PASS**; live `1.0.0 -> 1.0.1` upgrade over GitHub Releases requires published release tag + signed cert | **PASS (Build/Logic) / NOT TESTED (Live Upgrade)** |
| **Test L** | Security, RBAC & Session Revocation | Verified Cashier IPC denials & remote `is_active = 0` session revocation; audited `005_v9_full_erp_bidirectional.sql` & `006_v10_storage_optimization.sql` RLS | Unauthorized role actions rejected cleanly in backend & Postgres RLS; remote staff disable terminates active session | Confirmed `Forbidden` exceptions and `disabled` session revocation in `services.test.ts`; live Postgres RLS penetration requires applied SQL migrations & active Supabase test user | **PASS (Local Backend & Static RLS Audit)** |
| **Test M** | Responsive Web Admin UI | Audited Tailwind responsive grids, mobile navigation drawer, Web POS cart layout, and Next.js build output | Clean desktop, tablet & mobile layouts without compile/type issues | Next.js production build succeeded across `/`, `/login`, `/pos` (`6/6` static pages); interactive browser click-through against `https://fancyworldpos.vercel.app` awaits Vercel login & deployment | **PASS (Build) / NOT TESTED (Live Vercel Browser E2E)** |
| **Test N** | V10.0 Compressed GFS Backups & Pre-Migration `VACUUM INTO` | Tested `.db.gz` + `.db.gz.enc` backups, SHA-256 verification, USB drive copy, isolated WAL restore & upgrading `v4 -> v5` schema | Compressed snapshot shrinks DB size cleanly, restores sales intact, and `runMigrations()` creates `pre-migration-*.db` snapshot | `rawBackup = 483,328 B` compressed cleanly to `.db.gz = 18,454 B` (`.db.gz.enc = 18,946 B`), USB copy & restored `grandTotalCents === 440000` verified, `pre-migration-*.db` snapshot present | **PASS** |
| **Test O** | V10.0 Storage Monitoring, Safe Cleanup & Local-First Image Isolation | Inspected `sync_outbox` for product upsert with high-res `imageDataUrl`, executed `getStorageStats()` & `runSafeCleanup()` | High-res `imageDataUrl` omitted from cloud outbox; only temp `.tmp` docs & 7d+ `SYNCED` outbox rows deleted; sales preserved | Confirmed `'imageDataUrl' in parsedOutbox === false`, measured `diskFreeGB = 169.49`, removed `.tmp.pdf` & old `SYNCED` outbox rows, sale `grandTotalCents === 440000` untouched | **PASS** |

---

## 3. Defects Found & Fixes Applied During V9.0–V10.0 Audits

1. **Product Metadata Overwriting Stock Balances**: Previously `BillingService.deductProductStock` and `InventoryService.adjustStock` queued full `PRODUCT` payloads, risking last-write-wins overwrites during concurrent offline/online edits. **Fix**: Separated metadata sync (`PATCH products_sync` excluding `stock_qty`) from immutable inventory ledger deltas via `STOCK_MOVEMENT` + atomic Postgres RPC `apply_desktop_stock_movement`.
2. **Missing Outbox Events on Category Archive / Reassign & Supplier Edits**: `archiveCategory`, `reassignCategoryProducts`, and `upsertSupplier` updated SQLite locally without queuing `sync_outbox`. **Fix**: Wrapped all three in transactions emitting `CATEGORY`, `PRODUCT`, and `SUPPLIER` outbox events with bumped `version`.
3. **Missing Outbound Returns & Return Stock Restoration Sync**: `BillingService.processReturn` updated local SQLite without pushing `RETURN`, updated `SALE` status, or stock restoration `STOCK_MOVEMENT`. **Fix**: Added idempotent outbox emissions inside `processReturn`.
4. **Async Shutdown Timer on `SyncService`**: Running `resolveConflict()` scheduled an immediate background sync timer (`100ms`), which triggered `Error: database is not open` if `db.close()` ran right after. **Fix**: Added `stopped` guard in `SyncService.scheduleImmediateSync()` / `stop()` and called `sync.stop()` cleanly in tests & shutdown.
5. **Post-Checkout Modal Persistence on Web POS**: Closing `DocumentModal` in `/pos` previously cleared `completedSale`, hiding the reprint button. **Fix**: Separated `docOpen` state so cashiers can reopen invoices/receipts after closing preview.
6. **GFS Retention Same-Day Pruning & Pre-Restore Protection (`V10.0`)**: Creating multiple backups on the same calendar day previously caused older same-day snapshots to be pruned immediately by distinct-day bucket matching (and risked pruning a restore target during `PRE_RESTORE`). **Fix**: Updated `pruneOldBackupsGfs` to always keep at least `dailyKeep` newest snapshots plus distinct GFS buckets and respect `protectedFile` / `skipPrune` during `restoreFromBackup`, validating/decrypting backup payloads before creating `PRE_RESTORE`.

---

## 4. Remaining Environment Blockers (Non-Code)

1. **Supabase SQL Migrations**: Execute `supabase/migrations/003_v6_categories_credit.sql`, `004_v8_updates_monitoring.sql`, `005_v9_full_erp_bidirectional.sql`, and `006_v10_storage_optimization.sql` in exact order inside the Supabase Dashboard SQL Editor for project `lwnxkytogjuvrmorzftg` (`supabase` CLI and `SUPABASE_ACCESS_TOKEN` are not present on this machine).
2. **Vercel Deployment**: `Vercel CLI 65.8.0` is `Logged out` locally; connect GitHub repo `harshapex2003-byte/Frency-World-POS` (`Root Directory: apps/web-admin`) in Vercel Dashboard (`https://fancyworldpos.vercel.app`) and verify `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_APP_URL`.
3. **GitHub Releases & Windows Code Signing**: `gh` CLI and `CSC_LINK` certificate are not configured locally. Add `RELEASE_PUBLISH_TOKEN`, `CSC_LINK`, and `CSC_KEY_PASSWORD` secrets in GitHub Actions to publish signed `v1.0.x` updates to `harshapex2003-byte/frency-world-pos-releases`.
4. **Physical Hardware & Live Desktop Cloud Sign-in**: Connect 58mm/80mm thermal printer & scanner at the shop PC and complete the one-time Owner sign-in (`Admin`) under **Business & Sync Settings**.
