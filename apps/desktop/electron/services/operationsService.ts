import crypto from 'node:crypto';
import {
  derivePaymentStatus,
  type BusinessSettings,
  type Customer,
  type CustomerPaymentRecord,
  type Supplier,
  type UserSummary,
} from '@frency/shared';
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
      defaultLanguage: String(r.default_language) === 'si' ? 'si' : 'en',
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
      silentPrintReceipt: Number(r.silent_print_receipt ?? 1) === 1,
      printReceiptLogo: Number(r.print_receipt_logo ?? 1) === 1,
      businessStampDataUrl: r.business_stamp_data_url ? String(r.business_stamp_data_url) : null,
      authorizedSignatureDataUrl: r.authorized_signature_data_url ? String(r.authorized_signature_data_url) : null,
      backupFolderPath: String(r.backup_folder_path || ''),
      backupRetentionDays: Number(r.backup_retention_days || 30),
      backupRetentionDaily: Number(r.backup_retention_daily ?? 7),
      backupRetentionWeekly: Number(r.backup_retention_weekly ?? 4),
      backupRetentionMonthly: Number(r.backup_retention_monthly ?? 3),
      storageWarningThresholdPercent: Number(r.storage_warning_threshold_percent ?? 85),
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
            silent_print_receipt = ?, print_receipt_logo = ?, business_stamp_data_url = ?, authorized_signature_data_url = ?,
            backup_folder_path = ?, backup_retention_days = ?, backup_retention_daily = ?, backup_retention_weekly = ?, backup_retention_monthly = ?, storage_warning_threshold_percent = ?, auto_backup_enabled = ?, backup_time = ?,
            usb_backup_path = ?, sync_enabled = ?, supabase_url = ?, supabase_anon_key = ?,
            counter_number = ?, version = COALESCE(version, 1) + 1, updated_at = ?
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
          next.silentPrintReceipt ? 1 : 0,
          next.printReceiptLogo ? 1 : 0,
          next.businessStampDataUrl,
          next.authorizedSignatureDataUrl,
          next.backupFolderPath,
          next.backupRetentionDays,
          next.backupRetentionDaily ?? 7,
          next.backupRetentionWeekly ?? 4,
          next.backupRetentionMonthly ?? 3,
          next.storageWarningThresholdPercent ?? 85,
          next.autoBackupEnabled ? 1 : 0,
          next.backupTime,
          next.usbBackupPath,
          next.syncEnabled ? 1 : 0,
          next.supabaseUrl,
          next.supabaseAnonKey,
          next.counterNumber,
          next.updatedAt
        );

      const savedSet = this.db.prepare("SELECT version FROM business_settings WHERE id = 'default'").get();
      const setVer = Number(savedSet?.version || 1);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'SETTINGS', 'default', 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          setVer,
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
            receipt_footer_message: next.receiptFooterMessage,
            return_policy_text: next.returnPolicyText,
            invoice_terms_text: next.invoiceTermsText,
            default_paper_size: next.defaultPaperSize,
            auto_print_receipt: next.autoPrintReceipt,
            silent_print_receipt: next.silentPrintReceipt,
            print_receipt_logo: next.printReceiptLogo,
            receipt_copies: next.receiptCopies,
            tax_enabled: next.taxEnabled,
            tax_label: next.taxLabel,
            tax_rate_percent: next.taxRatePercent,
            tax_reg_number: next.taxRegNumber,
            invoice_prefix: next.invoicePrefix,
            receipt_prefix: next.receiptPrefix,
            logo_data_url: next.logoDataUrl,
            business_stamp_data_url: next.businessStampDataUrl,
            authorized_signature_data_url: next.authorizedSignatureDataUrl,
            counter_number: next.counterNumber,
            default_receipt_printer: next.defaultReceiptPrinter,
            default_a4_printer: next.defaultA4Printer,
            default_label_printer: next.defaultLabelPrinter,
            open_cash_drawer_on_cash: next.openCashDrawerOnCash,
            auto_cut_receipt: next.autoCutReceipt,
            backup_retention_daily: next.backupRetentionDaily ?? 7,
            backup_retention_weekly: next.backupRetentionWeekly ?? 4,
            backup_retention_monthly: next.backupRetentionMonthly ?? 3,
            storage_warning_threshold_percent: next.storageWarningThresholdPercent ?? 85,
            version: setVer,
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

  // Customers & Credit Ledger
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
      creditPeriodDays: Number(r.credit_period_days || 30),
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
    const period = input.creditPeriodDays ?? 30;
    this.db.transaction(() => {
      if (existing) {
        this.db
          .prepare(
            'UPDATE customers SET name = ?, phone = ?, address = ?, email = ?, credit_limit_cents = ?, credit_period_days = ?, notes = ?, is_active = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?'
          )
          .run(input.name, input.phone, input.address, input.email, input.creditLimitCents, period, input.notes, input.isActive ? 1 : 0, now, id);
      } else {
        this.db
          .prepare(
            'INSERT INTO customers (id, name, phone, address, email, credit_limit_cents, credit_period_days, outstanding_balance_cents, notes, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .run(id, input.name, input.phone, input.address, input.email, input.creditLimitCents, period, input.outstandingBalanceCents ?? 0, input.notes, input.isActive ? 1 : 0, now, now);
      }
      const saved = this.db.prepare('SELECT * FROM customers WHERE id = ?').get(id)!;
      const custVer = Number(saved.version || 1);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'CUSTOMER', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          custVer,
          JSON.stringify({
            id,
            name: saved.name,
            phone: saved.phone,
            address: saved.address,
            email: saved.email || '',
            notes: saved.notes || '',
            credit_limit_cents: Number(saved.credit_limit_cents),
            credit_period_days: Number(saved.credit_period_days || 30),
            outstanding_balance_cents: Number(saved.outstanding_balance_cents),
            is_active: Number(saved.is_active) === 1,
            version: custVer,
            updated_at: now,
          }),
          now
        );
    });
    return this.listCustomers().find((c) => c.id === id)!;
  }

  recordCustomerPayment(
    actor: UserSummary,
    customerId: string,
    amountCents: number,
    method: 'CASH' | 'CARD' | 'BANK_TRANSFER',
    reference: string,
    saleId?: string | null,
    notes?: string
  ): CustomerPaymentRecord {
    if (amountCents <= 0) throw new Error('Repayment amount must be greater than 0.');
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const receiptNumber = `RCP-${Date.now().toString().slice(-8)}`;

    let record!: CustomerPaymentRecord;

    this.db.transaction(() => {
      const cust = this.db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
      if (!cust) throw new Error('Customer not found.');
      const prevBal = Number(cust.outstanding_balance_cents || 0);
      const appliedCents = Math.min(amountCents, prevBal > 0 ? prevBal : amountCents);
      const newBal = Math.max(0, prevBal - appliedCents);

      this.db.prepare('UPDATE customers SET outstanding_balance_cents = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?').run(newBal, now, customerId);

      const touchedSaleIds: string[] = [];
      let billNumber: string | null = null;
      if (saleId) {
        const sale = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
        if (sale) {
          billNumber = String(sale.bill_number);
          const curPaid = Number(sale.paid_amount_cents);
          const grand = Number(sale.grand_total_cents);
          const nextPaid = Math.min(grand, curPaid + appliedCents);
          const nextOutstanding = Math.max(0, grand - nextPaid);
          const nextStatus = derivePaymentStatus(grand, nextPaid);
          this.db
            .prepare('UPDATE sales SET paid_amount_cents = ?, outstanding_cents = ?, payment_status = ?, version = COALESCE(version, 1) + 1 WHERE id = ?')
            .run(nextPaid, nextOutstanding, nextStatus, saleId);
          touchedSaleIds.push(saleId);
        }
      } else {
        // FIFO allocate across oldest unpaid/partially paid sales for this customer
        let remaining = appliedCents;
        const openSales = this.db
          .prepare("SELECT * FROM sales WHERE customer_id = ? AND outstanding_cents > 0 ORDER BY created_at ASC")
          .all(customerId);
        for (const s of openSales) {
          if (remaining <= 0) break;
          const out = Number(s.outstanding_cents);
          const alloc = Math.min(remaining, out);
          const nextPaid = Number(s.paid_amount_cents) + alloc;
          const nextOut = out - alloc;
          const nextSt = derivePaymentStatus(Number(s.grand_total_cents), nextPaid);
          this.db
            .prepare('UPDATE sales SET paid_amount_cents = ?, outstanding_cents = ?, payment_status = ?, version = COALESCE(version, 1) + 1 WHERE id = ?')
            .run(nextPaid, nextOut, nextSt, s.id);
          touchedSaleIds.push(String(s.id));
          remaining -= alloc;
        }
      }

      this.db
        .prepare(
          `INSERT INTO customer_payments (
            id, receipt_number, customer_id, sale_id, amount_cents, method, reference,
            previous_balance_cents, new_balance_cents, recorded_by, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          receiptNumber,
          customerId,
          saleId ?? null,
          appliedCents,
          method,
          reference || null,
          prevBal,
          newBal,
          actor.fullName,
          notes || null,
          now
        );

      record = {
        id,
        receiptNumber,
        customerId,
        customerName: String(cust.name),
        customerPhone: String(cust.phone || ''),
        saleId: saleId ?? null,
        billNumber,
        amountCents: appliedCents,
        method,
        reference: reference || null,
        previousBalanceCents: prevBal,
        newBalanceCents: newBal,
        recordedBy: actor.fullName,
        notes: notes || null,
        createdAt: now,
      };

      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, idempotency_key, payload_json, status, created_at)
           VALUES (?, 'CUSTOMER_PAYMENT', ?, 'UPSERT', 1, ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          id,
          JSON.stringify({
            id,
            receipt_number: receiptNumber,
            customer_id: customerId,
            customer_name: String(cust.name),
            sale_id: saleId ?? null,
            bill_number: billNumber,
            amount_cents: appliedCents,
            method,
            reference: reference || null,
            previous_balance_cents: prevBal,
            new_balance_cents: newBal,
            recorded_by: actor.fullName,
            notes: notes || null,
            idempotency_key: id,
            created_at: now,
          }),
          now
        );

      const updatedCust = this.db.prepare('SELECT version FROM customers WHERE id = ?').get(customerId);
      const custVer = Number(updatedCust?.version || 1);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'CUSTOMER', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          customerId,
          custVer,
          JSON.stringify({
            id: customerId,
            name: cust.name,
            phone: cust.phone,
            address: cust.address,
            email: cust.email || '',
            notes: cust.notes || '',
            credit_limit_cents: Number(cust.credit_limit_cents),
            credit_period_days: Number(cust.credit_period_days || 30),
            outstanding_balance_cents: newBal,
            is_active: Number(cust.is_active) === 1,
            version: custVer,
            updated_at: now,
          }),
          now
        );

      for (const sid of touchedSaleIds) {
        const sRow = this.db.prepare('SELECT paid_amount_cents, outstanding_cents, payment_status, version FROM sales WHERE id = ?').get(sid);
        if (sRow) {
          this.db
            .prepare(
              `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
               VALUES (?, 'SALE_PAYMENT_UPDATE', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
            )
            .run(
              crypto.randomUUID(),
              sid,
              Number(sRow.version || 1),
              JSON.stringify({
                id: sid,
                paid_amount_cents: Number(sRow.paid_amount_cents),
                outstanding_cents: Number(sRow.outstanding_cents),
                payment_status: String(sRow.payment_status),
                version: Number(sRow.version || 1),
                updated_at: now,
              }),
              now
            );
        }
      }

      this.db
        .prepare(
          `INSERT INTO audit_logs (id, user_id, user_name, device_id, action, entity_type, entity_id, details_json, created_at)
           VALUES (?, ?, ?, 'local', 'CUSTOMER_PAYMENT', 'CUSTOMER', ?, ?, ?)`
        )
        .run(crypto.randomUUID(), actor.id, actor.fullName, customerId, JSON.stringify({ receiptNumber, amountCents: appliedCents, method, reference }), now);
    });

    return record;
  }

  listCustomerPayments(customerId?: string): CustomerPaymentRecord[] {
    const rows = customerId
      ? this.db
          .prepare(
            `SELECT cp.*, c.name as customer_name, c.phone as customer_phone, s.bill_number
             FROM customer_payments cp
             JOIN customers c ON c.id = cp.customer_id
             LEFT JOIN sales s ON s.id = cp.sale_id
             WHERE cp.customer_id = ?
             ORDER BY cp.created_at DESC`
          )
          .all(customerId)
      : this.db
          .prepare(
            `SELECT cp.*, c.name as customer_name, c.phone as customer_phone, s.bill_number
             FROM customer_payments cp
             JOIN customers c ON c.id = cp.customer_id
             LEFT JOIN sales s ON s.id = cp.sale_id
             ORDER BY cp.created_at DESC LIMIT 200`
          )
          .all();

    return rows.map((r) => ({
      id: String(r.id),
      receiptNumber: String(r.receipt_number),
      customerId: String(r.customer_id),
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone || ''),
      saleId: r.sale_id ? String(r.sale_id) : null,
      billNumber: r.bill_number ? String(r.bill_number) : null,
      amountCents: Number(r.amount_cents),
      method: String(r.method) as CustomerPaymentRecord['method'],
      reference: r.reference ? String(r.reference) : null,
      previousBalanceCents: Number(r.previous_balance_cents),
      newBalanceCents: Number(r.new_balance_cents),
      recordedBy: String(r.recorded_by),
      notes: r.notes ? String(r.notes) : null,
      createdAt: String(r.created_at),
    }));
  }

  getCustomerStatement(customerId: string): {
    customer: Customer;
    openBills: Record<string, unknown>[];
    payments: CustomerPaymentRecord[];
  } {
    const customer = this.listCustomers().find((c) => c.id === customerId);
    if (!customer) throw new Error('Customer not found.');
    const openBills = this.db
      .prepare(
        `SELECT id, bill_number, invoice_number, grand_total_cents, paid_amount_cents, outstanding_cents, payment_status, due_date, created_at
         FROM sales WHERE customer_id = ? ORDER BY created_at DESC`
      )
      .all(customerId);
    const payments = this.listCustomerPayments(customerId);
    return { customer, openBills, payments };
  }

  getCreditAging(): Record<string, unknown>[] {
    const today = new Date().toISOString().slice(0, 10);
    return this.db
      .prepare(
        `SELECT s.id, s.bill_number, s.invoice_number, c.name as customer_name, c.phone as customer_phone,
         s.grand_total_cents, s.paid_amount_cents, s.outstanding_cents, s.due_date, s.created_at,
         CASE WHEN s.due_date IS NOT NULL AND s.due_date < ? THEN 1 ELSE 0 END as is_overdue
         FROM sales s
         JOIN customers c ON c.id = s.customer_id
         WHERE s.outstanding_cents > 0
         ORDER BY is_overdue DESC, s.created_at ASC`
      )
      .all(today);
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
    this.db.transaction(() => {
      if (existing) {
        this.db
          .prepare('UPDATE suppliers SET name = ?, phone = ?, address = ?, email = ?, notes = ?, is_active = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?')
          .run(input.name, input.phone, input.address, input.email, input.notes, input.isActive ? 1 : 0, now, id);
      } else {
        this.db
          .prepare(
            'INSERT INTO suppliers (id, name, phone, address, email, outstanding_balance_cents, notes, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .run(id, input.name, input.phone, input.address, input.email, input.outstandingBalanceCents ?? 0, input.notes, input.isActive ? 1 : 0, now, now);
      }
      const saved = this.db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id)!;
      const ver = Number(saved.version || 1);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'SUPPLIER', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          ver,
          JSON.stringify({
            id,
            name: saved.name,
            phone: saved.phone || '',
            address: saved.address || '',
            email: saved.email || '',
            outstanding_balance_cents: Number(saved.outstanding_balance_cents || 0),
            notes: saved.notes || '',
            is_active: Number(saved.is_active) === 1,
            version: ver,
            updated_at: now,
          }),
          now
        );
    });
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
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO cashier_shifts (id, user_id, user_name, counter_number, status, opening_cash_cents, expected_cash_cents, opened_at, version, updated_at)
           VALUES (?, ?, ?, ?, 'OPEN', ?, ?, ?, 1, ?)`
        )
        .run(id, actor.id, actor.fullName, counterNumber, openingCashCents, openingCashCents, now, now);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'CASH_SHIFT', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          JSON.stringify({
            id,
            user_id: actor.id,
            user_name: actor.fullName,
            counter_number: counterNumber,
            status: 'OPEN',
            opening_cash_cents: openingCashCents,
            expected_cash_cents: openingCashCents,
            actual_cash_cents: null,
            variance_cents: null,
            notes: '',
            opened_at: now,
            closed_at: null,
            version: 1,
            updated_at: now,
          }),
          now
        );
    });
    return this.db.prepare('SELECT * FROM cashier_shifts WHERE id = ?').get(id)!;
  }

  addCashMovement(actor: UserSummary, shiftId: string, type: 'CASH_IN' | 'CASH_OUT', amountCents: number, reason: string): void {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db
        .prepare(
          'INSERT INTO cash_movements (id, shift_id, type, amount_cents, reason, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, shiftId, type, amountCents, reason, actor.fullName, now);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'CASH_MOVEMENT', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          JSON.stringify({
            id,
            shift_id: shiftId,
            type,
            amount_cents: amountCents,
            reason,
            recorded_by: actor.fullName,
            created_at: now,
          }),
          now
        );
    });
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

    this.db.transaction(() => {
      this.db
        .prepare(
          "UPDATE cashier_shifts SET status = 'CLOSED', expected_cash_cents = ?, actual_cash_cents = ?, variance_cents = ?, notes = ?, closed_at = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?"
        )
        .run(expected, actualCashCents, variance, notes, now, now, shiftId);
      const saved = this.db.prepare('SELECT * FROM cashier_shifts WHERE id = ?').get(shiftId)!;
      const ver = Number(saved.version || 2);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'CASH_SHIFT', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          shiftId,
          ver,
          JSON.stringify({
            id: saved.id,
            user_id: saved.user_id,
            user_name: saved.user_name,
            counter_number: saved.counter_number,
            status: 'CLOSED',
            opening_cash_cents: Number(saved.opening_cash_cents || 0),
            expected_cash_cents: expected,
            actual_cash_cents: actualCashCents,
            variance_cents: variance,
            notes: notes || '',
            opened_at: saved.opened_at,
            closed_at: now,
            version: ver,
            updated_at: now,
          }),
          now
        );
    });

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

  getRangeFinancialSummary(fromIso: string, toIso: string, includeConfidential = true): Record<string, unknown> {
    const salesRow = this.db
      .prepare(
        `SELECT COUNT(*) as totalBills,
         COALESCE(SUM(grand_total_cents),0) as totalSalesCents,
         COALESCE(SUM(total_discount_cents),0) as totalDiscountsCents,
         COALESCE(SUM(paid_amount_cents),0) as totalPaidAtSaleCents,
         COALESCE(SUM(outstanding_cents),0) as outstandingFromSalesCents,
         COALESCE(SUM(total_cost_cents),0) as cogsCents,
         COALESCE(SUM(gross_profit_cents),0) as grossProfitCents
         FROM sales WHERE status != 'VOIDED' AND created_at >= ? AND created_at <= ?`
      )
      .get(fromIso, toIso);

    const payRows = this.db
      .prepare(
        `SELECT p.method, COALESCE(SUM(p.amount_cents),0) as total
         FROM payments p JOIN sales s ON s.id = p.sale_id
         WHERE s.status != 'VOIDED' AND s.created_at >= ? AND s.created_at <= ?
         GROUP BY p.method`
      )
      .all(fromIso, toIso);
    const payMap = new Map(payRows.map((r) => [String(r.method), Number(r.total)]));

    const creditIssuedRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(grand_total_cents - paid_amount_cents),0) as issued
         FROM sales WHERE status != 'VOIDED' AND created_at >= ? AND created_at <= ?`
      )
      .get(fromIso, toIso);

    const creditRepaidRow = this.db
      .prepare('SELECT COALESCE(SUM(amount_cents),0) as repaid FROM customer_payments WHERE created_at >= ? AND created_at <= ?')
      .get(fromIso, toIso);

    const refundsRow = this.db
      .prepare('SELECT COALESCE(SUM(refund_amount_cents),0) as refunds FROM returns WHERE created_at >= ? AND created_at <= ?')
      .get(fromIso, toIso);

    const expensesRow = this.db
      .prepare('SELECT COALESCE(SUM(amount_cents),0) as exp FROM expenses WHERE created_at >= ? AND created_at <= ?')
      .get(fromIso, toIso);

    const monthly = this.db
      .prepare(
        `SELECT substr(created_at, 1, 7) as month,
         COUNT(*) as bills,
         COALESCE(SUM(grand_total_cents),0) as salesCents,
         COALESCE(SUM(total_discount_cents),0) as discountsCents,
         COALESCE(SUM(gross_profit_cents),0) as grossProfitCents
         FROM sales WHERE status != 'VOIDED' AND created_at >= ? AND created_at <= ?
         GROUP BY month ORDER BY month ASC`
      )
      .all(fromIso, toIso);

    const bestProducts = this.db
      .prepare(
        `SELECT si.name, SUM(si.qty) as qtySold, SUM(si.final_amount_cents) as revenueCents
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.status != 'VOIDED' AND s.created_at >= ? AND s.created_at <= ?
         GROUP BY si.name ORDER BY revenueCents DESC LIMIT 8`
      )
      .all(fromIso, toIso);

    const bestCategories = this.db
      .prepare(
        `SELECT COALESCE(c.name, 'Services / Uncategorized') as categoryName, SUM(si.final_amount_cents) as revenueCents
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         LEFT JOIN products p ON p.id = si.product_id
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE s.status != 'VOIDED' AND s.created_at >= ? AND s.created_at <= ?
         GROUP BY categoryName ORDER BY revenueCents DESC LIMIT 8`
      )
      .all(fromIso, toIso);

    const grossProfitCents = Number(salesRow?.grossProfitCents ?? 0);
    const expensesCents = Number(expensesRow?.exp ?? 0);

    return {
      totalBills: Number(salesRow?.totalBills ?? 0),
      totalSalesCents: Number(salesRow?.totalSalesCents ?? 0),
      totalDiscountsCents: Number(salesRow?.totalDiscountsCents ?? 0),
      cashSalesCents: payMap.get('CASH') ?? 0,
      cardSalesCents: payMap.get('CARD') ?? 0,
      bankSalesCents: payMap.get('BANK_TRANSFER') ?? 0,
      creditIssuedCents: Number(creditIssuedRow?.issued ?? 0),
      creditCollectedCents: Number(creditRepaidRow?.repaid ?? 0),
      outstandingCreditCents: Number(
        this.db.prepare('SELECT COALESCE(SUM(outstanding_balance_cents),0) as t FROM customers').get()?.t ?? 0
      ),
      refundsCents: Number(refundsRow?.refunds ?? 0),
      expensesCents,
      cogsCents: includeConfidential ? Number(salesRow?.cogsCents ?? 0) : null,
      grossProfitCents: includeConfidential ? grossProfitCents : null,
      netProfitCents: includeConfidential ? grossProfitCents - expensesCents : null,
      monthly: monthly.map((m) => ({
        month: String(m.month),
        bills: Number(m.bills),
        salesCents: Number(m.salesCents),
        discountsCents: Number(m.discountsCents),
        grossProfitCents: includeConfidential ? Number(m.grossProfitCents) : null,
      })),
      bestProducts,
      bestCategories,
    };
  }

  getDashboardMetrics(actor?: UserSummary): Record<string, unknown> {
    const includeConfidential = !actor || actor.role === 'SUPER_ADMIN' || actor.role === 'SUPERVISOR';
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const startOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString();
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).toISOString();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const startOf3Months = new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString();
    const nowIso = now.toISOString();
    const todayDate = nowIso.slice(0, 10);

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
        profitCents: includeConfidential ? Number(q?.profit ?? 0) : 0,
        cogsCents: includeConfidential ? Number(q?.cogs ?? 0) : 0,
        discountsCents: Number(q?.discounts ?? 0),
        txCount: Number(q?.txCount ?? 0),
      };
    };

    const today = sumRange(startOfToday);
    const yesterday = sumRange(startOfYesterday, startOfToday);
    const week = sumRange(startOfWeek);
    const month = sumRange(startOfMonth);
    const last3Months = this.getRangeFinancialSummary(startOf3Months, nowIso, includeConfidential);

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
    const overdueCount = Number(
      this.db
        .prepare("SELECT COUNT(DISTINCT customer_id) as c FROM sales WHERE outstanding_cents > 0 AND due_date IS NOT NULL AND due_date < ?")
        .get(todayDate)?.c ?? 0
    );
    const creditCollectedMonthCents = Number(
      this.db.prepare('SELECT COALESCE(SUM(amount_cents),0) as t FROM customer_payments WHERE created_at >= ?').get(startOfMonth)?.t ?? 0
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
    const recentSales = this.db.prepare('SELECT id, bill_number, invoice_number, cashier_name, grand_total_cents, payment_method, payment_status, created_at FROM sales ORDER BY created_at DESC LIMIT 10').all();
    const recentAudits = this.db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 15').all();

    return {
      today,
      yesterday,
      week,
      month,
      last3Months,
      netProfitMonthCents: includeConfidential ? month.profitCents - expensesMonth : 0,
      expensesMonthCents: expensesMonth,
      paymentsToday,
      inventory: {
        totalProducts: Number(invStats?.totalProducts ?? 0),
        stockCostValueCents: includeConfidential ? Number(invStats?.stockCostValueCents ?? 0) : 0,
        stockRetailValueCents: Number(invStats?.stockRetailValueCents ?? 0),
        lowStockCount: Number(invStats?.lowStockCount ?? 0),
        outOfStockCount: Number(invStats?.outOfStockCount ?? 0),
      },
      customerOutstandingCents: custCredit,
      overdueCreditCount: overdueCount,
      creditCollectedMonthCents,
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

  runReport(reportType: string, fromIso: string, toIso: string, actor?: UserSummary): Record<string, unknown>[] {
    const canSeeProfit = !actor || actor.role === 'SUPER_ADMIN' || actor.role === 'SUPERVISOR';
    switch (reportType) {
      case 'SALES_SUMMARY':
        return this.db
          .prepare(
            `SELECT bill_number, invoice_number, cashier_name, customer_name, payment_method, payment_status,
             subtotal_cents, total_discount_cents, grand_total_cents, paid_amount_cents, outstanding_cents
             ${canSeeProfit ? ', gross_profit_cents' : ''}, created_at
             FROM sales WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC`
          )
          .all(fromIso, toIso);
      case 'MONTHLY_COMPARISON':
        return this.db
          .prepare(
            `SELECT substr(created_at, 1, 7) as month, COUNT(*) as bills,
             COALESCE(SUM(grand_total_cents),0) as total_sales_cents,
             COALESCE(SUM(total_discount_cents),0) as total_discounts_cents,
             COALESCE(SUM(paid_amount_cents),0) as paid_at_sale_cents,
             COALESCE(SUM(outstanding_cents),0) as credit_balance_cents
             ${canSeeProfit ? ', COALESCE(SUM(total_cost_cents),0) as cogs_cents, COALESCE(SUM(gross_profit_cents),0) as gross_profit_cents' : ''}
             FROM sales WHERE status != 'VOIDED' AND created_at >= ? AND created_at <= ?
             GROUP BY month ORDER BY month DESC`
          )
          .all(fromIso, toIso);
      case 'CASH_SALES':
        return this.db
          .prepare(
            `SELECT bill_number, cashier_name, customer_name, grand_total_cents, paid_amount_cents, created_at
             FROM sales WHERE payment_method IN ('CASH','SPLIT') AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC`
          )
          .all(fromIso, toIso);
      case 'CREDIT_SALES':
        return this.db
          .prepare(
            `SELECT bill_number, invoice_number, customer_name, customer_phone, grand_total_cents, paid_amount_cents, outstanding_cents, payment_status, due_date, created_at
             FROM sales WHERE (payment_method = 'CREDIT' OR outstanding_cents > 0) AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC`
          )
          .all(fromIso, toIso);
      case 'MIXED_PAYMENTS':
        return this.db
          .prepare(
            `SELECT bill_number, customer_name, payment_method, grand_total_cents, paid_amount_cents, outstanding_cents, payment_status, created_at
             FROM sales WHERE payment_method = 'SPLIT' AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC`
          )
          .all(fromIso, toIso);
      case 'CREDIT_PAYMENTS':
        return this.db
          .prepare(
            `SELECT cp.receipt_number, c.name as customer_name, s.bill_number, cp.method, cp.amount_cents, cp.previous_balance_cents, cp.new_balance_cents, cp.recorded_by, cp.created_at
             FROM customer_payments cp
             JOIN customers c ON c.id = cp.customer_id
             LEFT JOIN sales s ON s.id = cp.sale_id
             WHERE cp.created_at >= ? AND cp.created_at <= ? ORDER BY cp.created_at DESC`
          )
          .all(fromIso, toIso);
      case 'CREDIT_AGING':
        return this.getCreditAging();
      case 'PRODUCT_SALES':
        return this.db
          .prepare(
            `SELECT si.name, si.sku, SUM(si.qty) as qty_sold, SUM(si.discount_cents) as total_discount_cents,
             SUM(si.final_amount_cents) as revenue_cents
             ${canSeeProfit ? ', SUM(si.final_amount_cents - (si.qty * si.cost_price_cents)) as profit_cents' : ''}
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
             ${canSeeProfit ? ', SUM(si.final_amount_cents - (si.qty * si.cost_price_cents)) as profit_cents' : ''}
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
            `SELECT cashier_name, COUNT(*) as bills, SUM(grand_total_cents) as revenue_cents, SUM(total_discount_cents) as discounts_cents
             ${canSeeProfit ? ', SUM(gross_profit_cents) as profit_cents' : ''}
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
          .prepare('SELECT name, phone, address, credit_limit_cents, credit_period_days, outstanding_balance_cents FROM customers WHERE outstanding_balance_cents > 0 ORDER BY outstanding_balance_cents DESC')
          .all();
      case 'STOCK_VALUATION':
        return this.db
          .prepare(
            `SELECT name, sku, barcode, stock_qty,
             ${canSeeProfit ? 'purchase_price_cents, (stock_qty * purchase_price_cents) as cost_value_cents,' : ''}
             retail_price_cents, (stock_qty * retail_price_cents) as retail_value_cents
             FROM products WHERE is_active = 1 ORDER BY retail_value_cents DESC`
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
