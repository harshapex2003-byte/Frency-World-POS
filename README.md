# Frency World Smart POS & ERP Pro

**Developed by Harsh Apex Digital Solutions** (`https://harshapex.com.lk`)  
**Business**: Frency World — Printing, Graphic Designing, Stationery and School Supplies  
**Location**: Galle - Udugama Rd, Walahanduwa | **Phone / WhatsApp**: `076 289 2757` / `+94762892757`

## Architecture Overview
- `packages/shared`: Canonical deterministic LKR minor-unit billing, discounts, RBAC permissions, bilingual (`en` / `si`) dictionary, 58mm/80mm thermal receipt & A4 invoice HTML/ESC-POS generators, barcode label PDF layout, and Zod schemas.
- `apps/desktop`: Offline-first Windows 10/11 Electron + React + TypeScript + SQLite (WAL mode, `node:sqlite`) POS & ERP application packaged as an x64 NSIS `.exe` installer.
- `apps/web-admin`: Mobile-first Next.js 15 Remote Online Admin Dashboard with Supabase Auth, 2FA (TOTP MFA), and Supabase Realtime.
- `supabase/migrations/001_initial_schema.sql`: PostgreSQL tables, indexes, Row Level Security (RLS), and Realtime publication.

## 1. Windows Desktop Installation & First-Run Setup
1. Run `Frency-World-Smart-POS-Setup-1.0.0-x64.exe` (located in `apps/desktop/release/`).
2. On first launch, complete the **First-Run Setup Wizard** to configure shop details and create the **Super Admin** account & approval PIN.
3. Database & backups are stored safely in `%APPDATA%\frency-world-smart-pos\` (preserved across software updates and uninstalls).
4. **Power Protection**: SQLite runs in WAL mode with atomic transactions and draft autosave recovery. Connect the shop PC and printer to a UPS for physical hardware protection.

## 2. Hardware Setup (Thermal Printers, Scanners, Cash Drawers)
- **58mm / 80mm Thermal Printers (USB / Bluetooth / Network)**:
  - For USB & Bluetooth thermal printers: Install the printer's Windows driver, then select it under **Hardware & Printers → Default Thermal Receipt Printer** and pick `58mm` or `80mm`.
  - For Ethernet/LAN ESC/POS thermal printers: Enter `tcp://<PRINTER_IP>:9100`.
- **Barcode Scanners (USB HID / Wireless / Bluetooth HID)**:
  - Pair/plug in the scanner in HID keyboard mode with Enter (`CR/LF`) suffix enabled. Test directly in **Hardware & Printers → Barcode Scanner Test**.
- **Cash Drawers**: Connect RJ11 to the thermal printer or configure ESC/POS TCP kick in Hardware Settings.

## 3. Cloud Sync & Remote Online Admin Dashboard Deployment
1. Create a Supabase project and execute the SQL migrations in `supabase/migrations/` (`001_initial_schema.sql`, `002_web_pos_checkout.sql`, `003_v6_categories_credit.sql`, `004_v8_updates_monitoring.sql`, `005_v9_full_erp_bidirectional.sql`, `006_v10_storage_optimization.sql`, `007_v11_unified_erp_sync.sql`) in the SQL Editor.
2. Add your owner email to `private.owner_allowlist` and create your Owner user in Supabase Auth.
3. In the Desktop app (**Business & Sync Settings**), enter your Supabase URL, Publishable/Anon Key, enable Cloud Sync, and authenticate with `Admin` (or owner email) + password.
4. Deploy `apps/web-admin` to Vercel (target URL: `https://fancyworldpos.vercel.app`, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), then enroll 2FA under the **SECURITY** tab.

## 4. Local-First Storage, Compressed Backups & Supabase Optimization (V10.0)
- **Local Primary Database**: Complete SQLite DB (`userData/data/frency-world.db`, WAL mode) and high-resolution product images stay strictly local outside the app install directory, preserved across Windows updates.
- **Compressed GFS Backups**: Lossless gzip `.db.gz` (and `.db.gz.enc`) snapshots with SHA-256 verification, GFS retention (7 daily / 4 weekly / 3 monthly), automatic `VACUUM INTO` pre-migration snapshots, and external drive copies.
- **Minimal Cloud Storage**: PostgreSQL stores structured sync rows only; compressed WebP thumbnails (30–95 KB) are deduplicated via SHA-256 into the `product-thumbs` Storage bucket (`006_v10_storage_optimization.sql`). Generated PDFs/receipts stay on-demand locally without cloud bloat.

## 4. Automatic Windows Updates & GitHub Releases
- Push commits to `main` to run `.github/workflows/ci.yml` (typecheck, tests, web & desktop builds).
- Push a semantic version tag (e.g. `git tag v1.0.1 && git push origin v1.0.1`) matching `apps/desktop/package.json` to run `.github/workflows/release.yml`, generating `Frency-World-Smart-POS-Setup-<version>-x64.exe`, `latest.yml`, `.blockmap`, and `SHA256SUMS.txt`.

## 4. Development Commands
```bash
npm install
npm run build:shared
npm test
npm run typecheck
npm run build:desktop
npm run build:web
npm run package:win
```
