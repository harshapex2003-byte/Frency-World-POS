# DEPLOYMENT GUIDE — Frency World Smart POS & ERP Pro

**Developed by Harsh Apex Digital Solutions** (`https://harshapex.com.lk`)  
**Business**: Frency World — Printing, Graphic Designing, Stationery and School Supplies  
**Contact / WhatsApp**: `076 289 2757` / `+94762892757`

---

## 1. Repository, Cloud & Release Coordinates

| Component | Identifier / Location | Notes |
|---|---|---|
| **GitHub Source Repository** | `https://github.com/harshapex2003-byte/Frency-World-POS.git` | Production branch: `main` |
| **GitHub Release Target** | `https://github.com/harshapex2003-byte/frency-world-pos-releases` | Configured in [`apps/desktop/electron-builder.yml`](apps/desktop/electron-builder.yml) |
| **Supabase Project Reference** | `lwnxkytogjuvrmorzftg` | Singapore region (`https://lwnxkytogjuvrmorzftg.supabase.co`) |
| **Web Admin Dashboard (Vercel)** | `https://fancyworldpos.vercel.app` (`apps/web-admin`) | Deploy via Vercel Git integration (CLI currently logged out locally; set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_URL=https://fancyworldpos.vercel.app`) |
| **Windows Installer Location** | `apps/desktop/release/Frency-World-Smart-POS-Setup-1.0.0-x64.exe` | Alongside `latest.yml` and `.blockmap` |
| **Current Software Version** | `1.0.0` | Defined in [`apps/desktop/package.json`](apps/desktop/package.json) |

---

## 2. Database Migrations (Supabase PostgreSQL)

Execute the SQL files in `supabase/migrations/` in exact numeric order via the Supabase SQL Editor for project `lwnxkytogjuvrmorzftg`:
1. `001_initial_schema.sql` — Core tables, owner allowlist trigger, RLS, Realtime
2. `002_web_pos_checkout.sql` — Base `complete_web_pos_sale` RPC
3. `003_v6_categories_credit.sql` — Categories, Customers, Customer Payments, RLS, Realtime
4. `004_v8_updates_monitoring.sql` — Device update status telemetry columns on `shop_devices`
5. `005_v9_full_erp_bidirectional.sql` — Bidirectional tables (`suppliers_sync`, `stock_movements_sync`, `stock_counts_sync`, `returns_sync`, `remote_print_jobs`, `sync_conflicts_sync`), granular permission RLS, and idempotent V9 atomic RPCs (`apply_desktop_stock_movement`, `complete_web_sale_v9`, `record_web_customer_payment_v9`, `adjust_web_stock_v9`, `process_web_return_v9`, `claim_remote_print_job`)
6. `006_v10_storage_optimization.sql` — Compressed WebP `thumbnail_hash` & `thumbnail_url` columns on `products_sync`, `product-thumbs` Storage bucket (256 KB max WebP/JPEG/PNG + RLS), and live `get_supabase_storage_stats()` RPC
7. `007_v11_unified_erp_sync.sql` — Additive `services_sync`, `cash_shifts_sync`, `cash_movements_sync`, extended printer/retention settings columns on `business_settings_sync`, and tightened server-side `private.has_frency_permission(...)` RLS policies

> Never store `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `VERCEL_TOKEN`, `RELEASE_PUBLISH_TOKEN`, or Windows signing passwords (`CSC_LINK`, `CSC_KEY_PASSWORD`) in repository files or frontend code.

---

## 3. Windows Desktop Installation & Auto-Update Configuration

1. Run `Frency-World-Smart-POS-Setup-1.0.0-x64.exe` on the Windows 10/11 shop PC.
2. Complete the **First-Run Setup Wizard** to create the local `SUPER_ADMIN` user and approval PIN.
3. Open **Business & Sync Settings** and authenticate once with the cloud Owner account (`Admin` or owner email + password) to start continuous bidirectional sync (`15s` checkpoint loop + Supabase Realtime WebSocket wakeup).
4. **Automatic Updates (`electron-updater`)**:
   - Configured in [`apps/desktop/electron-builder.yml`](apps/desktop/electron-builder.yml) pointing to `harshapex2003-byte/frency-world-pos-releases`.
   - Controlled in `.github/workflows/release.yml`: pushing a matching tag (e.g., `git tag v1.0.1 && git push origin v1.0.1`) validates tests, builds `Frency-World-Smart-POS-Setup-<version>-x64.exe`, `latest.yml`, `.blockmap`, and `SHA256SUMS.txt`.
   - Desktop blocks restarts during active billing carts and always takes a WAL-safe SQLite backup before invoking `quitAndInstall()`.

---

## 4. Hardware Setup (Printers, Scanners & Cash Drawer)

* **Thermal Receipt Printers (58mm / 80mm USB or Bluetooth)**: Install the printer's Windows driver, then open **Hardware & Printers**, click refresh printers, choose **Default Thermal Receipt Printer**, and select paper width (`58mm` or `80mm`). Test using **Print Test Thermal Receipt**.
* **Network ESC/POS Printers & Cash Drawer**: Enter `tcp://<PRINTER_IP>:9100` for raw ESC/POS printing and automatic RJ11 cash drawer kick on Cash sales.
* **A4 Invoice Printer**: Select separately under **Default A4 Invoice Printer**. Never falls back silently to an unrelated printer if the configured thermal printer is offline.
* **Barcode Scanners (USB HID / Wireless)**: Pair/connect in HID keyboard wedge mode with `Enter` (`CR/LF`) suffix enabled and verify in **Hardware & Printers → Barcode Scanner Test**.

---

## 5. Backup, Storage Optimization & Recovery Procedures

* **Automatic Compressed Backups (GFS Retention)**: Scheduled daily via `BackupService` (`node:sqlite` WAL-safe online `backupTo()` + `zlib.gzipSync`), retaining **7 daily / 4 weekly / 3 monthly** snapshots by default (configurable in **Backups & Recovery**), with automatic missed-backup catchup on startup and secondary USB/external drive copy.
* **Pre-Migration Snapshots (`VACUUM INTO`)**: Before applying pending SQLite schema migrations to an existing database, `runMigrations()` automatically writes a point-in-time `pre-migration-<timestamp>.db` snapshot into `userData/backups`.
* **Encryption & Integrity**: SHA-256 checksum recorded for every backup; optional AES-256-GCM encryption (`.db.gz.enc`) supported with passphrase or `FRENCY_BACKUP_KEY`.
* **Authorized Safe Cleanup**: Prunes only expired backups beyond GFS retention, temporary/7d+ cached generated PDFs, and `SYNCED` outbox rows older than 7 days. Completed sales, credit balances, payments, stock movements, and audit logs are never deleted.
* **Restoration**: From **Backups & Recovery**, Super Admin can select any verified `.db`, `.db.gz`, or `.db.gz.enc` snapshot. The system verifies checksums/headers, decrypts/decompresses if needed, takes a protected **Pre-Restore Safety Backup** (`skipPrune: true`), replaces the active DB cleanly, and reloads backend services.
