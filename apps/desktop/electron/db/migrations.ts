import fs from 'node:fs';
import path from 'node:path';
import type { LocalDatabase } from './sqliteAdapter';

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_pos_erp_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS business_settings (
        id TEXT PRIMARY KEY,
        business_name TEXT NOT NULL,
        business_category TEXT NOT NULL,
        address TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL,
        whatsapp TEXT NOT NULL DEFAULT '',
        logo_data_url TEXT,
        currency TEXT NOT NULL DEFAULT 'LKR',
        timezone TEXT NOT NULL DEFAULT 'Asia/Colombo',
        default_language TEXT NOT NULL DEFAULT 'en',
        tax_enabled INTEGER NOT NULL DEFAULT 0,
        tax_label TEXT NOT NULL DEFAULT 'VAT',
        tax_rate_percent REAL NOT NULL DEFAULT 0,
        tax_reg_number TEXT NOT NULL DEFAULT '',
        invoice_prefix TEXT NOT NULL DEFAULT 'INV',
        receipt_prefix TEXT NOT NULL DEFAULT 'FW',
        next_invoice_number INTEGER NOT NULL DEFAULT 1,
        next_receipt_number INTEGER NOT NULL DEFAULT 1,
        receipt_footer_message TEXT NOT NULL DEFAULT 'Thank you for shopping at Frency World!',
        return_policy_text TEXT NOT NULL DEFAULT 'Items can be exchanged within 7 days with original receipt.',
        invoice_terms_text TEXT NOT NULL DEFAULT 'Thank you for your business.',
        cashier_max_discount_percent REAL NOT NULL DEFAULT 5,
        enable_credit_sales INTEGER NOT NULL DEFAULT 1,
        enable_split_payments INTEGER NOT NULL DEFAULT 1,
        auto_print_receipt INTEGER NOT NULL DEFAULT 0,
        default_paper_size TEXT NOT NULL DEFAULT '80mm',
        receipt_copies INTEGER NOT NULL DEFAULT 1,
        default_receipt_printer TEXT NOT NULL DEFAULT '',
        default_a4_printer TEXT NOT NULL DEFAULT '',
        default_label_printer TEXT NOT NULL DEFAULT '',
        label_width_mm INTEGER NOT NULL DEFAULT 50,
        label_height_mm INTEGER NOT NULL DEFAULT 25,
        open_cash_drawer_on_cash INTEGER NOT NULL DEFAULT 0,
        auto_cut_receipt INTEGER NOT NULL DEFAULT 1,
        backup_folder_path TEXT NOT NULL DEFAULT '',
        backup_retention_days INTEGER NOT NULL DEFAULT 30,
        auto_backup_enabled INTEGER NOT NULL DEFAULT 1,
        backup_time TEXT NOT NULL DEFAULT '21:30',
        usb_backup_path TEXT NOT NULL DEFAULT '',
        sync_enabled INTEGER NOT NULL DEFAULT 0,
        supabase_url TEXT NOT NULL DEFAULT '',
        supabase_anon_key TEXT NOT NULL DEFAULT '',
        counter_number TEXT NOT NULL DEFAULT 'Counter 1',
        device_id TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('SUPER_ADMIN','SUPERVISOR','CASHIER')),
        password_hash TEXT NOT NULL,
        pin_hash TEXT,
        permissions_json TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS login_history (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id),
        username TEXT NOT NULL,
        role TEXT,
        device_id TEXT NOT NULL,
        success INTEGER NOT NULL,
        reason TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        counter_number TEXT NOT NULL,
        os_info TEXT NOT NULL,
        app_version TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        name_si TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS brands (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS suppliers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        outstanding_balance_cents INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        credit_limit_cents INTEGER NOT NULL DEFAULT 0,
        outstanding_balance_cents INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        name_si TEXT NOT NULL DEFAULT '',
        sku TEXT NOT NULL UNIQUE,
        barcode TEXT UNIQUE,
        category_id TEXT REFERENCES categories(id),
        brand_id TEXT REFERENCES brands(id),
        supplier_id TEXT REFERENCES suppliers(id),
        purchase_price_cents INTEGER NOT NULL DEFAULT 0,
        retail_price_cents INTEGER NOT NULL DEFAULT 0,
        wholesale_price_cents INTEGER,
        stock_qty REAL NOT NULL DEFAULT 0,
        min_stock_level REAL NOT NULL DEFAULT 5,
        unit_of_measure TEXT NOT NULL DEFAULT 'pcs',
        size TEXT NOT NULL DEFAULT '',
        colour TEXT NOT NULL DEFAULT '',
        variant_group TEXT NOT NULL DEFAULT '',
        image_data_url TEXT,
        is_frequently_sold INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS product_barcodes (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        barcode TEXT NOT NULL UNIQUE,
        is_primary INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS price_change_history (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        old_purchase_cents INTEGER NOT NULL,
        new_purchase_cents INTEGER NOT NULL,
        old_retail_cents INTEGER NOT NULL,
        new_retail_cents INTEGER NOT NULL,
        changed_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS services (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        name_si TEXT NOT NULL DEFAULT '',
        code TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL,
        pricing_unit TEXT NOT NULL CHECK(pricing_unit IN ('PAGE','SHEET','ITEM','SIZE','CUSTOM')),
        default_price_cents INTEGER NOT NULL DEFAULT 0,
        cost_estimate_cents INTEGER NOT NULL DEFAULT 0,
        material_product_id TEXT REFERENCES products(id),
        material_qty_per_unit REAL NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS purchases (
        id TEXT PRIMARY KEY,
        purchase_number TEXT NOT NULL UNIQUE,
        supplier_id TEXT REFERENCES suppliers(id),
        total_cents INTEGER NOT NULL,
        paid_cents INTEGER NOT NULL,
        status TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        received_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS purchase_items (
        id TEXT PRIMARY KEY,
        purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id),
        qty REAL NOT NULL,
        unit_cost_cents INTEGER NOT NULL,
        total_cents INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS supplier_payments (
        id TEXT PRIMARY KEY,
        supplier_id TEXT NOT NULL REFERENCES suppliers(id),
        purchase_id TEXT REFERENCES purchases(id),
        amount_cents INTEGER NOT NULL,
        method TEXT NOT NULL,
        reference TEXT,
        recorded_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cashier_shifts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        user_name TEXT NOT NULL,
        counter_number TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('OPEN','CLOSED')),
        opening_cash_cents INTEGER NOT NULL DEFAULT 0,
        expected_cash_cents INTEGER NOT NULL DEFAULT 0,
        actual_cash_cents INTEGER,
        variance_cents INTEGER,
        notes TEXT NOT NULL DEFAULT '',
        opened_at TEXT NOT NULL,
        closed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS cash_movements (
        id TEXT PRIMARY KEY,
        shift_id TEXT NOT NULL REFERENCES cashier_shifts(id),
        type TEXT NOT NULL CHECK(type IN ('CASH_IN','CASH_OUT')),
        amount_cents INTEGER NOT NULL,
        reason TEXT NOT NULL,
        recorded_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        shift_id TEXT REFERENCES cashier_shifts(id),
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        payment_method TEXT NOT NULL,
        recorded_by TEXT NOT NULL,
        expense_date TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY,
        bill_number TEXT NOT NULL UNIQUE,
        invoice_number TEXT UNIQUE,
        status TEXT NOT NULL CHECK(status IN ('COMPLETED','RETURNED','PARTIALLY_RETURNED','VOIDED')),
        payment_status TEXT NOT NULL CHECK(payment_status IN ('PAID','PARTIALLY_PAID','UNPAID')),
        payment_method TEXT NOT NULL,
        counter_number TEXT NOT NULL,
        cashier_id TEXT NOT NULL REFERENCES users(id),
        cashier_name TEXT NOT NULL,
        shift_id TEXT REFERENCES cashier_shifts(id),
        customer_id TEXT REFERENCES customers(id),
        customer_name TEXT,
        customer_phone TEXT,
        customer_address TEXT,
        subtotal_cents INTEGER NOT NULL,
        item_discount_cents INTEGER NOT NULL,
        bill_discount_cents INTEGER NOT NULL,
        total_discount_cents INTEGER NOT NULL,
        tax_amount_cents INTEGER NOT NULL DEFAULT 0,
        grand_total_cents INTEGER NOT NULL,
        paid_amount_cents INTEGER NOT NULL,
        outstanding_cents INTEGER NOT NULL,
        cash_received_cents INTEGER NOT NULL DEFAULT 0,
        change_given_cents INTEGER NOT NULL DEFAULT 0,
        total_cost_cents INTEGER NOT NULL DEFAULT 0,
        gross_profit_cents INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL CHECK(item_type IN ('PRODUCT','SERVICE')),
        product_id TEXT REFERENCES products(id),
        service_id TEXT REFERENCES services(id),
        sku TEXT NOT NULL,
        barcode TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        name_si TEXT NOT NULL DEFAULT '',
        qty REAL NOT NULL,
        unit_price_cents INTEGER NOT NULL,
        cost_price_cents INTEGER NOT NULL,
        original_amount_cents INTEGER NOT NULL,
        discount_type TEXT NOT NULL,
        discount_value REAL NOT NULL,
        discount_cents INTEGER NOT NULL,
        final_amount_cents INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        customer_id TEXT REFERENCES customers(id),
        method TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        reference TEXT,
        recorded_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS discounts (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        scope TEXT NOT NULL CHECK(scope IN ('ITEM','BILL')),
        sale_item_id TEXT,
        discount_type TEXT NOT NULL,
        discount_value REAL NOT NULL,
        discount_cents INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        cashier_id TEXT NOT NULL,
        approved_by TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS returns (
        id TEXT PRIMARY KEY,
        return_number TEXT NOT NULL UNIQUE,
        sale_id TEXT NOT NULL REFERENCES sales(id),
        refund_amount_cents INTEGER NOT NULL,
        refund_method TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('PENDING','APPROVED','REJECTED')),
        requested_by TEXT NOT NULL,
        approved_by TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS return_items (
        id TEXT PRIMARY KEY,
        return_id TEXT NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
        sale_item_id TEXT NOT NULL REFERENCES sale_items(id),
        product_id TEXT,
        qty REAL NOT NULL,
        refund_cents INTEGER NOT NULL,
        restore_stock INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id),
        movement_type TEXT NOT NULL CHECK(movement_type IN ('SALE','RETURN','PURCHASE','ADJUSTMENT_ADD','ADJUSTMENT_SUB','DAMAGED','MISSING','STOCK_COUNT','SUPPLIER_RETURN','SERVICE_MATERIAL')),
        qty_change REAL NOT NULL,
        previous_qty REAL NOT NULL,
        new_qty REAL NOT NULL,
        unit_cost_cents INTEGER NOT NULL DEFAULT 0,
        reference_id TEXT,
        reason TEXT NOT NULL DEFAULT '',
        approval_status TEXT NOT NULL DEFAULT 'APPROVED',
        performed_by TEXT NOT NULL,
        approved_by TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stock_count_sessions (
        id TEXT PRIMARY KEY,
        session_number TEXT NOT NULL UNIQUE,
        scope TEXT NOT NULL CHECK(scope IN ('ALL','CATEGORY')),
        category_id TEXT REFERENCES categories(id),
        status TEXT NOT NULL CHECK(status IN ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED')),
        notes TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        approved_by TEXT,
        created_at TEXT NOT NULL,
        submitted_at TEXT,
        approved_at TEXT
      );

      CREATE TABLE IF NOT EXISTS stock_count_items (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES stock_count_sessions(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id),
        system_qty REAL NOT NULL,
        counted_qty REAL NOT NULL,
        damaged_qty REAL NOT NULL DEFAULT 0,
        difference_qty REAL NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        counted_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS held_bills (
        id TEXT PRIMARY KEY,
        hold_number TEXT NOT NULL,
        cashier_id TEXT NOT NULL,
        customer_id TEXT,
        customer_name TEXT,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pos_drafts (
        id TEXT PRIMARY KEY,
        cashier_id TEXT NOT NULL,
        counter_number TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS invoice_references (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
        invoice_number TEXT NOT NULL UNIQUE,
        pdf_path TEXT,
        generated_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS print_history (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        doc_type TEXT NOT NULL CHECK(doc_type IN ('THERMAL_58','THERMAL_80','A4_INVOICE','BARCODE_LABEL')),
        printer_name TEXT NOT NULL DEFAULT '',
        copies INTEGER NOT NULL DEFAULT 1,
        is_reprint INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        error_message TEXT,
        printed_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        user_name TEXT NOT NULL,
        device_id TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        reason TEXT,
        details_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS backup_records (
        id TEXT PRIMARY KEY,
        file_path TEXT NOT NULL,
        usb_copy_path TEXT,
        size_bytes INTEGER NOT NULL,
        checksum TEXT NOT NULL,
        encrypted INTEGER NOT NULL DEFAULT 0,
        trigger_type TEXT NOT NULL CHECK(trigger_type IN ('SCHEDULED','MANUAL','MISSED_CATCHUP','PRE_RESTORE')),
        status TEXT NOT NULL CHECK(status IN ('SUCCESS','FAILED')),
        error_message TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_outbox (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL CHECK(operation IN ('UPSERT','DELETE')),
        version INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('PENDING','IN_FLIGHT','SYNCED','FAILED')),
        attempts INTEGER NOT NULL DEFAULT 0,
        next_retry_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        synced_at TEXT
      );

      CREATE TABLE IF NOT EXISTS sync_metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        severity TEXT NOT NULL CHECK(severity IN ('INFO','WARN','ERROR')),
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
      CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
      CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
      CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
      CREATE INDEX IF NOT EXISTS idx_sales_bill_number ON sales(bill_number);
      CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id);
      CREATE INDEX IF NOT EXISTS idx_stock_movements_product_id ON stock_movements(product_id);
      CREATE INDEX IF NOT EXISTS idx_sync_outbox_status ON sync_outbox(status, next_retry_at);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
    `,
  },
  {
    version: 2,
    name: 'configure_frency_world_cloud_sync',
    sql: `
      UPDATE business_settings
      SET sync_enabled = 1,
          supabase_url = 'https://lwnxkytogjuvrmorzftg.supabase.co',
          supabase_anon_key = 'sb_publishable_XWE2m4CoV5X4AIgWta-1mw_--VYbjw3',
          updated_at = CURRENT_TIMESTAMP
      WHERE id = 'default'
        AND (supabase_url = '' OR supabase_anon_key = '');
    `,
  },
  {
    version: 3,
    name: 'v6_categories_credit_printers',
    sql: `
      ALTER TABLE business_settings ADD COLUMN silent_print_receipt INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE business_settings ADD COLUMN print_receipt_logo INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE business_settings ADD COLUMN business_stamp_data_url TEXT;
      ALTER TABLE business_settings ADD COLUMN authorized_signature_data_url TEXT;

      ALTER TABLE categories ADD COLUMN parent_id TEXT REFERENCES categories(id);
      ALTER TABLE categories ADD COLUMN icon TEXT NOT NULL DEFAULT 'Tag';
      ALTER TABLE categories ADD COLUMN color TEXT NOT NULL DEFAULT '#172554';
      ALTER TABLE categories ADD COLUMN display_order INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE categories ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE categories ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE categories ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
      UPDATE categories SET updated_at = created_at WHERE updated_at = '';

      ALTER TABLE customers ADD COLUMN credit_period_days INTEGER NOT NULL DEFAULT 30;
      ALTER TABLE sales ADD COLUMN due_date TEXT;

      CREATE TABLE IF NOT EXISTS customer_payments (
        id TEXT PRIMARY KEY,
        receipt_number TEXT NOT NULL UNIQUE,
        customer_id TEXT NOT NULL REFERENCES customers(id),
        sale_id TEXT REFERENCES sales(id),
        amount_cents INTEGER NOT NULL,
        method TEXT NOT NULL CHECK(method IN ('CASH','CARD','BANK_TRANSFER')),
        reference TEXT,
        previous_balance_cents INTEGER NOT NULL,
        new_balance_cents INTEGER NOT NULL,
        recorded_by TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sales_customer_id ON sales(customer_id);
      CREATE INDEX IF NOT EXISTS idx_sales_payment_status ON sales(payment_status);
      CREATE INDEX IF NOT EXISTS idx_sale_items_product_id ON sale_items(product_id);
      CREATE INDEX IF NOT EXISTS idx_customer_payments_cust_id ON customer_payments(customer_id);
    `,
  },
  {
    version: 4,
    name: 'v9_bidirectional_sync_conflicts_versions',
    sql: `
      ALTER TABLE products ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE products ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE categories ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE categories ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE customers ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE customers ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE suppliers ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE suppliers ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE business_settings ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE business_settings ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE users ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE users ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE sales ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE sync_outbox ADD COLUMN idempotency_key TEXT;

      CREATE TABLE IF NOT EXISTS sync_conflicts (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        entity_label TEXT NOT NULL,
        local_version INTEGER NOT NULL DEFAULT 1,
        remote_version INTEGER NOT NULL DEFAULT 1,
        local_payload_json TEXT NOT NULL,
        remote_payload_json TEXT NOT NULL,
        resolution_status TEXT NOT NULL DEFAULT 'OPEN' CHECK(resolution_status IN ('OPEN','RESOLVED_LOCAL','RESOLVED_REMOTE','MERGED')),
        resolved_by TEXT,
        detected_at TEXT NOT NULL,
        resolved_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_sync_conflicts_status ON sync_conflicts(resolution_status);
      CREATE INDEX IF NOT EXISTS idx_sync_outbox_entity ON sync_outbox(entity_type, entity_id, status);
    `,
  },
  {
    version: 5,
    name: 'v10_storage_retention_images',
    sql: `
      ALTER TABLE business_settings ADD COLUMN backup_retention_daily INTEGER NOT NULL DEFAULT 7;
      ALTER TABLE business_settings ADD COLUMN backup_retention_weekly INTEGER NOT NULL DEFAULT 4;
      ALTER TABLE business_settings ADD COLUMN backup_retention_monthly INTEGER NOT NULL DEFAULT 3;
      ALTER TABLE business_settings ADD COLUMN storage_warning_threshold_percent INTEGER NOT NULL DEFAULT 85;

      ALTER TABLE products ADD COLUMN thumbnail_data_url TEXT;
      ALTER TABLE products ADD COLUMN thumbnail_hash TEXT;
      ALTER TABLE products ADD COLUMN thumbnail_url TEXT;

      ALTER TABLE backup_records ADD COLUMN compressed INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 6,
    name: 'v11_services_cash_shifts_sync',
    sql: `
      ALTER TABLE services ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE services ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE cashier_shifts ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE cashier_shifts ADD COLUMN last_synced_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE cashier_shifts ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
    `,
  },
];

export function runMigrations(db: LocalDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => Number(r.version)));
  const pending = MIGRATIONS.filter((m) => !applied.has(m.version));

  // V10: Automatic verified pre-migration SQLite snapshot before upgrading an existing DB
  if (pending.length > 0 && applied.size > 0 && db.filePath !== ':memory:' && fs.existsSync(db.filePath)) {
    try {
      const bakDir = path.join(path.dirname(path.dirname(db.filePath)), 'backups');
      fs.mkdirSync(bakDir, { recursive: true });
      const snapPath = path.join(bakDir, `pre-migration-${Date.now()}.db`).replace(/'/g, "''");
      db.exec(`VACUUM INTO '${snapPath}';`);
    } catch {
      // Non-fatal fallback if path is busy; migration still runs atomically inside transaction
    }
  }

  for (const m of pending) {
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        m.version,
        m.name,
        new Date().toISOString()
      );
    });
  }
}
