# AGENTS.md — Frency World Smart POS & ERP Pro

## Project Identity
- **System Name**: Frency World Smart POS & ERP Pro
- **Business**: Frency World (Printing, Graphic Designing, Stationery and School Supplies)
- **Contact**: 076 289 2757 | WhatsApp: +94762892757
- **Developer**: Harsh Apex Digital Solutions (`https://harshapex.com.lk`)
- **Currency & Timezone**: `LKR`, `Asia/Colombo`
- **Languages**: English (`en`) and Sinhala (`si`)

## Architecture & Tech Rules
1. **Offline-First Desktop Primary**: The Windows Electron application (`apps/desktop`) with local SQLite (`userData/frency-world.db`, WAL mode, foreign keys ON) is the primary operational source of truth. Never require internet to complete a sale, print a receipt, or generate an invoice.
2. **Shared Business Logic**: All financial arithmetic (integer minor-unit LKR cents, never floating-point), permission checks, validation schemas, i18n strings, and canonical 58mm/80mm/A4 document builders live in `packages/shared`.
3. **Canonical Sale Integrity**: One sale record drives both thermal receipts and A4 invoices. Reprinting or generating an invoice never modifies stock or creates a duplicate transaction. Completed financial records cannot be deleted by cashiers; corrections use authorized return/reversal records.
4. **Security**:
   - Enforce `contextIsolation: true`, `nodeIntegration: false`, and strict Zod validation on all IPC handlers.
   - Enforce role-based permissions (`SUPER_ADMIN`, `SUPERVISOR`, `CASHIER`) in the Electron backend/IPC and Supabase RLS, never only in React UI.
   - Never hardcode public default admin passwords or commit `.env` secrets or Supabase `service_role` keys.
   - First-run setup wizard creates the initial `SUPER_ADMIN` account securely.
5. **No Cloudflare / No Firebase / No Paid AI APIs**: Cloud stack is Supabase (PostgreSQL, Auth, Realtime, optional Storage) + Next.js (`apps/web-admin`) deployable to Vercel.
6. **UI/UX**: Follow UI UX Pro Max methodology with Frency World palette (`#172554` Navy, `#DB2777` Magenta, `#F8FAFC` Light, `#16A34A` Success, `#D97706` Warning, `#DC2626` Error) and `Inter` + `Noto Sans Sinhala`. Keep POS screens clean, high-contrast, touchscreen-friendly, and free of distracting animations.
7. **Persistent Context**: Update `PROGRESS.md` after every major milestone.
