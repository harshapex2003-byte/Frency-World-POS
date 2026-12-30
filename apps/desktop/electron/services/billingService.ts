import crypto from 'node:crypto';
import {
  calculateBillTotals,
  requiresDiscountApproval,
  settleSalePayments,
  type SaleCommitInput,
  type SaleRecord,
  type UserSummary,
} from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

export class BillingService {
  constructor(private readonly db: LocalDatabase) {}

  commitSale(actor: UserSummary, input: SaleCommitInput): SaleRecord {
    const settingsRow = this.db.prepare("SELECT * FROM business_settings WHERE id = 'default'").get();
    if (!settingsRow) throw new Error('Business settings missing.');

    const taxEnabled = Number(settingsRow.tax_enabled) === 1;
    const taxRatePercent = Number(settingsRow.tax_rate_percent || 0);
    const allowCredit = Number(settingsRow.enable_credit_sales) === 1;
    const cashierLimit = Number(settingsRow.cashier_max_discount_percent || 5);
    const deviceId = String(settingsRow.device_id || 'local');

    const calc = calculateBillTotals({
      lines: input.lines,
      billDiscountType: input.billDiscountType,
      billDiscountValue: input.billDiscountValue,
      taxEnabled,
      taxRatePercent,
    });

    // Enforce discount authority on backend
    const effectiveTotalDiscountPercent =
      calc.subtotalCents > 0 ? (calc.totalDiscountCents / calc.subtotalCents) * 100 : 0;

    if (
      requiresDiscountApproval(actor.role, effectiveTotalDiscountPercent, cashierLimit) &&
      !input.discountApprovedByUserId
    ) {
      throw new Error(
        `Discount exceeds cashier limit (${cashierLimit}%). Supervisor or Admin PIN approval is required.`
      );
    }

    const settlement = settleSalePayments(
      calc.grandTotalCents,
      input.payments,
      input.cashReceivedCents,
      allowCredit
    );
    if (!settlement.valid) {
      throw new Error(settlement.error || 'Invalid payment settlement.');
    }
    if (settlement.outstandingCents > 0 && !input.customerId) {
      throw new Error('Customer selection is required for credit or partially paid bills.');
    }

    let computedDueDate: string | null = input.dueDate ?? null;
    if (settlement.outstandingCents > 0 && input.customerId) {
      const cust = this.db
        .prepare('SELECT credit_limit_cents, credit_period_days, outstanding_balance_cents FROM customers WHERE id = ?')
        .get(input.customerId);
      if (!cust) throw new Error('Selected customer not found.');
      const limitCents = Number(cust.credit_limit_cents || 0);
      const projectedBalance = Number(cust.outstanding_balance_cents || 0) + settlement.outstandingCents;
      if (limitCents > 0 && projectedBalance > limitCents && !input.creditApprovedByUserId && actor.role === 'CASHIER') {
        throw new Error(
          `Customer credit limit exceeded (Projected: ${(projectedBalance / 100).toFixed(2)} LKR > Limit: ${(limitCents / 100).toFixed(2)} LKR). Supervisor/Admin PIN override required.`
        );
      }
      if (!computedDueDate) {
        const days = Math.max(1, Number(cust.credit_period_days || 30));
        const d = new Date();
        d.setDate(d.getDate() + days);
        computedDueDate = d.toISOString().slice(0, 10);
      }
    }

    const now = new Date().toISOString();
    const saleId = input.id || crypto.randomUUID();
    const year = new Date().getFullYear();

    return this.db.transaction(() => {
      // Idempotency check if saleId already exists
      const existingSale = this.db.prepare('SELECT id FROM sales WHERE id = ?').get(saleId);
      if (existingSale) {
        return this.getSaleById(saleId);
      }

      const seqRow = this.db
        .prepare("SELECT next_receipt_number, next_invoice_number, receipt_prefix, invoice_prefix FROM business_settings WHERE id = 'default'")
        .get()!;
      const recPrefix = String(seqRow.receipt_prefix || 'FW');
      const invPrefix = String(seqRow.invoice_prefix || 'INV');
      const nextRec = this.nextFreeNumber('bill_number', `${recPrefix}-${year}-`, Number(seqRow.next_receipt_number || 1));
      const nextInv = this.nextFreeNumber('invoice_number', `${invPrefix}-${year}-`, Number(seqRow.next_invoice_number || 1));

      const billNumber = `${recPrefix}-${year}-${String(nextRec).padStart(5, '0')}`;
      const invoiceNumber = input.generateInvoice
        ? `${invPrefix}-${year}-${String(nextInv).padStart(5, '0')}`
        : null;

      this.db
        .prepare(
          `UPDATE business_settings SET next_receipt_number = ?, next_invoice_number = ?, updated_at = ? WHERE id = 'default'`
        )
        .run(nextRec + 1, input.generateInvoice ? nextInv + 1 : nextInv, now);

      this.db
        .prepare(
          `INSERT INTO sales (
            id, bill_number, invoice_number, status, payment_status, payment_method, counter_number,
            cashier_id, cashier_name, shift_id, customer_id, customer_name, customer_phone, customer_address,
            subtotal_cents, item_discount_cents, bill_discount_cents, total_discount_cents, tax_amount_cents,
            grand_total_cents, paid_amount_cents, outstanding_cents, cash_received_cents, change_given_cents,
            total_cost_cents, gross_profit_cents, due_date, notes, created_at
          ) VALUES (?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          saleId,
          billNumber,
          invoiceNumber,
          settlement.paymentStatus,
          input.paymentMethod,
          input.counterNumber,
          actor.id,
          actor.fullName,
          input.shiftId,
          input.customerId,
          input.customerNameSnapshot,
          input.customerPhoneSnapshot,
          input.customerAddressSnapshot,
          calc.subtotalCents,
          calc.itemDiscountsTotalCents,
          calc.billDiscountCents,
          calc.totalDiscountCents,
          calc.taxAmountCents,
          calc.grandTotalCents,
          settlement.paidAmountCents,
          settlement.outstandingCents,
          input.cashReceivedCents,
          settlement.changeGivenCents,
          calc.totalCostCents,
          calc.grossProfitCents,
          computedDueDate,
          input.notes ?? null,
          now
        );

      for (const line of calc.lines) {
        const saleItemId = crypto.randomUUID();
        this.db
          .prepare(
            `INSERT INTO sale_items (
              id, sale_id, item_type, product_id, service_id, sku, barcode, name, name_si,
              qty, unit_price_cents, cost_price_cents, original_amount_cents, discount_type,
              discount_value, discount_cents, final_amount_cents
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            saleItemId,
            saleId,
            line.itemType,
            line.productId,
            line.serviceId,
            line.sku,
            line.barcode,
            line.name,
            line.nameSi,
            line.qty,
            line.unitPriceCents,
            line.costPriceCents,
            line.originalLineTotalCents,
            line.discountType,
            line.discountValue,
            line.discountAmountCents,
            line.finalLineTotalCents
          );

        if (line.discountAmountCents > 0) {
          this.db
            .prepare(
              `INSERT INTO discounts (
                id, sale_id, scope, sale_item_id, discount_type, discount_value, discount_cents,
                reason, cashier_id, approved_by, created_at
              ) VALUES (?, ?, 'ITEM', ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              crypto.randomUUID(),
              saleId,
              saleItemId,
              line.discountType,
              line.discountValue,
              line.discountAmountCents,
              line.discountReason || '',
              actor.id,
              input.discountApprovedByUserId || null,
              now
            );
        }

        // Deduct product stock atomically
        if (line.itemType === 'PRODUCT' && line.productId) {
          this.deductProductStock(line.productId, line.qty, 'SALE', saleId, `POS Sale ${billNumber}`, actor.id, now);
        } else if (line.itemType === 'SERVICE' && line.serviceId) {
          const srv = this.db
            .prepare('SELECT material_product_id, material_qty_per_unit FROM services WHERE id = ?')
            .get(line.serviceId);
          if (srv?.material_product_id && Number(srv.material_qty_per_unit) > 0) {
            const matQty = line.qty * Number(srv.material_qty_per_unit);
            this.deductProductStock(
              String(srv.material_product_id),
              matQty,
              'SERVICE_MATERIAL',
              saleId,
              `Service material for ${billNumber}`,
              actor.id,
              now
            );
          }
        }
      }

      if (calc.billDiscountCents > 0) {
        this.db
          .prepare(
            `INSERT INTO discounts (
              id, sale_id, scope, sale_item_id, discount_type, discount_value, discount_cents,
              reason, cashier_id, approved_by, created_at
            ) VALUES (?, ?, 'BILL', NULL, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            saleId,
            input.billDiscountType,
            input.billDiscountValue,
            calc.billDiscountCents,
            input.billDiscountReason || '',
            actor.id,
            input.discountApprovedByUserId || null,
            now
          );
      }

      for (const p of input.payments) {
        if (p.amountCents <= 0) continue;
        this.db
          .prepare(
            `INSERT INTO payments (id, sale_id, customer_id, method, amount_cents, reference, recorded_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            saleId,
            input.customerId,
            p.method,
            p.amountCents,
            p.reference ?? null,
            actor.id,
            now
          );
      }

      if (settlement.outstandingCents > 0 && input.customerId) {
        this.db
          .prepare('UPDATE customers SET outstanding_balance_cents = outstanding_balance_cents + ?, updated_at = ? WHERE id = ?')
          .run(settlement.outstandingCents, now, input.customerId);
        const custRow = this.db.prepare('SELECT * FROM customers WHERE id = ?').get(input.customerId);
        if (custRow) {
          this.db
            .prepare(
              `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
               VALUES (?, 'CUSTOMER', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
            )
            .run(
              crypto.randomUUID(),
              input.customerId,
              JSON.stringify({
                id: custRow.id,
                name: custRow.name,
                phone: custRow.phone,
                address: custRow.address,
                credit_limit_cents: Number(custRow.credit_limit_cents),
                credit_period_days: Number(custRow.credit_period_days || 30),
                outstanding_balance_cents: Number(custRow.outstanding_balance_cents),
                is_active: Number(custRow.is_active) === 1,
                updated_at: now,
              }),
              now
            );
        }
      }

      if (invoiceNumber) {
        this.db
          .prepare(
            `INSERT INTO invoice_references (id, sale_id, invoice_number, generated_by, created_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), saleId, invoiceNumber, actor.id, now);
      }

      // Clear autosaved draft
      this.db
        .prepare('DELETE FROM pos_drafts WHERE cashier_id = ? AND counter_number = ?')
        .run(actor.id, input.counterNumber);

      const savedSale = this.getSaleById(saleId);

      // Audit + Cloud Sync Outbox
      this.db
        .prepare(
          `INSERT INTO audit_logs (id, user_id, user_name, device_id, action, entity_type, entity_id, details_json, created_at)
           VALUES (?, ?, ?, ?, 'COMPLETE_SALE', 'SALE', ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          actor.id,
          actor.fullName,
          deviceId,
          saleId,
          JSON.stringify({ billNumber, grandTotalCents: calc.grandTotalCents, discountCents: calc.totalDiscountCents }),
          now
        );

      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'SALE', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          saleId,
          JSON.stringify({ ...savedSale, deviceId }),
          now
        );

      return savedSale;
    });
  }

  /**
   * The stored counter can fall behind the sales table: bills from another PC arrive through sync without moving it.
   * Never go below the counter, and never reuse a number that a sale already has.
   */
  private nextFreeNumber(column: 'bill_number' | 'invoice_number', prefix: string, counter: number): number {
    const row = this.db
      .prepare(
        `SELECT MAX(CAST(SUBSTR(${column}, ?) AS INTEGER)) AS top FROM sales
         WHERE SUBSTR(${column}, 1, ?) = ? AND SUBSTR(${column}, ?) NOT GLOB '*[^0-9]*'`
      )
      .get(prefix.length + 1, prefix.length, prefix, prefix.length + 1);
    return Math.max(counter, Number(row?.top || 0) + 1);
  }

  ensureInvoiceForSale(actor: UserSummary, saleId: string): SaleRecord {
    const sale = this.getSaleById(saleId);
    if (sale.invoiceNumber) return sale;

    const now = new Date().toISOString();
    const year = new Date().getFullYear();

    this.db.transaction(() => {
      const seqRow = this.db
        .prepare("SELECT next_invoice_number, invoice_prefix FROM business_settings WHERE id = 'default'")
        .get()!;
      const invPrefix = String(seqRow.invoice_prefix || 'INV');
      const nextInv = this.nextFreeNumber('invoice_number', `${invPrefix}-${year}-`, Number(seqRow.next_invoice_number || 1));
      const invoiceNumber = `${invPrefix}-${year}-${String(nextInv).padStart(5, '0')}`;

      this.db
        .prepare("UPDATE business_settings SET next_invoice_number = ?, updated_at = ? WHERE id = 'default'")
        .run(nextInv + 1, now);
      this.db
        .prepare('UPDATE sales SET invoice_number = ? WHERE id = ?')
        .run(invoiceNumber, saleId);
      this.db
        .prepare(
          'INSERT OR IGNORE INTO invoice_references (id, sale_id, invoice_number, generated_by, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(crypto.randomUUID(), saleId, invoiceNumber, actor.id, now);

      const updatedSale = this.getSaleById(saleId);
      const settingsRow = this.db.prepare("SELECT device_id FROM business_settings WHERE id = 'default'").get();
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'SALE', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          saleId,
          JSON.stringify({ ...updatedSale, deviceId: String(settingsRow?.device_id || 'local') }),
          now
        );
    });

    return this.getSaleById(saleId);
  }

  processReturn(
    actor: UserSummary,
    input: {
      saleId: string;
      items: Array<{ saleItemId: string; qty: number; restoreStock: boolean }>;
      refundMethod: 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT_ADJUSTMENT';
      reason: string;
      approvedByUserId?: string;
    }
  ): { returnNumber: string; refundAmountCents: number } {
    const sale = this.getSaleById(input.saleId);
    const now = new Date().toISOString();
    const returnId = crypto.randomUUID();
    const returnNumber = `RET-${Date.now().toString().slice(-8)}`;

    let totalRefundCents = 0;
    const preparedItems: Array<{
      orig: SaleRecord['items'][number];
      qty: number;
      lineRefund: number;
      restoreStock: boolean;
    }> = [];

    for (const itemReq of input.items) {
      if (itemReq.qty <= 0) continue;
      const orig = sale.items.find((i) => i.id === itemReq.saleItemId);
      if (!orig) throw new Error('Sale item not found.');
      const unitNet = orig.qty > 0 ? Math.round(orig.finalAmountCents / orig.qty) : orig.unitPriceCents;
      const lineRefund = Math.round(unitNet * itemReq.qty);
      totalRefundCents += lineRefund;
      preparedItems.push({ orig, qty: itemReq.qty, lineRefund, restoreStock: itemReq.restoreStock });
    }

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO returns (id, return_number, sale_id, refund_amount_cents, refund_method, reason, status, requested_by, approved_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?, ?)`
        )
        .run(
          returnId,
          returnNumber,
          input.saleId,
          totalRefundCents,
          input.refundMethod,
          input.reason,
          actor.id,
          input.approvedByUserId || actor.id,
          now
        );

      for (const { orig, qty, lineRefund, restoreStock } of preparedItems) {
        this.db
          .prepare(
            `INSERT INTO return_items (id, return_id, sale_item_id, product_id, qty, refund_cents, restore_stock)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), returnId, orig.id, orig.productId, qty, lineRefund, restoreStock ? 1 : 0);

        if (restoreStock && orig.itemType === 'PRODUCT' && orig.productId) {
          const prod = this.db.prepare('SELECT stock_qty, purchase_price_cents FROM products WHERE id = ?').get(orig.productId);
          if (prod) {
            const prev = Number(prod.stock_qty);
            const next = prev + qty;
            this.db.prepare('UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?').run(next, now, orig.productId);
            const movId = crypto.randomUUID();
            this.db
              .prepare(
                `INSERT INTO stock_movements (
                  id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
                  reference_id, reason, approval_status, performed_by, approved_by, created_at
                ) VALUES (?, ?, 'RETURN', ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?, ?)`
              )
              .run(
                movId,
                orig.productId,
                qty,
                prev,
                next,
                Number(prod.purchase_price_cents),
                returnId,
                input.reason,
                actor.id,
                input.approvedByUserId || actor.id,
                now
              );
            this.db
              .prepare(
                `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, idempotency_key, payload_json, status, created_at)
                 VALUES (?, 'STOCK_MOVEMENT', ?, 'UPSERT', 1, ?, ?, 'PENDING', ?)`
              )
              .run(
                crypto.randomUUID(),
                movId,
                movId,
                JSON.stringify({
                  id: movId,
                  productId: orig.productId,
                  movementType: 'RETURN',
                  qtyChange: qty,
                  previousQty: prev,
                  newQty: next,
                  unitCostCents: Number(prod.purchase_price_cents),
                  referenceId: returnId,
                  reason: input.reason,
                  performedBy: actor.fullName,
                  createdAt: now,
                }),
                now
              );
          }
        }
      }

      const newStatus = totalRefundCents >= sale.grandTotalCents ? 'RETURNED' : 'PARTIALLY_RETURNED';
      this.db.prepare('UPDATE sales SET status = ?, version = COALESCE(version, 1) + 1 WHERE id = ?').run(newStatus, input.saleId);

      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, idempotency_key, payload_json, status, created_at)
           VALUES (?, 'RETURN', ?, 'UPSERT', 1, ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          returnId,
          returnId,
          JSON.stringify({
            id: returnId,
            return_number: returnNumber,
            sale_id: input.saleId,
            refund_amount_cents: totalRefundCents,
            refund_method: input.refundMethod,
            reason: input.reason,
            status: 'APPROVED',
            items_json: preparedItems.map((x) => ({
              sale_item_id: x.orig.id,
              product_id: x.orig.productId,
              name: x.orig.name,
              qty: x.qty,
              refund_cents: x.lineRefund,
              restore_stock: x.restoreStock,
            })),
            requested_by: actor.fullName,
            approved_by: actor.fullName,
            idempotency_key: returnId,
            created_at: now,
          }),
          now
        );

      const updatedSale = this.getSaleById(input.saleId);
      const devRow = this.db.prepare("SELECT device_id FROM business_settings WHERE id = 'default'").get();
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'SALE', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(crypto.randomUUID(), input.saleId, JSON.stringify({ ...updatedSale, deviceId: String(devRow?.device_id || 'local') }), now);

      this.db
        .prepare(
          `INSERT INTO audit_logs (id, user_id, user_name, device_id, action, entity_type, entity_id, reason, details_json, created_at)
           VALUES (?, ?, ?, 'local', 'PROCESS_RETURN', 'RETURN', ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          actor.id,
          actor.fullName,
          returnId,
          input.reason,
          JSON.stringify({ saleId: input.saleId, returnNumber, totalRefundCents }),
          now
        );
    });

    return { returnNumber, refundAmountCents: totalRefundCents };
  }

  getSaleById(saleId: string): SaleRecord {
    const row = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
    if (!row) throw new Error('Sale not found.');
    const itemRows = this.db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
    const payRows = this.db.prepare('SELECT * FROM payments WHERE sale_id = ?').all(saleId);
    const printRow = this.db
      .prepare('SELECT status FROM print_history WHERE sale_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(saleId);
    const syncRow = this.db
      .prepare("SELECT status FROM sync_outbox WHERE entity_type = 'SALE' AND entity_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(saleId);

    return {
      id: String(row.id),
      billNumber: String(row.bill_number),
      invoiceNumber: row.invoice_number ? String(row.invoice_number) : null,
      status: String(row.status) as SaleRecord['status'],
      paymentStatus: String(row.payment_status) as SaleRecord['paymentStatus'],
      paymentMethod: String(row.payment_method) as SaleRecord['paymentMethod'],
      counterNumber: String(row.counter_number),
      cashierId: String(row.cashier_id),
      cashierName: String(row.cashier_name),
      shiftId: row.shift_id ? String(row.shift_id) : null,
      customerId: row.customer_id ? String(row.customer_id) : null,
      customerName: row.customer_name ? String(row.customer_name) : null,
      customerPhone: row.customer_phone ? String(row.customer_phone) : null,
      customerAddress: row.customer_address ? String(row.customer_address) : null,
      subtotalCents: Number(row.subtotal_cents),
      itemDiscountCents: Number(row.item_discount_cents),
      billDiscountCents: Number(row.bill_discount_cents),
      totalDiscountCents: Number(row.total_discount_cents),
      taxAmountCents: Number(row.tax_amount_cents),
      grandTotalCents: Number(row.grand_total_cents),
      paidAmountCents: Number(row.paid_amount_cents),
      outstandingCents: Number(row.outstanding_cents),
      cashReceivedCents: Number(row.cash_received_cents),
      changeGivenCents: Number(row.change_given_cents),
      totalCostCents: Number(row.total_cost_cents),
      grossProfitCents: Number(row.gross_profit_cents),
      dueDate: row.due_date ? String(row.due_date) : null,
      printStatus: printRow ? String(printRow.status) : 'NOT_PRINTED',
      syncStatus: syncRow ? String(syncRow.status) : 'PENDING',
      notes: row.notes ? String(row.notes) : null,
      createdAt: String(row.created_at),
      items: itemRows.map((i) => ({
        id: String(i.id),
        saleId: String(i.sale_id),
        itemType: String(i.item_type) as 'PRODUCT' | 'SERVICE',
        productId: i.product_id ? String(i.product_id) : null,
        serviceId: i.service_id ? String(i.service_id) : null,
        sku: String(i.sku),
        barcode: String(i.barcode),
        name: String(i.name),
        nameSi: String(i.name_si),
        qty: Number(i.qty),
        unitPriceCents: Number(i.unit_price_cents),
        costPriceCents: Number(i.cost_price_cents),
        originalAmountCents: Number(i.original_amount_cents),
        discountType: String(i.discount_type) as 'PERCENT' | 'FIXED',
        discountValue: Number(i.discount_value),
        discountCents: Number(i.discount_cents),
        finalAmountCents: Number(i.final_amount_cents),
      })),
      payments: payRows.map((p) => ({
        id: String(p.id),
        saleId: String(p.sale_id),
        method: String(p.method) as 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT',
        amountCents: Number(p.amount_cents),
        reference: p.reference ? String(p.reference) : null,
        createdAt: String(p.created_at),
      })),
    };
  }

  listSales(
    filters: {
      from?: string;
      to?: string;
      search?: string;
      paymentMethod?: string;
      paymentStatus?: string;
      customerId?: string;
      limit?: number;
      offset?: number;
    } = {}
  ): {
    rows: SaleRecord[];
    total: number;
  } {
    const clauses: string[] = ['1=1'];
    const params: unknown[] = [];
    if (filters.from) {
      clauses.push('created_at >= ?');
      params.push(filters.from);
    }
    if (filters.to) {
      clauses.push('created_at <= ?');
      params.push(filters.to);
    }
    if (filters.paymentMethod) {
      clauses.push('payment_method = ?');
      params.push(filters.paymentMethod);
    }
    if (filters.paymentStatus) {
      clauses.push('payment_status = ?');
      params.push(filters.paymentStatus);
    }
    if (filters.customerId) {
      clauses.push('customer_id = ?');
      params.push(filters.customerId);
    }
    if (filters.search) {
      clauses.push(
        `(bill_number LIKE ? OR invoice_number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ? OR cashier_name LIKE ?
          OR EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id = sales.id AND (si.name LIKE ? OR si.barcode LIKE ? OR si.sku LIKE ?)))`
      );
      const q = `%${filters.search}%`;
      params.push(q, q, q, q, q, q, q, q);
    }
    const where = clauses.join(' AND ');
    const countRow = this.db.prepare(`SELECT COUNT(*) as cnt FROM sales WHERE ${where}`).get(...params);
    const total = Number(countRow?.cnt ?? 0);
    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;

    const saleRows = this.db
      .prepare(`SELECT id FROM sales WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);

    return {
      rows: saleRows.map((r) => this.getSaleById(String(r.id))),
      total,
    };
  }

  getSaleAuditHistory(saleId: string): Record<string, unknown>[] {
    return this.db
      .prepare('SELECT * FROM audit_logs WHERE entity_id = ? OR details_json LIKE ? ORDER BY created_at DESC')
      .all(saleId, `%${saleId}%`);
  }

  saveDraft(cashierId: string, counterNumber: string, payload: unknown): void {
    const id = `${cashierId}:${counterNumber}`;
    this.db
      .prepare(
        `INSERT INTO pos_drafts (id, cashier_id, counter_number, payload_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at`
      )
      .run(id, cashierId, counterNumber, JSON.stringify(payload), new Date().toISOString());
  }

  loadDraft(cashierId: string, counterNumber: string): unknown | null {
    const row = this.db
      .prepare('SELECT payload_json FROM pos_drafts WHERE cashier_id = ? AND counter_number = ?')
      .get(cashierId, counterNumber);
    if (!row) return null;
    try {
      return JSON.parse(String(row.payload_json));
    } catch {
      return null;
    }
  }

  holdBill(cashierId: string, customerId: string | null, customerName: string | null, payload: unknown): string {
    const id = crypto.randomUUID();
    const holdNumber = `HOLD-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}`;
    this.db
      .prepare(
        `INSERT INTO held_bills (id, hold_number, cashier_id, customer_id, customer_name, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, holdNumber, cashierId, customerId, customerName, JSON.stringify(payload), new Date().toISOString());
    return holdNumber;
  }

  listHeldBills(): Array<{ id: string; holdNumber: string; customerName: string | null; payload: unknown; createdAt: string }> {
    const rows = this.db.prepare('SELECT * FROM held_bills ORDER BY created_at DESC').all();
    return rows.map((r) => ({
      id: String(r.id),
      holdNumber: String(r.hold_number),
      customerName: r.customer_name ? String(r.customer_name) : null,
      payload: JSON.parse(String(r.payload_json)),
      createdAt: String(r.created_at),
    }));
  }

  deleteHeldBill(id: string): void {
    this.db.prepare('DELETE FROM held_bills WHERE id = ?').run(id);
  }

  private deductProductStock(
    productId: string,
    qty: number,
    movementType: 'SALE' | 'SERVICE_MATERIAL',
    refId: string,
    reason: string,
    userId: string,
    now: string
  ): void {
    const prod = this.db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    if (!prod) return;
    const prev = Number(prod.stock_qty);
    const next = Math.max(0, prev - qty);
    this.db.prepare('UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?').run(next, now, productId);
    const movId = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO stock_movements (
          id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
          reference_id, reason, approval_status, performed_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?)`
      )
      .run(
        movId,
        productId,
        movementType,
        -qty,
        prev,
        next,
        Number(prod.purchase_price_cents),
        refId,
        reason,
        userId,
        now
      );

    this.db
      .prepare(
        `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, idempotency_key, payload_json, status, created_at)
         VALUES (?, 'STOCK_MOVEMENT', ?, 'UPSERT', 1, ?, ?, 'PENDING', ?)`
      )
      .run(
        crypto.randomUUID(),
        movId,
        movId,
        JSON.stringify({
          id: movId,
          productId,
          movementType,
          qtyChange: -qty,
          previousQty: prev,
          newQty: next,
          unitCostCents: Number(prod.purchase_price_cents),
          referenceId: refId,
          reason,
          performedBy: userId,
          createdAt: now,
        }),
        now
      );
  }
}
