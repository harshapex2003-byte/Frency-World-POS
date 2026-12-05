import crypto from 'node:crypto';
import type { BusinessSettings, Customer, Supplier, UserSummary } from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

export class OperationsService {
  constructor(private readonly db: LocalDatabase) {}

  getSettings(): BusinessSettings {
    const r = this.db.prepare("SELECT * FROM business_settings WHERE id = 'default'").get();
    if (!r) throw new Error('Settings not initialized.');
    return {
      id: String(r.id),
      businessName: String(r.business_name),
      businessCategory: String(r.business_category),
      address: String(r.address || ''),
      phone: String(r.phone),
      whatsapp: String(r.whatsapp || ''),
      logoDataUrl: r.logo_data_url ? String(r.logo_data_url) : null,
      currency: 'LKR',
      timezone: 'Asia/Colombo',
      defaultLanguage: (String(r.default_language) === 'si' ? 'si' : 'en'),
      taxEnabled: Number(r.tax_enabled) === 1,
      taxLabel: String(r.tax_label || 'VAT'),
      taxRatePercent: Number(r.tax_rate_percent || 0),
      taxRegNumber: String(r.tax_reg_number || ''),
      invoicePrefix: String(r.invoice_prefix || 'INV'),
      receiptPrefix: String(r.receipt_prefix || 'FW'),
      nextInvoiceNumber: Number(r.next_invoice_number || 1),
      nextReceiptNumber: Number(r.next_receipt_number || 1),
      receiptFooterMessage: String(r.receipt_footer_message || ''),
      returnPolicyText: String(r.return_policy_text || ''),
      invoiceTermsText: String(r.invoice_terms_text || ''),
      cashierMaxDiscountPercent: Number(r.cashier_max_discount_percent || 5),
      enableCreditSales: Number(r.enable_credit_sales) === 1,
      enableSplitPayments: Number(r.enable_split_payments) === 1,
      autoPrintReceipt: Number(r.auto_print_receipt) === 1,
      defaultPaperSize: String(r.default_paper_size) === '58mm' ? '58mm' : '80mm',
      receiptCopies: Number(r.receipt_copies || 1),
      defaultReceiptPrinter: String(r.default_receipt_printer || ''),
      defaultA4Printer: String(r.default_a4_printer || ''),
      defaultLabelPrinter: String(r.default_label_printer || ''),
      labelWidthMm: Number(r.label_width_mm || 50),
      labelHeightMm: Number(r.label_height_mm || 25),
      openCashDrawerOnCash: Number(r.open_cash_drawer_on_cash) === 1,
      autoCutReceipt: Number(r.auto_cut_receipt) === 1,
      backupFolderPath: String(r.backup_folder_path || ''),
      backupRetentionDays: Number(r.backup_retention_days || 30),
      autoBackupEnabled: Number(r.auto_backup_enabled) === 1,
      backupTime: String(r.backup_time || '21:30'),
      usbBackupPath: String(r.usb_backup_path || ''),
      syncEnabled: Number(r.sync_enabled) === 1,
      supabaseUrl: String(r.supabase_url || ''),
      supabaseAnonKey: String(r.supabase_anon_key || ''),
      counterNumber: String(r.counter_number || 'Counter 1'),
      deviceId: String(r.device_id || 'local'),
      updatedAt: String(r.updated_at),
    };
  }

  updateSettings(actor: UserSummary, patch: Partial<BusinessSettings>): BusinessSettings {
    const cur = this.getSettings();
    const next: BusinessSettings = { ...cur, ...patch, updatedAt: new Date().toISOString() };

    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE business_settings SET
            business_name = ?, business_category = ?, address = ?, phone = ?, whatsapp = ?, logo_data_url = ?,
            default_language = ?, tax_enabled = ?, tax_label = ?, tax_rate_percent = ?, tax_reg_number = ?,
            invoice_prefix = ?, receipt_prefix = ?, receipt_footer_message = ?, return_policy_text = ?,
            invoice_terms_text = ?, cashier_max_discount_percent = ?, enable_credit_sales = ?,
            enable_split_payments = ?, auto_print_receipt = ?, default_paper_size = ?, receipt_copies = ?,
            default_receipt_printer = ?, default_a4_printer = ?, default_label_printer = ?,
            label_width_mm = ?, label_height_mm = ?, open_cash_drawer_on_cash = ?, auto_cut_receipt = ?,
            backup_folder_path = ?, backup_retention_days = ?, auto_backup_enabled = ?, backup_time = ?,
            usb_backup_path = ?, sync_enabled = ?, supabase_url = ?, supabase_anon_key = ?,
            counter_number = ?, updated_at = ?
           WHERE id = 'default'`
        )
        .run(
          next.businessName,
          next.businessCategory,
          next.address,
          next.phone,
          next.whatsapp,
          next.logoDataUrl,
          next.defaultLanguage,
          next.taxEnabled ? 1 : 0,
          next.taxLabel,
          next.taxRatePercent,
          next.taxRegNumber,
          next.invoicePrefix,
          next.receiptPrefix,
          next.receiptFooterMessage,
          next.returnPolicyText,
          next.invoiceTermsText,
          next.cashierMaxDiscountPercent,
          next.enableCreditSales ? 1 : 0,
          next.enableSplitPayments ? 1 : 0,
          next.autoPrintReceipt ? 1 : 0,
          next.defaultPaperSize,
          next.receiptCopies,
          next.defaultReceiptPrinter,
          next.defaultA4Printer,
          next.defaultLabelPrinter,
          next.labelWidthMm,
          next.labelHeightMm,
          next.openCashDrawerOnCash ? 1 : 0,
          next.autoCutReceipt ? 1 : 0,
          next.backupFolderPath,
          next.backupRetentionDays,
          next.autoBackupEnabled ? 1 : 0,
          next.backupTime,
          next.usbBackupPath,
          next.syncEnabled ? 1 : 0,
          next.supabaseUrl,
          next.supabaseAnonKey,
          next.counterNumber,
          next.updatedAt
        );

      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'SETTINGS', 'default', 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          JSON.stringify({
            id: 'default',
            business_name: next.businessName,
            business_category: next.businessCategory,
            address: next.address,
            phone: next.phone,
            whatsapp: next.whatsapp,
            cashier_max_discount_percent: next.cashierMaxDiscountPercent,
            enable_credit_sales: next.enableCreditSales,
            enable_split_payments: next.enableSplitPayments,
            updated_at: next.updatedAt,
          }),
          next.updatedAt
        );

      this.db
        .prepare(
          `INSERT INTO audit_logs (id, user_id, user_name, device_id, action, entity_type, entity_id, created_at)
           VALUES (?, ?, ?, ?, 'UPDATE_SETTINGS', 'SETTINGS', 'default', ?)`
        )
        .run(crypto.randomUUID(), actor.id, actor.fullName, cur.deviceId, next.updatedAt);
    });

    return this.getSettings();
  }

  // Customers & Suppliers
  listCustomers(search = ''): Customer[] {
    const rows = search
      ? this.db
          .prepare('SELECT * FROM customers WHERE is_active = 1 AND (name LIKE ? OR phone LIKE ?) ORDER BY name ASC')
          .all(`%${search}%`, `%${search}%`)
      : this.db.prepare('SELECT * FROM customers WHERE is_active = 1 ORDER BY name ASC').all();
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      phone: String(r.phone || ''),
      address: String(r.address || ''),
      email: String(r.email || ''),
      creditLimitCents: Number(r.credit_limit_cents || 0),
      outstandingBalanceCents: Number(r.outstanding_balance_cents || 0),
      notes: String(r.notes || ''),
      isActive: Number(r.is_active) === 1,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  upsertCustomer(input: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Customer {
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const existing = this.db.prepare('SELECT id FROM customers WHERE id = ?').get(id);
    if (existing) {
      this.db
        .prepare(
          'UPDATE customers SET name = ?, phone = ?, address = ?, email = ?, credit_limit_cents = ?, notes = ?, is_active = ?, updated_at = ? WHERE id = ?'
        )
        .run(input.name, input.phone, input.address, input.email, input.creditLimitCents, input.notes, input.isActive ? 1 : 0, now, id);
    } else {
      this.db
        .prepare(
          'INSERT INTO customers (id, name, phone, address, email, credit_limit_cents, outstanding_balance_cents, notes, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, input.name, input.phone, input.address, input.email, input.creditLimitCents, input.outstandingBalanceCents ?? 0, input.notes, input.isActive ? 1 : 0, now, now);
    }
    return this.listCustomers().find((c) => c.id === id)!;
  }

  recordCustomerPayment(actor: UserSummary, customerId: string, amountCents: number, method: string, reference: string): void {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      const cust = this.db.prepare('SELECT outstanding_balance_cents FROM customers WHERE id = ?').get(customerId);
      if (!cust) throw new Error('Customer not found.');
      const next = Math.max(0, Number(cust.outstanding_balance_cents) - amountCents);
      this.db.prepare('UPDATE customers SET outstanding_balance_cents = ?, updated_at = ? WHERE id = ?').run(next, now, customerId);
      this.db
        .prepare(
          `INSERT INTO audit_logs (id, user_id, user_name, device_id, action, entity_type, entity_id, details_json, created_at)
           VALUES (?, ?, ?, 'local', 'CUSTOMER_PAYMENT', 'CUSTOMER', ?, ?, ?)`
        )
        .run(crypto.randomUUID(), actor.id, actor.fullName, customerId, JSON.stringify({ amountCents, method, reference }), now);
    });
  }

  listSuppliers(): Supplier[] {
    return this.db
      .prepare('SELECT * FROM suppliers WHERE is_active = 1 ORDER BY name ASC')
      .all()
      .map((r) => ({
        id: String(r.id),
        name: String(r.name),
        phone: String(r.phone || ''),
        address: String(r.address || ''),
        email: String(r.email || ''),
        outstandingBalanceCents: Number(r.outstanding_balance_cents || 0),
        notes: String(r.notes || ''),
        isActive: Number(r.is_active) === 1,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
  }

  upsertSupplier(input: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Supplier {
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const existing = this.db.prepare('SELECT id FROM suppliers WHERE id = ?').get(id);
    if (existing) {
      this.db
        .prepare('UPDATE suppliers SET name = ?, phone = ?, address = ?, email = ?, notes = ?, is_active = ?, updated_at = ? WHERE id = ?')
        .run(input.name, input.phone, input.address, input.email, input.notes, input.isActive ? 1 : 0, now, id);
    } else {
      this.db
        .prepare(
          'INSERT INTO suppliers (id, name, phone, address, email, outstanding_balance_cents, notes, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, input.name, input.phone, input.address, input.email, input.outstandingBalanceCents ?? 0, input.notes, input.isActive ? 1 : 0, now, now);
    }
    return this.listSuppliers().find((s) => s.id === id)!;
  }

  // Shifts, Cash Movements & Expenses
  getActiveShift(userId?: string): Record<string, unknown> | null {
    const row = userId
      ? this.db.prepare("SELECT * FROM cashier_shifts WHERE status = 'OPEN' AND user_id = ? ORDER BY opened_at DESC LIMIT 1").get(userId)
      : this.db.prepare("SELECT * FROM cashier_shifts WHERE status = 'OPEN' ORDER BY opened_at DESC LIMIT 1").get();
    return row ?? null;
  }

  openShift(actor: UserSummary, counterNumber: string, openingCashCents: number): Record<string, unknown> {
    const existing = this.getActiveShift(actor.id);
    if (existing) return existing;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO cashier_shifts (id, user_id, user_name, counter_number, status, opening_cash_cents, expected_cash_cents, opened_at)
         VALUES (?, ?, ?, ?, 'OPEN', ?, ?, ?)`
      )
      .run(id, actor.id, actor.fullName, counterNumber, openingCashCents, openingCashCents, now);
    return this.db.prepare('SELECT * FROM cashier_shifts WHERE id = ?').get(id)!;
  }

  addCashMovement(actor: UserSummary, shiftId: string, type: 'CASH_IN' | 'CASH_OUT', amountCents: number, reason: string): void {
    this.db
      .prepare(
        'INSERT INTO cash_movements (id, shift_id, type, amount_cents, reason, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(crypto.randomUUID(), shiftId, type, amountCents, reason, actor.fullName, new Date().toISOString());
  }

  closeShift(actor: UserSummary, shiftId: string, actualCashCents: number, notes: string): Record<string, unknown> {
    const shift = this.db.prepare('SELECT * FROM cashier_shifts WHERE id = ?').get(shiftId);
    if (!shift) throw new Error('Shift not found.');
    const cashSalesRow = this.db
      .prepare("SELECT COALESCE(SUM(p.amount_cents), 0) as total FROM payments p JOIN sales s ON s.id = p.sale_id WHERE s.shift_id = ? AND p.method = 'CASH'")
      .get(shiftId);
    const cashInRow = this.db
      .prepare("SELECT COALESCE(SUM(amount_cents), 0) as total FROM cash_movements WHERE shift_id = ? AND type = 'CASH_IN'")
      .get(shiftId);
    const cashOutRow = this.db
      .prepare("SELECT COALESCE(SUM(amount_cents), 0) as total FROM cash_movements WHERE shift_id = ? AND type = 'CASH_OUT'")
      .get(shiftId);
    const expRow = this.db
      .prepare("SELECT COALESCE(SUM(amount_cents), 0) as total FROM expenses WHERE shift_id = ? AND payment_method = 'CASH'")
      .get(shiftId);

    const expected =
      Number(shift.opening_cash_cents) +
      Number(cashSalesRow?.total ?? 0) +
      Number(cashInRow?.total ?? 0) -
      Number(cashOutRow?.total ?? 0) -
      Number(expRow?.total ?? 0);
    const variance = actualCashCents - expected;
    const now = new Date().toISOString();

    this.db
      .prepare(
        "UPDATE cashier_shifts SET status = 'CLOSED', expected_cash_cents = ?, actual_cash_cents = ?, variance_cents = ?, notes = ?, closed_at = ? WHERE id = ?"
      )
      .run(expected, actualCashCents, variance, notes, now, shiftId);

    return this.db.prepare('SELECT * FROM cashier_shifts WHERE id = ?').get(shiftId)!;
  }

  listShifts(limit = 50): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM cashier_shifts ORDER BY opened_at DESC LIMIT ?').all(limit);
  }

  addExpense(
    actor: UserSummary,
    input: { shiftId: string | null; category: string; description: string; amountCents: number; paymentMethod: string; expenseDate: string }
  ): void {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db
        .prepare(
          'INSERT INTO expenses (id, shift_id, category, description, amount_cents, payment_method, recorded_by, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, input.shiftId, input.category, input.description, input.amountCents, input.paymentMethod, actor.fullName, input.expenseDate, now);
      this.db
        .prepare(
          "INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at) VALUES (?, 'EXPENSE', ?, 'UPSERT', 1, ?, 'PENDING', ?)"
        )
        .run(
          crypto.randomUUID(),
          id,
          JSON.stringify({
            id,
            category: input.category,
            description: input.description,
            amount_cents: input.amountCents,
            payment_method: input.paymentMethod,
            recorded_by: actor.fullName,
            expense_date: input.expenseDate,
            created_at: now,
          }),
          now
        );
    });
  }

  listExpenses(limit = 100): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC, created_at DESC LIMIT ?').all(limit);
  }

  getDashboardMetrics(): Record<string, unknown> {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const startOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString();
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).toISOString();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    const sumRange = (fromIso: string, toIso?: string) => {
      const q = toIso
        ? this.db
            .prepare(
              `SELECT COALESCE(SUM(grand_total_cents),0) as sales, COALESCE(SUM(gross_profit_cents),0) as profit,
               COALESCE(SUM(total_cost_cents),0) as cogs, COALESCE(SUM(total_discount_cents),0) as discounts, COUNT(*) as txCount
               FROM sales WHERE status != 'VOIDED' AND created_at >= ? AND created_at < ?`
            )
            .get(fromIso, toIso)
        : this.db
            .prepare(
              `SELECT COALESCE(SUM(grand_total_cents),0) as sales, COALESCE(SUM(gross_profit_cents),0) as profit,
               COALESCE(SUM(total_cost_cents),0) as cogs, COALESCE(SUM(total_discount_cents),0) as discounts, COUNT(*) as txCount
               FROM sales WHERE status != 'VOIDED' AND created_at >= ?`
            )
            .get(fromIso);
      return {
        salesCents: Number(q?.sales ?? 0),
        profitCents: Number(q?.profit ?? 0),
        cogsCents: Number(q?.cogs ?? 0),
        discountsCents: Number(q?.discounts ?? 0),
        txCount: Number(q?.txCount ?? 0),
      };
    };

    const today = sumRange(startOfToday);
    const yesterday = sumRange(startOfYesterday, startOfToday);
    const week = sumRange(startOfWeek);
    const month = sumRange(startOfMonth);

    const expensesMonth = Number(
      this.db.prepare('SELECT COALESCE(SUM(amount_cents), 0) as t FROM expenses WHERE created_at >= ?').get(startOfMonth)?.t ?? 0
    );
    const paymentsToday = this.db
      .prepare(
        `SELECT p.method, COALESCE(SUM(p.amount_cents),0) as total
         FROM payments p JOIN sales s ON s.id = p.sale_id
         WHERE s.created_at >= ? GROUP BY p.method`
      )
      .all(startOfToday);

    const invStats = this.db
      .prepare(
        `SELECT COUNT(*) as totalProducts,
         COALESCE(SUM(stock_qty * purchase_price_cents), 0) as stockCostValueCents,
         COALESCE(SUM(stock_qty * retail_price_cents), 0) as stockRetailValueCents,
         SUM(CASE WHEN stock_qty <= min_stock_level AND stock_qty > 0 THEN 1 ELSE 0 END) as lowStockCount,
         SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END) as outOfStockCount
         FROM products WHERE is_active = 1`
      )
      .get();

    const custCredit = Number(
      this.db.prepare('SELECT COALESCE(SUM(outstanding_balance_cents),0) as t FROM customers').get()?.t ?? 0
    );
    const supBal = Number(
      this.db.prepare('SELECT COALESCE(SUM(outstanding_balance_cents),0) as t FROM suppliers').get()?.t ?? 0
    );

    const bestProducts = this.db
      .prepare(
        `SELECT name, SUM(qty) as qtySold, SUM(final_amount_cents) as revenueCents
         FROM sale_items WHERE item_type = 'PRODUCT' GROUP BY name ORDER BY revenueCents DESC LIMIT 8`
      )
      .all();

    const serviceVsStationery = this.db
      .prepare(
        `SELECT item_type, COALESCE(SUM(final_amount_cents),0) as revenueCents
         FROM sale_items GROUP BY item_type`
      )
      .all();

    const cashierPerf = this.db
      .prepare(
        `SELECT cashier_name, COUNT(*) as txCount, COALESCE(SUM(grand_total_cents),0) as salesCents, COALESCE(SUM(total_discount_cents),0) as discountsCents
         FROM sales WHERE created_at >= ? GROUP BY cashier_name ORDER BY salesCents DESC`
      )
      .all(startOfMonth);

    const pendingCounts = this.db
      .prepare("SELECT COUNT(*) as cnt FROM stock_count_sessions WHERE status = 'PENDING_APPROVAL'")
      .get();

    const pendingSync = this.db.prepare("SELECT COUNT(*) as cnt FROM sync_outbox WHERE status IN ('PENDING','FAILED')").get();
    const lastBackup = this.db.prepare("SELECT created_at, status FROM backup_records ORDER BY created_at DESC LIMIT 1").get();
    const lastSync = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'last_sync_at'").get();
    const recentSales = this.db.prepare('SELECT id, bill_number, invoice_number, cashier_name, grand_total_cents, payment_method, created_at FROM sales ORDER BY created_at DESC LIMIT 10').all();
    const recentAudits = this.db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 15').all();

    return {
      today,
      yesterday,
      week,
      month,
      netProfitMonthCents: month.profitCents - expensesMonth,
      expensesMonthCents: expensesMonth,
      paymentsToday,
      inventory: {
        totalProducts: Number(invStats?.totalProducts ?? 0),
        stockCostValueCents: Number(invStats?.stockCostValueCents ?? 0),
        stockRetailValueCents: Number(invStats?.stockRetailValueCents ?? 0),
        lowStockCount: Number(invStats?.lowStockCount ?? 0),
        outOfStockCount: Number(invStats?.outOfStockCount ?? 0),
      },
      customerOutstandingCents: custCredit,
      supplierOutstandingCents: supBal,
      bestProducts,
      serviceVsStationery,
      cashierPerf,
      pendingApprovalsCount: Number(pendingCounts?.cnt ?? 0),
      pendingSyncCount: Number(pendingSync?.cnt ?? 0),
      lastBackup: lastBackup ?? null,
      lastSyncAt: lastSync ? String(lastSync.value) : null,
      recentSales,
      recentAudits,
    };
  }

  runReport(reportType: string, fromIso: string, toIso: string): Record<string, unknown>[] {
    switch (reportType) {
      case 'SALES_SUMMARY':
        return this.db
          .prepare(
            `SELECT bill_number, invoice_number, cashier_name, customer_name, payment_method, payment_status,
             subtotal_cents, total_discount_cents, grand_total_cents, paid_amount_cents, outstanding_cents, gross_profit_cents, created_at
             FROM sales WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC`
          )
          .all(fromIso, toIso);
      case 'PRODUCT_SALES':
        return this.db
          .prepare(
            `SELECT si.name, si.sku, SUM(si.qty) as qty_sold, SUM(si.discount_cents) as total_discount_cents,
             SUM(si.final_amount_cents) as revenue_cents, SUM(si.final_amount_cents - (si.qty * si.cost_price_cents)) as profit_cents
             FROM sale_items si JOIN sales s ON s.id = si.sale_id
             WHERE si.item_type = 'PRODUCT' AND s.created_at >= ? AND s.created_at <= ?
             GROUP BY si.name, si.sku ORDER BY revenue_cents DESC`
          )
          .all(fromIso, toIso);
      case 'SERVICE_SALES':
        return this.db
          .prepare(
            `SELECT si.name, si.sku, SUM(si.qty) as qty_sold, SUM(si.final_amount_cents) as revenue_cents
             FROM sale_items si JOIN sales s ON s.id = si.sale_id
             WHERE si.item_type = 'SERVICE' AND s.created_at >= ? AND s.created_at <= ?
             GROUP BY si.name, si.sku ORDER BY revenue_cents DESC`
          )
          .all(fromIso, toIso);
      case 'CATEGORY_SALES':
        return this.db
          .prepare(
            `SELECT COALESCE(c.name, 'Services / Uncategorized') as category_name, SUM(si.qty) as qty_sold, SUM(si.final_amount_cents) as revenue_cents
             FROM sale_items si
             JOIN sales s ON s.id = si.sale_id
             LEFT JOIN products p ON p.id = si.product_id
             LEFT JOIN categories c ON c.id = p.category_id
             WHERE s.created_at >= ? AND s.created_at <= ?
             GROUP BY category_name ORDER BY revenue_cents DESC`
          )
          .all(fromIso, toIso);
      case 'STAFF_SALES':
        return this.db
          .prepare(
            `SELECT cashier_name, COUNT(*) as bills, SUM(grand_total_cents) as revenue_cents, SUM(total_discount_cents) as discounts_cents, SUM(gross_profit_cents) as profit_cents
             FROM sales WHERE created_at >= ? AND created_at <= ? GROUP BY cashier_name ORDER BY revenue_cents DESC`
          )
          .all(fromIso, toIso);
      case 'DISCOUNTS':
        return this.db
          .prepare(
            `SELECT d.*, s.bill_number, u.full_name as cashier_name
             FROM discounts d JOIN sales s ON s.id = d.sale_id LEFT JOIN users u ON u.id = d.cashier_id
             WHERE d.created_at >= ? AND d.created_at <= ? ORDER BY d.created_at DESC`
          )
          .all(fromIso, toIso);
      case 'EXPENSES':
        return this.db
          .prepare('SELECT * FROM expenses WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC')
          .all(fromIso, toIso);
      case 'RETURNS':
        return this.db
          .prepare(
            'SELECT r.*, s.bill_number FROM returns r JOIN sales s ON s.id = r.sale_id WHERE r.created_at >= ? AND r.created_at <= ? ORDER BY r.created_at DESC'
          )
          .all(fromIso, toIso);
      case 'CREDIT_CUSTOMERS':
        return this.db
          .prepare('SELECT name, phone, address, credit_limit_cents, outstanding_balance_cents FROM customers WHERE outstanding_balance_cents > 0 ORDER BY outstanding_balance_cents DESC')
          .all();
      case 'STOCK_VALUATION':
        return this.db
          .prepare(
            `SELECT name, sku, barcode, stock_qty, purchase_price_cents, retail_price_cents,
             (stock_qty * purchase_price_cents) as cost_value_cents, (stock_qty * retail_price_cents) as retail_value_cents
             FROM products WHERE is_active = 1 ORDER BY cost_value_cents DESC`
          )
          .all();
      case 'STOCK_MOVEMENTS':
        return this.db
          .prepare(
            `SELECT sm.*, p.name as product_name, p.sku FROM stock_movements sm JOIN products p ON p.id = sm.product_id
             WHERE sm.created_at >= ? AND sm.created_at <= ? ORDER BY sm.created_at DESC`
          )
          .all(fromIso, toIso);
      case 'SHIFTS':
        return this.db
          .prepare('SELECT * FROM cashier_shifts WHERE opened_at >= ? AND opened_at <= ? ORDER BY opened_at DESC')
          .all(fromIso, toIso);
      default:
        return [];
    }
  }

  listAuditLogs(limit = 200): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?').all(limit);
  }
}
