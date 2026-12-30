import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import os from 'node:os';
import type { SyncConflictRecord } from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

export interface SyncStatusSnapshot {
  enabled: boolean;
  configured: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  realtimeConnected: boolean;
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
  cloudAuthenticated: boolean;
}

export interface RemotePrintJobRow {
  id: string;
  sale_id: string | null;
  payment_id: string | null;
  doc_type: 'THERMAL_58' | 'THERMAL_80' | 'A4_INVOICE' | 'PAYMENT_RECEIPT';
  paper_size: '58mm' | '80mm';
  copies: number;
  payload_json: Record<string, unknown>;
  target_device_id: string | null;
  status: string;
  expires_at: string | null;
  requested_by: string;
  created_at: string;
}

interface SyncHooks {
  onStatusChanged?: (status: SyncStatusSnapshot) => void;
  onDataUpdated?: (entities: string[]) => void;
  onRemotePrintJob?: (job: RemotePrintJobRow) => Promise<{ success: boolean; error?: string }>;
}

const DEFAULT_DEVICE_ID = 'local';
const PULL_PAGE_SIZE = 500;
const PUSH_BATCH_SIZE = 80;
const MAX_PUSH_BATCHES = 15;
const REALTIME_RETRY_MS = 30_000;
/** Append-only tables are re-read this far back: offline sales arrive later than their own created_at. */
const APPEND_OVERLAP_MS = 5 * 60_000;

/** The cloud cannot be used at all right now, so trying the remaining records would be pointless. */
class CloudUnavailableError extends Error {}

export class SyncService {
  private timer: NodeJS.Timeout | null = null;
  private immediateTimer: NodeJS.Timeout | null = null;
  private isSyncing = false;
  private stopped = false;
  private realtimeConnected = false;
  private lastError: string | null = null;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private updateTelemetry: Record<string, unknown> = {};
  private hooks: SyncHooks = {};
  private rtClient: SupabaseClient | null = null;
  private rtChannel: RealtimeChannel | null = null;
  private rtLastAttempt = 0;
  private syncRequested = false;
  private refreshing: Promise<void> | null = null;
  private pullErrors: string[] = [];

  constructor(private readonly db: LocalDatabase, private readonly appVersion: string) {}

  setHooks(hooks: SyncHooks): void {
    this.hooks = hooks;
  }

  setUpdateTelemetry(telemetry: Record<string, unknown>): void {
    this.updateTelemetry = telemetry;
  }

  start(): void {
    this.stopped = false;
    this.loadStoredCloudSession();
    void this.connectRealtime();
    void this.syncNow();
    this.timer = setInterval(() => {
      void this.syncNow();
      // Wi-Fi drops, sleep and expired tokens close the channel: open it again instead of staying on polling.
      if (this.accessToken && !this.realtimeConnected && Date.now() - this.rtLastAttempt > REALTIME_RETRY_MS) {
        void this.connectRealtime();
      }
    }, 15_000);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.immediateTimer) {
      clearTimeout(this.immediateTimer);
      this.immediateTimer = null;
    }
    void this.disconnectRealtime();
  }

  scheduleImmediateSync(delayMs = 500): void {
    if (this.stopped) return;
    if (this.immediateTimer) clearTimeout(this.immediateTimer);
    this.immediateTimer = setTimeout(() => {
      if (!this.stopped) void this.syncNow();
    }, delayMs);
  }

  async signInCloudOwner(identifier: string, password: string): Promise<{ ok: boolean; error?: string }> {
    const cfg = this.getCloudConfig();
    if (!cfg.url || !cfg.anonKey) {
      return { ok: false, error: 'Configure Supabase URL and Publishable/Anon Key in Settings first.' };
    }
    if (!cfg.enabled) {
      return { ok: false, error: 'Turn on Cloud Sync and save the settings first, then sign in.' };
    }
    const clean = identifier.trim();
    const email = ['admin', 'gihan'].includes(clean.toLowerCase()) ? 'harshapex2003@gmail.com' : clean;
    try {
      const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        const detail = String(json.error_description || json.msg || 'Cloud login failed');
        if (json.error_code === 'email_not_confirmed' || /email not confirmed/i.test(detail)) {
          return { ok: false, error: `The email ${email} is not confirmed yet. Open the confirmation link sent to it, then sign in again.` };
        }
        return { ok: false, error: detail };
      }
      // Without an active role every cloud table looks empty and every upload is refused, so stop here and say why.
      const userId = String((json.user as Record<string, unknown> | undefined)?.id || '');
      const profRes = await fetch(`${cfg.url}/rest/v1/admin_profiles?id=eq.${encodeURIComponent(userId)}&select=id,is_active`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${String(json.access_token || '')}` },
      });
      if (!profRes.ok) return { ok: false, error: `Could not check the account role (${profRes.status}). Try again.` };
      const prof = ((await profRes.json()) as Array<Record<string, unknown>>)[0];
      if (!prof || prof.is_active === false) {
        return { ok: false, error: `${email} has no Frency World role, so it cannot sync. Sign in with the owner account.` };
      }
      this.lastError = null;
      this.accessToken = String(json.access_token || '');
      this.refreshToken = String(json.refresh_token || '');
      this.saveMeta('cloud_access_token', this.accessToken);
      this.saveMeta('cloud_refresh_token', this.refreshToken);
      await this.requeueIfCloudWasReset(cfg.url, cfg.anonKey);
      this.enqueueInitialBackfill();
      await this.connectRealtime();
      void this.syncNow();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * This PC may have uploaded everything once and marked it as done, while the cloud was emptied afterwards.
   * Without this check those products and sales would never reach the Web Admin again.
   */
  private async requeueIfCloudWasReset(url: string, anonKey: string): Promise<void> {
    if (!this.db.prepare("SELECT 1 FROM sync_metadata WHERE key IN ('backfilled_v2','backfilled_v11_ops') LIMIT 1").get()) return;
    // Every connected PC uploads its settings row and at least one staff account, so both missing means a wiped cloud.
    for (const table of ['business_settings_sync', 'staff_accounts_sync', 'products_sync', 'sales_sync']) {
      const res = await this.authFetch(`${url}/rest/v1/${table}?select=id&limit=1`, anonKey);
      if (!res.ok) return;
      if (((await res.json()) as unknown[]).length > 0) return;
    }
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM sync_metadata WHERE key IN ('backfilled_v1','backfilled_v2','backfilled_v11_ops')").run();
      // The backfill covers current totals; these history rows are plain upserts and safe to send again.
      // Stock movements are left out because the uploaded stock already includes them.
      this.db
        .prepare(
          `UPDATE sync_outbox SET status = 'PENDING', attempts = 0, next_retry_at = NULL, last_error = NULL
           WHERE status = 'SYNCED' AND entity_type IN ('CUSTOMER_PAYMENT','RETURN','STOCK_COUNT')`
        )
        .run();
    });
  }

  enqueueInitialBackfill(): void {
    const doneV2 = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'backfilled_v2'").get();
    const doneV11 = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'backfilled_v11_ops'").get();
    if (doneV2 && doneV11) return;

    const now = new Date().toISOString();
    const cfg = this.getCloudConfig();

    this.db.transaction(() => {
      if (!doneV2) {
        const s = this.db.prepare("SELECT * FROM business_settings WHERE id = 'default'").get();
      if (s) {
        this.queueOutbox('SETTINGS', 'default', {
          id: 'default',
          business_name: s.business_name,
          business_category: s.business_category,
          address: s.address,
          phone: s.phone,
          whatsapp: s.whatsapp,
          cashier_max_discount_percent: Number(s.cashier_max_discount_percent),
          enable_credit_sales: Number(s.enable_credit_sales) === 1,
          enable_split_payments: Number(s.enable_split_payments) === 1,
          receipt_footer_message: String(s.receipt_footer_message || ''),
          return_policy_text: String(s.return_policy_text || ''),
          invoice_terms_text: String(s.invoice_terms_text || ''),
          default_paper_size: String(s.default_paper_size || '80mm'),
          auto_print_receipt: Number(s.auto_print_receipt) === 1,
          silent_print_receipt: Number(s.silent_print_receipt ?? 1) === 1,
          print_receipt_logo: Number(s.print_receipt_logo ?? 1) === 1,
          receipt_copies: Number(s.receipt_copies || 1),
          tax_enabled: Number(s.tax_enabled) === 1,
          tax_label: String(s.tax_label || 'VAT'),
          tax_rate_percent: Number(s.tax_rate_percent || 0),
          tax_reg_number: String(s.tax_reg_number || ''),
          invoice_prefix: String(s.invoice_prefix || 'INV'),
          receipt_prefix: String(s.receipt_prefix || 'FW'),
          logo_data_url: s.logo_data_url || null,
          business_stamp_data_url: s.business_stamp_data_url || null,
          authorized_signature_data_url: s.authorized_signature_data_url || null,
          version: Number(s.version || 1),
          updated_at: String(s.updated_at),
        }, now);
      }

      for (const u of this.db.prepare('SELECT * FROM users').all()) {
        this.queueOutbox('STAFF_ACCOUNT', String(u.id), {
          id: u.id,
          username: u.username,
          full_name: u.full_name,
          role: u.role,
          permissions_json: JSON.parse(String(u.permissions_json || '[]')),
          is_active: Number(u.is_active) === 1,
          last_login_at: u.last_login_at,
          version: Number(u.version || 1),
          updated_at: u.updated_at,
        }, now);
      }

      for (const c of this.db.prepare('SELECT * FROM categories').all()) {
        this.queueOutbox('CATEGORY', String(c.id), {
          id: c.id,
          name: c.name,
          name_si: c.name_si || '',
          parent_id: c.parent_id || null,
          icon: c.icon || 'Tag',
          color: c.color || '#172554',
          display_order: Number(c.display_order || 0),
          is_active: Number(c.is_active ?? 1) === 1,
          is_archived: Number(c.is_archived ?? 0) === 1,
          version: Number(c.version || 1),
          updated_at: c.updated_at || c.created_at,
        }, now);
      }

      for (const sup of this.db.prepare('SELECT * FROM suppliers').all()) {
        this.queueOutbox('SUPPLIER', String(sup.id), {
          id: sup.id,
          name: sup.name,
          phone: sup.phone || '',
          address: sup.address || '',
          email: sup.email || '',
          outstanding_balance_cents: Number(sup.outstanding_balance_cents || 0),
          notes: sup.notes || '',
          is_active: Number(sup.is_active) === 1,
          version: Number(sup.version || 1),
          updated_at: sup.updated_at,
        }, now);
      }

      for (const cu of this.db.prepare('SELECT * FROM customers').all()) {
        this.queueOutbox('CUSTOMER', String(cu.id), {
          id: cu.id,
          name: cu.name,
          phone: cu.phone || '',
          address: cu.address || '',
          email: cu.email || '',
          notes: cu.notes || '',
          credit_limit_cents: Number(cu.credit_limit_cents || 0),
          credit_period_days: Number(cu.credit_period_days || 30),
          outstanding_balance_cents: Number(cu.outstanding_balance_cents || 0),
          is_active: Number(cu.is_active) === 1,
          version: Number(cu.version || 1),
          updated_at: cu.updated_at,
        }, now);
      }

      const products = this.db
        .prepare('SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id')
        .all();
      for (const p of products) {
        this.queueOutbox('PRODUCT', String(p.id), {
          id: p.id,
          name: p.name,
          nameSi: p.name_si || '',
          sku: p.sku,
          barcode: p.barcode || '',
          categoryId: p.category_id || null,
          categoryName: p.category_name || null,
          supplierId: p.supplier_id || null,
          purchasePriceCents: Number(p.purchase_price_cents),
          retailPriceCents: Number(p.retail_price_cents),
          wholesalePriceCents: p.wholesale_price_cents !== null ? Number(p.wholesale_price_cents) : null,
          stockQty: Number(p.stock_qty),
          minStockLevel: Number(p.min_stock_level),
          unitOfMeasure: p.unit_of_measure || 'pcs',
          size: p.size || '',
          colour: p.colour || '',
          variantGroup: p.variant_group || '',
          isFrequentlySold: Number(p.is_frequently_sold) === 1,
          isActive: Number(p.is_active) === 1,
          version: Number(p.version || 1),
          updatedAt: p.updated_at,
        }, now);
      }

      for (const sale of this.db.prepare('SELECT * FROM sales').all()) {
        const items = this.db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(sale.id);
        this.queueOutbox('SALE', String(sale.id), {
          id: sale.id,
          billNumber: sale.bill_number,
          invoiceNumber: sale.invoice_number,
          status: sale.status,
          paymentStatus: sale.payment_status,
          paymentMethod: sale.payment_method,
          counterNumber: sale.counter_number,
          cashierId: sale.cashier_id,
          cashierName: sale.cashier_name,
          customerId: sale.customer_id,
          customerName: sale.customer_name,
          customerPhone: sale.customer_phone,
          customerAddress: sale.customer_address,
          subtotalCents: Number(sale.subtotal_cents),
          itemDiscountCents: Number(sale.item_discount_cents),
          billDiscountCents: Number(sale.bill_discount_cents),
          totalDiscountCents: Number(sale.total_discount_cents),
          taxAmountCents: Number(sale.tax_amount_cents),
          grandTotalCents: Number(sale.grand_total_cents),
          paidAmountCents: Number(sale.paid_amount_cents),
          outstandingCents: Number(sale.outstanding_cents),
          cashReceivedCents: Number(sale.cash_received_cents || 0),
          changeGivenCents: Number(sale.change_given_cents || 0),
          totalCostCents: Number(sale.total_cost_cents),
          grossProfitCents: Number(sale.gross_profit_cents),
          dueDate: sale.due_date || null,
          notes: sale.notes || null,
          items,
          deviceId: cfg.deviceId,
          createdAt: sale.created_at,
        }, now);
      }

      for (const ex of this.db.prepare('SELECT * FROM expenses').all()) {
        this.queueOutbox('EXPENSE', String(ex.id), {
          id: ex.id,
          category: ex.category,
          description: ex.description,
          amount_cents: Number(ex.amount_cents),
          payment_method: ex.payment_method,
          recorded_by: ex.recorded_by,
          expense_date: ex.expense_date,
          created_at: ex.created_at,
        }, now);
      }

      for (const b of this.db.prepare('SELECT * FROM backup_records').all()) {
        this.queueOutbox('BACKUP_RECORD', String(b.id), {
          id: b.id,
          file_path: b.file_path,
          size_bytes: Number(b.size_bytes),
          trigger_type: b.trigger_type,
          status: b.status,
          created_by: b.created_by,
          created_at: b.created_at,
        }, now);
      }

      this.saveMeta('backfilled_v1', now);
      this.saveMeta('backfilled_v2', now);
      }

      if (!doneV11) {
        for (const srv of this.db.prepare('SELECT * FROM services').all()) {
          this.queueOutbox('SERVICE', String(srv.id), {
            id: srv.id,
            name: srv.name,
            name_si: srv.name_si || '',
            code: srv.code,
            category: srv.category || 'Printing',
            pricing_unit: srv.pricing_unit,
            default_price_cents: Number(srv.default_price_cents || 0),
            cost_estimate_cents: Number(srv.cost_estimate_cents || 0),
            material_product_id: srv.material_product_id || null,
            material_qty_per_unit: Number(srv.material_qty_per_unit || 0),
            is_active: Number(srv.is_active) === 1,
            version: Number(srv.version || 1),
            updated_at: String(srv.updated_at),
          }, now);
        }

        for (const sh of this.db.prepare('SELECT * FROM cashier_shifts').all()) {
          this.queueOutbox('CASH_SHIFT', String(sh.id), {
            id: sh.id,
            user_id: sh.user_id,
            user_name: sh.user_name,
            counter_number: sh.counter_number,
            status: sh.status,
            opening_cash_cents: Number(sh.opening_cash_cents || 0),
            expected_cash_cents: Number(sh.expected_cash_cents || 0),
            actual_cash_cents: sh.actual_cash_cents !== null ? Number(sh.actual_cash_cents) : null,
            variance_cents: sh.variance_cents !== null ? Number(sh.variance_cents) : null,
            notes: sh.notes || '',
            opened_at: sh.opened_at,
            closed_at: sh.closed_at || null,
            version: Number(sh.version || 1),
            updated_at: String(sh.updated_at || sh.closed_at || sh.opened_at),
          }, now);
        }

        for (const cm of this.db.prepare('SELECT * FROM cash_movements').all()) {
          this.queueOutbox('CASH_MOVEMENT', String(cm.id), {
            id: cm.id,
            shift_id: cm.shift_id,
            type: cm.type,
            amount_cents: Number(cm.amount_cents || 0),
            reason: cm.reason || '',
            recorded_by: cm.recorded_by,
            created_at: cm.created_at,
          }, now);
        }

        this.saveMeta('backfilled_v11_ops', now);
      }
    });
  }

  getStatus(): SyncStatusSnapshot {
    const cfg = this.getCloudConfig();
    const pending = Number(
      this.db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status IN ('PENDING','IN_FLIGHT')").get()?.c ?? 0
    );
    const failed = Number(this.db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status = 'FAILED'").get()?.c ?? 0);
    const conflicts = Number(
      this.db.prepare("SELECT COUNT(*) as c FROM sync_conflicts WHERE resolution_status = 'OPEN'").get()?.c ?? 0
    );
    const lastSyncRow = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'last_sync_at'").get();
    return {
      enabled: cfg.enabled,
      configured: Boolean(cfg.url && cfg.anonKey),
      isOnline: this.lastError === null,
      isSyncing: this.isSyncing,
      realtimeConnected: this.realtimeConnected,
      pendingCount: pending,
      failedCount: failed,
      conflictCount: conflicts,
      lastSyncAt: lastSyncRow ? String(lastSyncRow.value) : null,
      lastError: this.lastError,
      cloudAuthenticated: Boolean(this.accessToken),
    };
  }

  listConflicts(): SyncConflictRecord[] {
    const rows = this.db.prepare('SELECT * FROM sync_conflicts ORDER BY detected_at DESC LIMIT 100').all();
    return rows.map((r) => ({
      id: String(r.id),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      entityLabel: String(r.entity_label),
      localVersion: Number(r.local_version),
      remoteVersion: Number(r.remote_version),
      localPayload: JSON.parse(String(r.local_payload_json || '{}')),
      remotePayload: JSON.parse(String(r.remote_payload_json || '{}')),
      resolutionStatus: String(r.resolution_status) as SyncConflictRecord['resolutionStatus'],
      resolvedBy: r.resolved_by ? String(r.resolved_by) : null,
      detectedAt: String(r.detected_at),
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
    }));
  }

  resolveConflict(conflictId: string, choice: 'RESOLVED_LOCAL' | 'RESOLVED_REMOTE', actorName: string): void {
    const row = this.db.prepare('SELECT * FROM sync_conflicts WHERE id = ?').get(conflictId);
    if (!row) throw new Error('Conflict record not found.');
    const now = new Date().toISOString();
    const entityType = String(row.entity_type);
    const entityId = String(row.entity_id);
    const localVer = Number(row.local_version || 1);
    const remoteVer = Number(row.remote_version || 1);
    const nextVer = Math.max(localVer, remoteVer) + 1;
    const remotePayload = JSON.parse(String(row.remote_payload_json || '{}')) as Record<string, unknown>;

    this.db.transaction(() => {
      if (choice === 'RESOLVED_REMOTE') {
        this.db
          .prepare("UPDATE sync_outbox SET status = 'SYNCED', synced_at = ?, last_error = 'Resolved in favor of Web Admin' WHERE entity_id = ? AND status IN ('PENDING','FAILED')")
          .run(now, entityId);
        if (entityType === 'PRODUCT') {
          this.applyRemoteProductUnchecked(remotePayload, remoteVer, false);
        } else if (entityType === 'CATEGORY') {
          this.applyRemoteCategoryUnchecked(remotePayload, remoteVer);
        }
      } else {
        if (entityType === 'PRODUCT') {
          this.db.prepare('UPDATE products SET version = ?, updated_at = ? WHERE id = ?').run(nextVer, now, entityId);
          const p = this.db.prepare('SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?').get(entityId);
          if (p) {
            this.queueOutbox('PRODUCT', entityId, {
              id: p.id, name: p.name, nameSi: p.name_si || '', sku: p.sku, barcode: p.barcode || '',
              categoryId: p.category_id || null, categoryName: p.category_name || null, supplierId: p.supplier_id || null,
              purchasePriceCents: Number(p.purchase_price_cents), retailPriceCents: Number(p.retail_price_cents),
              wholesalePriceCents: p.wholesale_price_cents !== null ? Number(p.wholesale_price_cents) : null,
              stockQty: Number(p.stock_qty), minStockLevel: Number(p.min_stock_level),
              unitOfMeasure: p.unit_of_measure || 'pcs', size: p.size || '', colour: p.colour || '',
              variantGroup: p.variant_group || '', isFrequentlySold: Number(p.is_frequently_sold) === 1,
              isActive: Number(p.is_active) === 1, version: nextVer, updatedAt: now,
            }, now);
          }
        } else if (entityType === 'CATEGORY') {
          this.db.prepare('UPDATE categories SET version = ?, updated_at = ? WHERE id = ?').run(nextVer, now, entityId);
          const c = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(entityId);
          if (c) {
            this.queueOutbox('CATEGORY', entityId, {
              id: c.id, name: c.name, name_si: c.name_si || '', parent_id: c.parent_id || null,
              icon: c.icon || 'Tag', color: c.color || '#172554', display_order: Number(c.display_order || 0),
              is_active: Number(c.is_active) === 1, is_archived: Number(c.is_archived) === 1, version: nextVer, updated_at: now,
            }, now);
          }
        }
      }

      this.db
        .prepare('UPDATE sync_conflicts SET resolution_status = ?, resolved_by = ?, resolved_at = ? WHERE id = ?')
        .run(choice, actorName, now, conflictId);

      this.queueOutbox('CONFLICT', conflictId, {
        id: conflictId,
        entity_type: entityType,
        entity_id: entityId,
        entity_label: row.entity_label,
        local_version: localVer,
        remote_version: remoteVer,
        local_payload_json: JSON.parse(String(row.local_payload_json || '{}')),
        remote_payload_json: remotePayload,
        resolution_status: choice,
        resolved_by: actorName,
        detected_at: row.detected_at,
        resolved_at: now,
      }, now);
    });

    this.scheduleImmediateSync(100);
    this.hooks.onDataUpdated?.([entityType]);
  }

  async syncNow(): Promise<SyncStatusSnapshot> {
    const cfg = this.getCloudConfig();
    if (this.isSyncing) {
      this.syncRequested = true; // Something changed mid-cycle: run once more as soon as this one ends
      return this.getStatus();
    }
    if (this.stopped || !cfg.enabled || !cfg.url || !cfg.anonKey || !this.accessToken) {
      return this.getStatus();
    }

    this.isSyncing = true;
    this.pullErrors = [];
    this.hooks.onStatusChanged?.(this.getStatus());

    try {
      await this.ensureFreshToken(cfg.url, cfg.anonKey);
      this.enqueueInitialBackfill();

      // 1. Pull remote Web Admin / Web POS changes BEFORE pushing metadata
      const changedEntities = await this.pullRemoteChanges(cfg.url, cfg.anonKey);

      if (changedEntities.length > 0) this.hooks.onDataUpdated?.(changedEntities);

      // 2. Push pending local outbox items idempotently. One refused record must not hold back the rest.
      const pushErrors = await this.pushOutbox(cfg.url, cfg.anonKey);

      // 3. Process pending remote print jobs if a printer hook is attached
      await this.processPendingRemotePrintJobs(cfg.url, cfg.anonKey, cfg.deviceId);

      // 4. Device heartbeat & sync status metrics
      const lastBak = this.db
        .prepare("SELECT created_at FROM backup_records WHERE status = 'SUCCESS' ORDER BY created_at DESC LIMIT 1")
        .get();
      const remainingPending = Number(
        this.db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status IN ('PENDING','FAILED')").get()?.c ?? 0
      );
      const openConflicts = Number(
        this.db.prepare("SELECT COUNT(*) as c FROM sync_conflicts WHERE resolution_status = 'OPEN'").get()?.c ?? 0
      );

      await this.upsertSupabaseTable(cfg.url, cfg.anonKey, 'shop_devices', {
        id: cfg.deviceId,
        name: os.hostname(),
        counter_number: cfg.counterNumber,
        app_version: this.appVersion,
        is_online: true,
        last_seen_at: new Date().toISOString(),
        last_sync_at: new Date().toISOString(),
        last_backup_at: lastBak ? String(lastBak.created_at) : null,
        pending_sync_count: remainingPending,
        conflict_count: openConflicts,
        ...this.updateTelemetry,
      });

      this.saveMeta('last_sync_at', new Date().toISOString());
      this.lastError = [...pushErrors, ...this.pullErrors][0] ?? null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.isSyncing = false;
      if (!this.stopped) this.hooks.onStatusChanged?.(this.getStatus());
      if (this.syncRequested) {
        this.syncRequested = false;
        this.scheduleImmediateSync(100);
      }
    }

    return this.getStatus();
  }

  private async pushOutbox(url: string, anonKey: string): Promise<string[]> {
    const errors: string[] = [];
    const tried = new Set<string>();
    for (let batch = 0; batch < MAX_PUSH_BATCHES && !this.stopped; batch++) {
      const rows = this.db
        .prepare(
          `SELECT rowid AS seq, * FROM sync_outbox
           WHERE status IN ('PENDING', 'FAILED')
           AND (next_retry_at IS NULL OR next_retry_at <= ?)
           ORDER BY created_at ASC, rowid ASC LIMIT ?`
        )
        .all(new Date().toISOString(), PUSH_BATCH_SIZE + tried.size)
        .filter((r) => !tried.has(String(r.id)));
      if (rows.length === 0) break;

      for (const row of rows) {
        const outboxId = String(row.id);
        tried.add(outboxId);
        const entityType = String(row.entity_type);
        const payload = JSON.parse(String(row.payload_json)) as Record<string, unknown>;
        if (this.isBlockedByEarlierRow(row, entityType, payload)) continue;
        try {
          await this.pushEntity(url, anonKey, entityType, payload, row.idempotency_key ? String(row.idempotency_key) : outboxId);
          this.db
            .prepare("UPDATE sync_outbox SET status = 'SYNCED', synced_at = ?, last_error = NULL WHERE id = ?")
            .run(new Date().toISOString(), outboxId);
          this.markLocalSyncedVersion(entityType, String(row.entity_id), Number(payload.version ?? row.version ?? 1));
        } catch (err) {
          // Offline or signed out is not the record's fault: keep it PENDING without a growing delay.
          if (err instanceof CloudUnavailableError) throw err;
          const attempts = Number(row.attempts) + 1;
          const backoffMs = Math.min(3600_000, Math.pow(2, attempts) * 4000);
          const msg = err instanceof Error ? err.message : String(err);
          this.db
            .prepare("UPDATE sync_outbox SET status = 'FAILED', attempts = ?, next_retry_at = ?, last_error = ? WHERE id = ?")
            .run(attempts, new Date(Date.now() + backoffMs).toISOString(), msg, outboxId);
          const label = payload.name ? ` "${String(payload.name)}"` : '';
          errors.push(
            /numeric field overflow/i.test(msg)
              ? `${entityType}${label}: the stock quantity is too large (was a barcode typed there?). Correct it and it will upload.`
              : `${entityType}${label}: ${msg}`
          );
        }
      }
    }
    return errors;
  }

  /** Keeps order per record: an old failed copy must not land after a newer one, nor a movement before its product. */
  private isBlockedByEarlierRow(row: Record<string, unknown>, entityType: string, payload: Record<string, unknown>): boolean {
    const waitsFor: Array<[string, string]> = [[entityType, String(row.entity_id)]];
    if (entityType === 'STOCK_MOVEMENT') waitsFor.push(['PRODUCT', String(payload.productId)]);
    if (entityType === 'SALE_PAYMENT_UPDATE') waitsFor.push(['SALE', String(payload.id)]);
    if (entityType === 'SALE') waitsFor.push(['SALE_PAYMENT_UPDATE', String(payload.id)]);
    if (entityType === 'CASH_MOVEMENT') waitsFor.push(['CASH_SHIFT', String(payload.shift_id)]);
    return waitsFor.some(([type, id]) =>
      Boolean(
        this.db
          .prepare(
            `SELECT 1 FROM sync_outbox WHERE entity_type = ? AND entity_id = ? AND status IN ('PENDING','FAILED')
             AND (created_at < ? OR (created_at = ? AND rowid < ?)) LIMIT 1`
          )
          .get(type, id, row.created_at, row.created_at, row.seq)
      )
    );
  }

  /** Totals copied from the cloud already contain everything up to this moment; older deltas must not be applied again. */
  private rememberSnapshot(entityType: string, id: string, at: unknown): void {
    this.saveMeta(`snapshot_${entityType}_${id}`, String(at || new Date().toISOString()));
  }

  private isInSnapshot(entityType: string, id: string, at: string): boolean {
    const snap = this.db.prepare('SELECT value FROM sync_metadata WHERE key = ?').get(`snapshot_${entityType}_${id}`);
    return Boolean(snap) && new Date(at).getTime() <= new Date(String(snap!.value)).getTime();
  }

  // =========================================================================
  // Bidirectional Incremental Reconciliation (Testable offline with SQLite)
  // =========================================================================

  reconcileRemoteCategory(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    const remoteVer = Number(r.version || 1);
    const remoteUpdated = String(r.updated_at || new Date().toISOString());
    const local = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!local) {
      this.applyRemoteCategoryUnchecked(r, remoteVer);
      return true;
    }
    const localVer = Number(local.version || 1);
    const syncedVer = Number(local.last_synced_version || 0);
    const hasPending = Boolean(this.db.prepare("SELECT id FROM sync_outbox WHERE entity_type = 'CATEGORY' AND entity_id = ? AND status IN ('PENDING','FAILED') LIMIT 1").get(id));

    if (!hasPending && localVer <= syncedVer && (remoteVer > syncedVer || new Date(remoteUpdated).getTime() > new Date(String(local.updated_at || local.created_at)).getTime())) {
      this.applyRemoteCategoryUnchecked(r, remoteVer);
      return true;
    }
    if ((hasPending || localVer > syncedVer) && remoteVer > syncedVer) {
      const differs = String(local.name) !== String(r.name) || String(local.name_si || '') !== String(r.name_si || '') || Number(local.is_archived) !== (r.is_archived ? 1 : 0);
      if (differs) {
        this.recordConflict('CATEGORY', id, String(r.name || local.name), localVer, remoteVer, {
          name: local.name, name_si: local.name_si, parent_id: local.parent_id, is_archived: Number(local.is_archived) === 1, color: local.color,
        }, r);
      }
    }
    return false;
  }

  private applyRemoteCategoryUnchecked(r: Record<string, unknown>, remoteVer: number): void {
    const now = String(r.updated_at || new Date().toISOString());
    this.db
      .prepare(
        `INSERT INTO categories (id, name, name_si, parent_id, icon, color, display_order, is_active, is_archived, version, last_synced_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, name_si = excluded.name_si, parent_id = excluded.parent_id,
           icon = excluded.icon, color = excluded.color, display_order = excluded.display_order,
           is_active = excluded.is_active, is_archived = excluded.is_archived,
           version = excluded.version, last_synced_version = excluded.last_synced_version, updated_at = excluded.updated_at`
      )
      .run(
        String(r.id), String(r.name), String(r.name_si || ''), r.parent_id ? String(r.parent_id) : null,
        String(r.icon || 'Tag'), String(r.color || '#172554'), Number(r.display_order || 0),
        r.is_active === false ? 0 : 1, r.is_archived ? 1 : 0, remoteVer, remoteVer, now, now
      );
  }

  reconcileRemoteSupplier(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    const remoteVer = Number(r.version || 1);
    const remoteUpdated = String(r.updated_at || new Date().toISOString());
    const local = this.db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
    if (!local || (Number(local.version || 1) <= Number(local.last_synced_version || 0) && new Date(remoteUpdated).getTime() > new Date(String(local.updated_at)).getTime())) {
      this.db
        .prepare(
          `INSERT INTO suppliers (id, name, phone, address, email, outstanding_balance_cents, notes, is_active, version, last_synced_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name, phone = excluded.phone, address = excluded.address, email = excluded.email,
             notes = excluded.notes, is_active = excluded.is_active, version = excluded.version,
             last_synced_version = excluded.last_synced_version, updated_at = excluded.updated_at`
        )
        .run(
          id, String(r.name), String(r.phone || ''), String(r.address || ''), String(r.email || ''),
          Number(r.outstanding_balance_cents || 0), String(r.notes || ''), r.is_active === false ? 0 : 1,
          remoteVer, remoteVer, remoteUpdated, remoteUpdated
        );
      return true;
    }
    return false;
  }

  reconcileRemoteProduct(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    const remoteVer = Number(r.version || 1);
    const remoteUpdated = String(r.updated_at || new Date().toISOString());
    const local = this.db.prepare('SELECT * FROM products WHERE id = ?').get(id);

    if (!local) {
      this.applyRemoteProductUnchecked(r, remoteVer, true);
      this.rememberSnapshot('PRODUCT', id, remoteUpdated);
      return true;
    }

    const localVer = Number(local.version || 1);
    const syncedVer = Number(local.last_synced_version || 0);
    const hasPendingMeta = Boolean(
      this.db.prepare("SELECT id FROM sync_outbox WHERE entity_type = 'PRODUCT' AND entity_id = ? AND status IN ('PENDING','FAILED') LIMIT 1").get(id)
    );

    if (!hasPendingMeta && localVer <= syncedVer && (remoteVer > syncedVer || new Date(remoteUpdated).getTime() > new Date(String(local.updated_at)).getTime())) {
      this.applyRemoteProductUnchecked(r, remoteVer, false);
      return true;
    }

    // Concurrent edit detection (both platforms edited metadata since last sync)
    if ((hasPendingMeta || localVer > syncedVer) && remoteVer > syncedVer && ![DEFAULT_DEVICE_ID, 'desktop'].includes(String(r.last_modified_by || ''))) {
      const differs =
        String(local.name) !== String(r.name) ||
        Number(local.retail_price_cents) !== Number(r.retail_price_cents) ||
        Number(local.purchase_price_cents) !== Number(r.purchase_price_cents) ||
        String(local.category_id || '') !== String(r.category_id || '') ||
        String(local.barcode || '') !== String(r.barcode || '');
      if (differs) {
        this.recordConflict('PRODUCT', id, String(local.name || r.name), localVer, remoteVer, {
          name: local.name,
          name_si: local.name_si,
          sku: local.sku,
          barcode: local.barcode,
          category_id: local.category_id,
          purchase_price_cents: Number(local.purchase_price_cents),
          retail_price_cents: Number(local.retail_price_cents),
          wholesale_price_cents: local.wholesale_price_cents,
          min_stock_level: Number(local.min_stock_level),
          is_active: Number(local.is_active) === 1,
        }, r);
      }
    }
    return false;
  }

  private applyRemoteProductUnchecked(r: Record<string, unknown>, remoteVer: number, includeOpeningStock: boolean): void {
    const now = String(r.updated_at || new Date().toISOString());
    let categoryId = r.category_id ? String(r.category_id) : null;
    if (!categoryId && r.category_name) {
      const cat = this.db.prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?)').get(String(r.category_name));
      if (cat) categoryId = String(cat.id);
    }

    if (includeOpeningStock) {
      this.db
        .prepare(
          `INSERT INTO products (
            id, name, name_si, sku, barcode, category_id, supplier_id,
            purchase_price_cents, retail_price_cents, wholesale_price_cents,
            stock_qty, min_stock_level, unit_of_measure, size, colour, variant_group,
            thumbnail_hash, thumbnail_url,
            is_frequently_sold, is_active, version, last_synced_version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(r.id), String(r.name), String(r.name_si || ''), String(r.sku),
          r.barcode ? String(r.barcode) : null, categoryId, r.supplier_id ? String(r.supplier_id) : null,
          Number(r.purchase_price_cents || 0), Number(r.retail_price_cents || 0),
          r.wholesale_price_cents !== null && r.wholesale_price_cents !== undefined ? Number(r.wholesale_price_cents) : null,
          Number(r.stock_qty || 0), Number(r.min_stock_level ?? 5), String(r.unit_of_measure || 'pcs'),
          String(r.size || ''), String(r.colour || ''), String(r.variant_group || ''),
          r.thumbnail_hash ? String(r.thumbnail_hash) : null, r.thumbnail_url ? String(r.thumbnail_url) : null,
          r.is_frequently_sold ? 1 : 0, r.is_active === false ? 0 : 1,
          remoteVer, remoteVer, now, now
        );
    } else {
      // Preserve local stock_qty — stock changes arrive via incremental stock_movements_sync!
      this.db
        .prepare(
          `UPDATE products SET
            name = ?, name_si = ?, sku = ?, barcode = ?, category_id = ?, supplier_id = ?,
            purchase_price_cents = ?, retail_price_cents = ?, wholesale_price_cents = ?,
            min_stock_level = ?, unit_of_measure = ?, size = ?, colour = ?, variant_group = ?,
            thumbnail_hash = COALESCE(?, thumbnail_hash), thumbnail_url = COALESCE(?, thumbnail_url),
            is_frequently_sold = ?, is_active = ?, version = ?, last_synced_version = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          String(r.name), String(r.name_si || ''), String(r.sku),
          r.barcode ? String(r.barcode) : null, categoryId, r.supplier_id ? String(r.supplier_id) : null,
          Number(r.purchase_price_cents || 0), Number(r.retail_price_cents || 0),
          r.wholesale_price_cents !== null && r.wholesale_price_cents !== undefined ? Number(r.wholesale_price_cents) : null,
          Number(r.min_stock_level ?? 5), String(r.unit_of_measure || 'pcs'),
          String(r.size || ''), String(r.colour || ''), String(r.variant_group || ''),
          r.thumbnail_hash ? String(r.thumbnail_hash) : null, r.thumbnail_url ? String(r.thumbnail_url) : null,
          r.is_frequently_sold ? 1 : 0, r.is_active === false ? 0 : 1,
          remoteVer, remoteVer, now, String(r.id)
        );
    }
  }

  reconcileRemoteCustomer(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    const remoteVer = Number(r.version || 1);
    const remoteUpdated = String(r.updated_at || new Date().toISOString());
    const local = this.db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!local) {
      this.db
        .prepare(
          `INSERT INTO customers (id, name, phone, address, email, credit_limit_cents, credit_period_days, outstanding_balance_cents, notes, is_active, version, last_synced_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id, String(r.name), String(r.phone || ''), String(r.address || ''), String(r.email || ''),
          Number(r.credit_limit_cents || 0), Number(r.credit_period_days || 30), Number(r.outstanding_balance_cents || 0),
          String(r.notes || ''), r.is_active === false ? 0 : 1, remoteVer, remoteVer, remoteUpdated, remoteUpdated
        );
      return true;
    }

    const hasPending = Boolean(
      this.db.prepare("SELECT id FROM sync_outbox WHERE entity_type IN ('CUSTOMER','CUSTOMER_PAYMENT','SALE') AND status IN ('PENDING','FAILED') LIMIT 1").get()
    );
    if (!hasPending && (remoteVer > Number(local.last_synced_version || 0) || new Date(remoteUpdated).getTime() > new Date(String(local.updated_at)).getTime())) {
      this.db
        .prepare(
          `UPDATE customers SET name = ?, phone = ?, address = ?, email = ?, credit_limit_cents = ?, credit_period_days = ?, notes = ?, is_active = ?, version = ?, last_synced_version = ?, updated_at = ? WHERE id = ?`
        )
        .run(
          String(r.name), String(r.phone || ''), String(r.address || ''), String(r.email || ''),
          Number(r.credit_limit_cents || 0), Number(r.credit_period_days || 30), String(r.notes || ''),
          r.is_active === false ? 0 : 1, remoteVer, remoteVer, remoteUpdated, id
        );
      return true;
    }
    return false;
  }

  reconcileRemoteStockMovement(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    if (this.db.prepare('SELECT id FROM stock_movements WHERE id = ?').get(id)) {
      return false;
    }
    const productId = String(r.product_id);
    const prod = this.db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    if (!prod) return false;

    const delta = Number(r.qty_change || 0);
    const now = String(r.created_at || new Date().toISOString());
    const counted = this.isInSnapshot('PRODUCT', productId, now); // Keep the history row, leave the stock alone
    const prev = counted ? Number(r.previous_qty ?? prod.stock_qty) : Number(prod.stock_qty);
    const next = counted ? Number(r.new_qty ?? prod.stock_qty) : prev + delta;

    this.db.transaction(() => {
      if (!counted) {
        this.db.prepare('UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?').run(Math.max(0, next), now, productId);
      }
      this.db
        .prepare(
          `INSERT INTO stock_movements (
            id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
            reference_id, reason, approval_status, performed_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?)`
        )
        .run(
          id, productId, String(r.movement_type || 'ADJUSTMENT_ADD'), delta, prev, Math.max(0, next),
          Number(r.unit_cost_cents || prod.purchase_price_cents || 0),
          r.reference_id ? String(r.reference_id) : null, String(r.reason || 'Remote adjustment'),
          String(r.performed_by || 'Web Admin'), now
        );

      if (!counted && next < 0) {
        this.recordConflict('STOCK', productId, String(prod.name), Number(prod.version || 1), Number(prod.version || 1) + 1, {
          local_qty_before: prev,
        }, {
          movement_id: id, qty_change: delta, computed_qty: next, reason: r.reason,
        });
      }
    });
    return true;
  }

  reconcileRemoteSale(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    const existing = this.db.prepare('SELECT id, paid_amount_cents, outstanding_cents, status FROM sales WHERE id = ?').get(id);
    const items = Array.isArray(r.items_json) ? (r.items_json as Array<Record<string, unknown>>) : [];
    const createdAt = String(r.created_at || new Date().toISOString());

    if (!existing) {
      // Web POS / Web Admin created sale -> store in local SQLite cleanly
      let cashierId = String(r.cashier_id || '');
      const localUser = this.db.prepare('SELECT id FROM users WHERE id = ?').get(cashierId) ??
        this.db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1").get();
      if (localUser) cashierId = String(localUser.id);
      if (!cashierId) return false;

      let customerId = r.customer_id ? String(r.customer_id) : null;
      if (customerId && !this.db.prepare('SELECT id FROM customers WHERE id = ?').get(customerId)) {
        customerId = null;
      }

      this.db.transaction(() => {
        this.db
          .prepare(
            `INSERT INTO sales (
              id, bill_number, invoice_number, status, payment_status, payment_method, counter_number,
              cashier_id, cashier_name, customer_id, customer_name, customer_phone, customer_address,
              subtotal_cents, item_discount_cents, bill_discount_cents, total_discount_cents, tax_amount_cents,
              grand_total_cents, paid_amount_cents, outstanding_cents, cash_received_cents, change_given_cents,
              total_cost_cents, gross_profit_cents, due_date, notes, version, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id, String(r.bill_number), r.invoice_number ? String(r.invoice_number) : null,
            String(r.status || 'COMPLETED'), String(r.payment_status || 'PAID'), String(r.payment_method || 'CASH'),
            String(r.counter_number || 'Web POS'), cashierId, String(r.cashier_name || 'Web Admin'),
            customerId, r.customer_name ? String(r.customer_name) : null,
            r.customer_phone ? String(r.customer_phone) : null, r.customer_address ? String(r.customer_address) : null,
            Number(r.subtotal_cents || 0), Number(r.item_discount_cents || 0), Number(r.bill_discount_cents || 0),
            Number(r.total_discount_cents || 0), Number(r.tax_amount_cents || 0), Number(r.grand_total_cents || 0),
            Number(r.paid_amount_cents || 0), Number(r.outstanding_cents || 0),
            Number(r.cash_received_cents || r.paid_amount_cents || 0), Number(r.change_given_cents || 0),
            Number(r.total_cost_cents || 0), Number(r.gross_profit_cents || 0),
            r.due_date ? String(r.due_date) : null, r.notes ? String(r.notes) : null,
            Number(r.version || 1), createdAt
          );

        for (const it of items) {
          const itemId = String(it.id || crypto.randomUUID());
          const pid = it.productId || it.product_id ? String(it.productId || it.product_id) : null;
          const validPid = pid && this.db.prepare('SELECT id FROM products WHERE id = ?').get(pid) ? pid : null;
          this.db
            .prepare(
              `INSERT OR IGNORE INTO sale_items (
                id, sale_id, item_type, product_id, sku, barcode, name, name_si, qty,
                unit_price_cents, cost_price_cents, original_amount_cents, discount_type,
                discount_value, discount_cents, final_amount_cents
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              itemId, id, String(it.itemType || 'PRODUCT'), validPid, String(it.sku || ''), String(it.barcode || ''),
              String(it.name || 'Item'), String(it.nameSi || ''), Number(it.qty || it.quantity || 1),
              Number(it.unitPriceCents ?? it.unit_price_cents ?? 0), Number(it.costPriceCents ?? 0),
              Number(it.originalAmountCents ?? it.line_total_cents ?? 0), String(it.discountType || 'PERCENT'),
              Number(it.discountValue || 0), Number(it.discountCents || 0),
              Number(it.finalAmountCents ?? it.line_total_cents ?? 0)
            );
        }

        if (customerId && Number(r.outstanding_cents || 0) > 0) {
          this.db
            .prepare('UPDATE customers SET outstanding_balance_cents = outstanding_balance_cents + ?, updated_at = ? WHERE id = ?')
            .run(Number(r.outstanding_cents), createdAt, customerId);
        }
        this.rememberSnapshot('SALE', id, r.updated_at || createdAt);
      });
      return true;
    }

    // Reconcile status updates (e.g., RETURNED / PARTIALLY_RETURNED from Web)
    if (String(r.status) !== String(existing.status)) {
      this.db.prepare('UPDATE sales SET status = ? WHERE id = ?').run(String(r.status), id);
      return true;
    }
    return false;
  }

  reconcileRemoteCustomerPayment(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    if (this.db.prepare('SELECT id FROM customer_payments WHERE id = ?').get(id)) {
      return false;
    }
    const customerId = String(r.customer_id);
    const cust = this.db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
    if (!cust) return false;

    const amountCents = Number(r.amount_cents || 0);
    const prevBal = Number(cust.outstanding_balance_cents || 0);
    const applied = prevBal > 0 ? Math.min(amountCents, prevBal) : amountCents;
    const newBal = Math.max(0, prevBal - applied);
    const saleId = r.sale_id ? String(r.sale_id) : null;
    const createdAt = String(r.created_at || new Date().toISOString());

    this.db.transaction(() => {
      this.db.prepare('UPDATE customers SET outstanding_balance_cents = ?, updated_at = ? WHERE id = ?').run(newBal, createdAt, customerId);

      if (saleId && this.isInSnapshot('SALE', saleId, createdAt)) {
        // The sale arrived with this payment already included
      } else if (saleId && this.db.prepare('SELECT id FROM sales WHERE id = ?').get(saleId)) {
        const s = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId)!;
        const nextPaid = Math.min(Number(s.grand_total_cents), Number(s.paid_amount_cents) + applied);
        const nextOut = Math.max(0, Number(s.grand_total_cents) - nextPaid);
        const nextSt = nextOut === 0 ? 'PAID' : nextPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID';
        this.db.prepare('UPDATE sales SET paid_amount_cents = ?, outstanding_cents = ?, payment_status = ? WHERE id = ?').run(nextPaid, nextOut, nextSt, saleId);
      } else {
        let remaining = applied;
        const openSales = this.db.prepare('SELECT * FROM sales WHERE customer_id = ? AND outstanding_cents > 0 ORDER BY created_at ASC').all(customerId);
        for (const s of openSales) {
          if (remaining <= 0) break;
          if (this.isInSnapshot('SALE', String(s.id), createdAt)) continue;
          const out = Number(s.outstanding_cents);
          const alloc = Math.min(remaining, out);
          const nextPaid = Number(s.paid_amount_cents) + alloc;
          const nextOut = out - alloc;
          const nextSt = nextOut === 0 ? 'PAID' : nextPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID';
          this.db.prepare('UPDATE sales SET paid_amount_cents = ?, outstanding_cents = ?, payment_status = ? WHERE id = ?').run(nextPaid, nextOut, nextSt, s.id);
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
          id, String(r.receipt_number), customerId, saleId, applied, String(r.method || 'CASH'),
          r.reference ? String(r.reference) : null, prevBal, newBal,
          String(r.recorded_by || 'Web Admin'), r.notes ? String(r.notes) : null, createdAt
        );
    });
    return true;
  }

  reconcileRemoteReturn(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    if (this.db.prepare('SELECT id FROM returns WHERE id = ?').get(id)) return false;
    const saleId = String(r.sale_id);
    const sale = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
    if (!sale) return false;

    const refundCents = Number(r.refund_amount_cents || 0);
    const newStatus = refundCents >= Number(sale.grand_total_cents) ? 'RETURNED' : 'PARTIALLY_RETURNED';

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO returns (id, return_number, sale_id, refund_amount_cents, refund_method, reason, status, requested_by, approved_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id, String(r.return_number), saleId, refundCents, String(r.refund_method || 'CASH'),
          String(r.reason || 'Remote Return'), String(r.status || 'APPROVED'),
          String(r.requested_by || 'Web Admin'), String(r.approved_by || 'Web Admin'),
          String(r.created_at || new Date().toISOString())
        );

      this.db.prepare('UPDATE sales SET status = ? WHERE id = ?').run(newStatus, saleId);

      if (String(r.refund_method) === 'CREDIT_ADJUSTMENT' && sale.customer_id && refundCents > 0) {
        this.db
          .prepare('UPDATE customers SET outstanding_balance_cents = MAX(0, outstanding_balance_cents - ?) WHERE id = ?')
          .run(refundCents, sale.customer_id);
      }
    });
    return true;
  }

  reconcileRemoteExpense(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    if (this.db.prepare('SELECT id FROM expenses WHERE id = ?').get(id)) return false;
    this.db
      .prepare(
        'INSERT INTO expenses (id, category, description, amount_cents, payment_method, recorded_by, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        id, String(r.category), String(r.description), Number(r.amount_cents || 0),
        String(r.payment_method || 'CASH'), String(r.recorded_by || 'Web Admin'),
        String(r.expense_date), String(r.created_at || new Date().toISOString())
      );
    return true;
  }

  reconcileRemoteService(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    const remoteVer = Number(r.version || 1);
    const remoteUpdated = String(r.updated_at || new Date().toISOString());
    const local = this.db.prepare('SELECT * FROM services WHERE id = ?').get(id);
    if (
      !local ||
      (Number(local.version || 1) <= Number(local.last_synced_version || 0) &&
        new Date(remoteUpdated).getTime() > new Date(String(local.updated_at)).getTime())
    ) {
      this.db
        .prepare(
          `INSERT INTO services (
             id, name, name_si, code, category, pricing_unit, default_price_cents,
             cost_estimate_cents, material_product_id, material_qty_per_unit,
             is_active, version, last_synced_version, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name, name_si = excluded.name_si, code = excluded.code,
             category = excluded.category, pricing_unit = excluded.pricing_unit,
             default_price_cents = excluded.default_price_cents, cost_estimate_cents = excluded.cost_estimate_cents,
             material_product_id = excluded.material_product_id, material_qty_per_unit = excluded.material_qty_per_unit,
             is_active = excluded.is_active, version = excluded.version,
             last_synced_version = excluded.last_synced_version, updated_at = excluded.updated_at`
        )
        .run(
          id, String(r.name), String(r.name_si || ''), String(r.code), String(r.category || 'Printing'),
          String(r.pricing_unit || 'PAGE'), Number(r.default_price_cents || 0), Number(r.cost_estimate_cents || 0),
          r.material_product_id ? String(r.material_product_id) : null, Number(r.material_qty_per_unit || 0),
          r.is_active === false ? 0 : 1, remoteVer, remoteVer, remoteUpdated, remoteUpdated
        );
      return true;
    }
    return false;
  }

  reconcileRemoteCashShift(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    const remoteVer = Number(r.version || 1);
    const remoteUpdated = String(r.updated_at || r.closed_at || r.opened_at || new Date().toISOString());
    const local = this.db.prepare('SELECT * FROM cashier_shifts WHERE id = ?').get(id);
    const rawUserId = String(r.user_id || '');
    const userExists = this.db.prepare('SELECT id FROM users WHERE id = ?').get(rawUserId)
      ? rawUserId
      : String(this.db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' ORDER BY created_at ASC LIMIT 1").get()?.id || '');
    if (!userExists) return false;

    if (
      !local ||
      (Number(local.version || 1) <= Number(local.last_synced_version || 0) &&
        new Date(remoteUpdated).getTime() > new Date(String(local.updated_at || local.closed_at || local.opened_at)).getTime())
    ) {
      this.db
        .prepare(
          `INSERT INTO cashier_shifts (
             id, user_id, user_name, counter_number, status, opening_cash_cents,
             expected_cash_cents, actual_cash_cents, variance_cents, notes,
             opened_at, closed_at, version, last_synced_version, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             status = excluded.status, expected_cash_cents = excluded.expected_cash_cents,
             actual_cash_cents = excluded.actual_cash_cents, variance_cents = excluded.variance_cents,
             notes = excluded.notes, closed_at = excluded.closed_at,
             version = excluded.version, last_synced_version = excluded.last_synced_version, updated_at = excluded.updated_at`
        )
        .run(
          id, userExists, String(r.user_name || 'Web Admin'), String(r.counter_number || 'Counter 1'),
          String(r.status || 'OPEN'), Number(r.opening_cash_cents || 0), Number(r.expected_cash_cents || 0),
          r.actual_cash_cents !== null && r.actual_cash_cents !== undefined ? Number(r.actual_cash_cents) : null,
          r.variance_cents !== null && r.variance_cents !== undefined ? Number(r.variance_cents) : null,
          String(r.notes || ''), String(r.opened_at || remoteUpdated), r.closed_at ? String(r.closed_at) : null,
          remoteVer, remoteVer, remoteUpdated
        );
      return true;
    }
    return false;
  }

  reconcileRemoteCashMovement(r: Record<string, unknown>): boolean {
    const id = String(r.id);
    if (this.db.prepare('SELECT id FROM cash_movements WHERE id = ?').get(id)) return false;
    const shiftId = String(r.shift_id || '');
    if (!this.db.prepare('SELECT id FROM cashier_shifts WHERE id = ?').get(shiftId)) return false;
    this.db
      .prepare('INSERT INTO cash_movements (id, shift_id, type, amount_cents, reason, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(
        id, shiftId, String(r.type || 'CASH_IN'), Number(r.amount_cents || 0),
        String(r.reason || ''), String(r.recorded_by || 'Web Admin'), String(r.created_at || new Date().toISOString())
      );
    return true;
  }

  // =========================================================================
  // Remote Print Queue Worker & Realtime Channel
  // =========================================================================

  private async processPendingRemotePrintJobs(url: string, anonKey: string, deviceId: string): Promise<void> {
    if (!this.hooks.onRemotePrintJob) return;
    const res = await this.authFetch(
      `${url}/rest/v1/remote_print_jobs?status=eq.PENDING&order=created_at.asc&limit=10`,
      anonKey
    );
    if (!res.ok) return;
    const jobs = (await res.json()) as RemotePrintJobRow[];
    for (const job of jobs) {
      // Atomic Postgres claim prevents duplicate prints
      const claimRes = await this.authFetch(`${url}/rest/v1/rpc/claim_remote_print_job`, anonKey, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_job_id: job.id, p_device_id: deviceId }),
      });
      if (!claimRes.ok) continue;
      const claimed = (await claimRes.json()) as RemotePrintJobRow | null;
      if (!claimed || !claimed.id) continue;

      const printResult = await this.hooks.onRemotePrintJob(claimed);
      await this.authFetch(`${url}/rest/v1/remote_print_jobs?id=eq.${encodeURIComponent(claimed.id)}`, anonKey, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          status: printResult.success ? 'SUBMITTED' : 'FAILED',
          error_message: printResult.success ? null : (printResult.error || 'Windows printer error'),
          updated_at: new Date().toISOString(),
          completed_at: printResult.success ? new Date().toISOString() : null,
        }),
      });
    }
  }

  private async connectRealtime(): Promise<void> {
    const cfg = this.getCloudConfig();
    if (!cfg.enabled || !cfg.url || !cfg.anonKey || !this.accessToken) return;
    this.rtLastAttempt = Date.now();
    await this.disconnectRealtime();

    try {
      await this.ensureFreshToken(cfg.url, cfg.anonKey);
      this.rtClient = createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await this.rtClient.realtime.setAuth(this.accessToken);
      const trigger = () => this.scheduleImmediateSync(250);
      const client = this.rtClient;
      this.rtChannel = client
        .channel('desktop-bidirectional-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'categories_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'customers_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'suppliers_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_payments_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'returns_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_accounts_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'business_settings_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'services_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_shifts_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_movements_sync' }, trigger)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'remote_print_jobs' }, trigger)
        .subscribe((status) => {
          if (this.rtClient !== client) return; // A replaced connection must not change the current state
          // Changes made while the channel was down are not replayed, so catch up right away
          if (status === 'SUBSCRIBED') this.scheduleImmediateSync(100);
          this.realtimeConnected = status === 'SUBSCRIBED';
          this.hooks.onStatusChanged?.(this.getStatus());
        });
    } catch {
      this.realtimeConnected = false;
    }
  }

  private async disconnectRealtime(): Promise<void> {
    this.realtimeConnected = false;
    const client = this.rtClient;
    const channel = this.rtChannel;
    this.rtChannel = null;
    this.rtClient = null;
    if (channel && client) {
      await client.removeChannel(channel).catch(() => undefined);
      void client.realtime.disconnect();
    }
  }

  // =========================================================================
  // Incremental Pull & Outbox Push Helpers
  // =========================================================================

  private async pullRemoteChanges(url: string, anonKey: string): Promise<string[]> {
    const changed: string[] = [];

    const pullIncremental = async (
      table: string,
      tsCol: string,
      applyRow: (r: Record<string, unknown>) => boolean,
      entityLabel: string
    ) => {
      const cursorKey = `cursor_${table}`;
      const cursor = String(this.db.prepare('SELECT value FROM sync_metadata WHERE key = ?').get(cursorKey)?.value || '');
      const from = cursor && tsCol === 'created_at' ? new Date(new Date(cursor).getTime() - APPEND_OVERLAP_MS).toISOString() : cursor;
      const filter = from ? `&${tsCol}=gt.${encodeURIComponent(from)}` : '';
      let anyApplied = false;
      let maxTs = cursor;
      let firstBadTs = '';
      const isLater = (a: string, b: string) => !b || (new Date(a).getTime() - new Date(b).getTime() || (a > b ? 1 : -1)) > 0;

      for (let offset = 0; ; offset += PULL_PAGE_SIZE) {
        const res = await this.authFetch(
          `${url}/rest/v1/${table}?select=*&order=${tsCol}.asc,id.asc&limit=${PULL_PAGE_SIZE}&offset=${offset}${filter}`,
          anonKey
        );
        if (!res.ok) {
          this.pullErrors.push(`${table}: download failed (${res.status})`);
          return;
        }
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        for (const row of rows) {
          const ts = String(row[tsCol] || '');
          try {
            if (applyRow(row)) anyApplied = true;
          } catch (err) {
            this.pullErrors.push(`${table} ${String(row.id)}: ${err instanceof Error ? err.message : String(err)}`);
            firstBadTs ||= ts;
          }
          if (ts && isLater(ts, maxTs)) maxTs = ts;
        }
        if (rows.length < PULL_PAGE_SIZE) {
          // Never move past the server's own clock: a fast shop PC would otherwise hide the next web edits.
          const serverNow = new Date(res.headers.get('date') || Date.now()).toISOString();
          if (maxTs && isLater(maxTs, serverNow)) maxTs = serverNow;
          break;
        }
      }
      // Stay just before a row that could not be saved, so it is tried again
      if (firstBadTs) maxTs = new Date(new Date(firstBadTs).getTime() - 1).toISOString();
      if (maxTs && maxTs !== cursor) this.saveMeta(cursorKey, maxTs);
      if (anyApplied) changed.push(entityLabel);
    };

    // Staff permissions/status
    const staffRes = await this.authFetch(`${url}/rest/v1/staff_accounts_sync?select=id,role,permissions_json,is_active,version,updated_at`, anonKey);
    if (staffRes.ok) {
      const rows = (await staffRes.json()) as Array<Record<string, unknown>>;
      let staffChanged = false;
      for (const r of rows) {
        const local = this.db.prepare('SELECT updated_at, version, last_synced_version FROM users WHERE id = ?').get(String(r.id));
        if (local && new Date(String(r.updated_at)).getTime() > new Date(String(local.updated_at)).getTime()) {
          this.db
            .prepare('UPDATE users SET role = ?, permissions_json = ?, is_active = ?, version = ?, last_synced_version = ?, updated_at = ? WHERE id = ?')
            .run(
              String(r.role),
              JSON.stringify(r.permissions_json || []),
              r.is_active ? 1 : 0,
              Number(r.version || 1),
              Number(r.version || 1),
              String(r.updated_at),
              String(r.id)
            );
          staffChanged = true;
        }
      }
      if (staffChanged) changed.push('STAFF_ACCOUNT');
    }

    // Settings
    const setRes = await this.authFetch(`${url}/rest/v1/business_settings_sync?id=eq.default&select=*`, anonKey);
    if (setRes.ok) {
      const setRows = (await setRes.json()) as Array<Record<string, unknown>>;
      const remoteSet = setRows[0];
      const localSet = this.db.prepare("SELECT updated_at, version, last_synced_version FROM business_settings WHERE id = 'default'").get();
      if (
        remoteSet &&
        localSet &&
        new Date(String(remoteSet.updated_at)).getTime() > new Date(String(localSet.updated_at)).getTime()
      ) {
        this.db
          .prepare(
            `UPDATE business_settings SET
              business_name = COALESCE(?, business_name),
              business_category = COALESCE(?, business_category),
              address = COALESCE(?, address),
              phone = COALESCE(?, phone),
              whatsapp = COALESCE(?, whatsapp),
              cashier_max_discount_percent = ?, enable_credit_sales = ?, enable_split_payments = ?,
              receipt_footer_message = COALESCE(?, receipt_footer_message),
              return_policy_text = COALESCE(?, return_policy_text),
              invoice_terms_text = COALESCE(?, invoice_terms_text),
              default_paper_size = COALESCE(?, default_paper_size),
              auto_print_receipt = COALESCE(?, auto_print_receipt),
              silent_print_receipt = COALESCE(?, silent_print_receipt),
              print_receipt_logo = COALESCE(?, print_receipt_logo),
              receipt_copies = COALESCE(?, receipt_copies),
              tax_enabled = COALESCE(?, tax_enabled),
              tax_label = COALESCE(?, tax_label),
              tax_rate_percent = COALESCE(?, tax_rate_percent),
              tax_reg_number = COALESCE(?, tax_reg_number),
              invoice_prefix = COALESCE(?, invoice_prefix),
              receipt_prefix = COALESCE(?, receipt_prefix),
              logo_data_url = COALESCE(?, logo_data_url),
              business_stamp_data_url = COALESCE(?, business_stamp_data_url),
              authorized_signature_data_url = COALESCE(?, authorized_signature_data_url),
              counter_number = COALESCE(?, counter_number),
              default_receipt_printer = COALESCE(?, default_receipt_printer),
              default_a4_printer = COALESCE(?, default_a4_printer),
              default_label_printer = COALESCE(?, default_label_printer),
              open_cash_drawer_on_cash = COALESCE(?, open_cash_drawer_on_cash),
              auto_cut_receipt = COALESCE(?, auto_cut_receipt),
              backup_retention_daily = COALESCE(?, backup_retention_daily),
              backup_retention_weekly = COALESCE(?, backup_retention_weekly),
              backup_retention_monthly = COALESCE(?, backup_retention_monthly),
              storage_warning_threshold_percent = COALESCE(?, storage_warning_threshold_percent),
              version = ?, last_synced_version = ?, updated_at = ?
             WHERE id = 'default'`
          )
          .run(
            remoteSet.business_name ?? null,
            remoteSet.business_category ?? null,
            remoteSet.address ?? null,
            remoteSet.phone ?? null,
            remoteSet.whatsapp ?? null,
            Number(remoteSet.cashier_max_discount_percent ?? 5),
            remoteSet.enable_credit_sales ? 1 : 0,
            remoteSet.enable_split_payments ? 1 : 0,
            remoteSet.receipt_footer_message ?? null,
            remoteSet.return_policy_text ?? null,
            remoteSet.invoice_terms_text ?? null,
            remoteSet.default_paper_size ?? null,
            remoteSet.auto_print_receipt !== undefined ? (remoteSet.auto_print_receipt ? 1 : 0) : null,
            remoteSet.silent_print_receipt !== undefined ? (remoteSet.silent_print_receipt ? 1 : 0) : null,
            remoteSet.print_receipt_logo !== undefined ? (remoteSet.print_receipt_logo ? 1 : 0) : null,
            remoteSet.receipt_copies !== undefined ? Number(remoteSet.receipt_copies) : null,
            remoteSet.tax_enabled !== undefined ? (remoteSet.tax_enabled ? 1 : 0) : null,
            remoteSet.tax_label ?? null,
            remoteSet.tax_rate_percent !== undefined ? Number(remoteSet.tax_rate_percent) : null,
            remoteSet.tax_reg_number ?? null,
            remoteSet.invoice_prefix ?? null,
            remoteSet.receipt_prefix ?? null,
            remoteSet.logo_data_url ?? null,
            remoteSet.business_stamp_data_url ?? null,
            remoteSet.authorized_signature_data_url ?? null,
            remoteSet.counter_number ?? null,
            remoteSet.default_receipt_printer ?? null,
            remoteSet.default_a4_printer ?? null,
            remoteSet.default_label_printer ?? null,
            remoteSet.open_cash_drawer_on_cash !== undefined ? (remoteSet.open_cash_drawer_on_cash ? 1 : 0) : null,
            remoteSet.auto_cut_receipt !== undefined ? (remoteSet.auto_cut_receipt ? 1 : 0) : null,
            remoteSet.backup_retention_daily !== undefined ? Number(remoteSet.backup_retention_daily) : null,
            remoteSet.backup_retention_weekly !== undefined ? Number(remoteSet.backup_retention_weekly) : null,
            remoteSet.backup_retention_monthly !== undefined ? Number(remoteSet.backup_retention_monthly) : null,
            remoteSet.storage_warning_threshold_percent !== undefined ? Number(remoteSet.storage_warning_threshold_percent) : null,
            Number(remoteSet.version ?? 1),
            Number(remoteSet.version ?? 1),
            String(remoteSet.updated_at)
          );
        changed.push('SETTINGS');
      }
    }

    await pullIncremental('categories_sync', 'updated_at', (r) => this.reconcileRemoteCategory(r), 'CATEGORY');
    await pullIncremental('suppliers_sync', 'updated_at', (r) => this.reconcileRemoteSupplier(r), 'SUPPLIER');
    await pullIncremental('services_sync', 'updated_at', (r) => this.reconcileRemoteService(r), 'SERVICE');
    await pullIncremental('products_sync', 'updated_at', (r) => this.reconcileRemoteProduct(r), 'PRODUCT');
    const pulledCustomers: Array<Record<string, unknown>> = [];
    await pullIncremental('customers_sync', 'updated_at', (r) => {
      pulledCustomers.push(r);
      return this.reconcileRemoteCustomer(r);
    }, 'CUSTOMER');
    await pullIncremental('sales_sync', 'updated_at', (r) => this.reconcileRemoteSale(r), 'SALE');
    await pullIncremental('stock_movements_sync', 'created_at', (r) => this.reconcileRemoteStockMovement(r), 'STOCK_MOVEMENT');
    await pullIncremental('customer_payments_sync', 'created_at', (r) => this.reconcileRemoteCustomerPayment(r), 'CUSTOMER_PAYMENT');
    await pullIncremental('returns_sync', 'created_at', (r) => this.reconcileRemoteReturn(r), 'RETURN');
    await pullIncremental('expenses_sync', 'created_at', (r) => this.reconcileRemoteExpense(r), 'EXPENSE');
    await pullIncremental('cash_shifts_sync', 'updated_at', (r) => this.reconcileRemoteCashShift(r), 'CASH_SHIFT');
    await pullIncremental('cash_movements_sync', 'created_at', (r) => this.reconcileRemoteCashMovement(r), 'CASH_MOVEMENT');

    // The cloud updates a balance together with its sale, payment or return. Once nothing local is waiting, that total is right.
    const waiting = this.db
      .prepare("SELECT 1 FROM sync_outbox WHERE entity_type IN ('CUSTOMER','CUSTOMER_PAYMENT','SALE','RETURN') AND status IN ('PENDING','FAILED') LIMIT 1")
      .get();
    if (!waiting) {
      for (const c of pulledCustomers) {
        this.db
          .prepare('UPDATE customers SET outstanding_balance_cents = ? WHERE id = ?')
          .run(Number(c.outstanding_balance_cents || 0), String(c.id));
      }
    }

    return Array.from(new Set(changed));
  }

  private async pushEntity(
    url: string,
    anonKey: string,
    entityType: string,
    payload: Record<string, unknown>,
    idempotencyKey: string
  ): Promise<void> {
    switch (entityType) {
      case 'SALE':
        await this.upsertSupabaseTable(url, anonKey, 'sales_sync', {
          id: payload.id,
          bill_number: payload.billNumber,
          invoice_number: payload.invoiceNumber,
          status: payload.status,
          payment_status: payload.paymentStatus,
          payment_method: payload.paymentMethod,
          counter_number: payload.counterNumber,
          cashier_id: payload.cashierId,
          cashier_name: payload.cashierName,
          customer_id: payload.customerId ?? null,
          customer_name: payload.customerName,
          customer_phone: payload.customerPhone ?? null,
          customer_address: payload.customerAddress ?? null,
          subtotal_cents: payload.subtotalCents,
          item_discount_cents: payload.itemDiscountCents,
          bill_discount_cents: payload.billDiscountCents,
          total_discount_cents: payload.totalDiscountCents,
          tax_amount_cents: payload.taxAmountCents,
          grand_total_cents: payload.grandTotalCents,
          paid_amount_cents: payload.paidAmountCents,
          outstanding_cents: payload.outstandingCents,
          cash_received_cents: payload.cashReceivedCents ?? 0,
          change_given_cents: payload.changeGivenCents ?? 0,
          total_cost_cents: payload.totalCostCents,
          gross_profit_cents: payload.grossProfitCents,
          due_date: payload.dueDate ?? null,
          notes: payload.notes ?? null,
          items_json: payload.items,
          device_id: payload.deviceId || DEFAULT_DEVICE_ID,
          idempotency_key: String(payload.id || idempotencyKey),
          created_at: payload.createdAt,
          updated_at: new Date().toISOString(),
        });
        break;
      case 'SALE_PAYMENT_UPDATE':
        await this.patchSupabaseTable(url, anonKey, 'sales_sync', String(payload.id), {
          paid_amount_cents: payload.paid_amount_cents,
          outstanding_cents: payload.outstanding_cents,
          payment_status: payload.payment_status,
          version: payload.version,
          updated_at: payload.updated_at,
        });
        break;
      case 'PRODUCT': {
        const pid = String(payload.id);
        // Backfill and conflict payloads carry no photo fields: take them from the product so its photo is not cleared.
        const photo = payload.thumbnailHash === undefined
          ? this.db.prepare('SELECT thumbnail_data_url AS d, thumbnail_hash AS h, thumbnail_url AS u FROM products WHERE id = ?').get(pid)
          : { d: payload.thumbnailDataUrl, h: payload.thumbnailHash, u: payload.thumbnailUrl };
        let thumbnailHash = photo?.h ? String(photo.h) : null;
        let thumbnailUrl = photo?.u ? String(photo.u) : null;
        if (photo?.d && typeof photo.d === 'string') {
          const uploaded = await this.uploadThumbnailIfNeeded(url, anonKey, photo.d, thumbnailHash);
          if (uploaded) {
            thumbnailHash = uploaded.hash;
            thumbnailUrl = uploaded.publicUrl;
            this.db.prepare('UPDATE products SET thumbnail_hash = ?, thumbnail_url = ? WHERE id = ?').run(thumbnailHash, thumbnailUrl, pid);
          }
        }

        const checkRes = await this.authFetch(`${url}/rest/v1/products_sync?id=eq.${encodeURIComponent(pid)}&select=id`, anonKey);
        const existingRows = checkRes.ok ? ((await checkRes.json()) as Array<{ id: string }>) : [];
        const metaBody: Record<string, unknown> = {
          id: pid,
          name: payload.name,
          name_si: payload.nameSi || '',
          sku: payload.sku,
          barcode: payload.barcode || null,
          category_id: payload.categoryId ?? null,
          category_name: payload.categoryName || null,
          supplier_id: payload.supplierId ?? null,
          purchase_price_cents: payload.purchasePriceCents,
          retail_price_cents: payload.retailPriceCents,
          wholesale_price_cents: payload.wholesalePriceCents ?? null,
          min_stock_level: payload.minStockLevel,
          unit_of_measure: payload.unitOfMeasure || 'pcs',
          size: payload.size || '',
          colour: payload.colour || '',
          variant_group: payload.variantGroup || '',
          thumbnail_hash: thumbnailHash,
          thumbnail_url: thumbnailUrl,
          is_frequently_sold: Boolean(payload.isFrequentlySold),
          is_active: payload.isActive,
          version: Number(payload.version || 1),
          updated_at: payload.updatedAt,
          last_modified_by: DEFAULT_DEVICE_ID,
        };
        if (existingRows.length === 0) {
          await this.upsertSupabaseTable(url, anonKey, 'products_sync', { ...metaBody, stock_qty: payload.stockQty ?? 0 });
        } else {
          // Never overwrite stock_qty on existing product metadata updates
          await this.patchSupabaseTable(url, anonKey, 'products_sync', pid, metaBody);
        }
        break;
      }
      case 'STOCK_MOVEMENT': {
        const rpcRes = await this.authFetch(`${url}/rest/v1/rpc/apply_desktop_stock_movement`, anonKey, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_id: String(payload.id),
            p_product_id: String(payload.productId),
            p_movement_type: String(payload.movementType),
            p_qty_change: Number(payload.qtyChange),
            p_unit_cost_cents: Number(payload.unitCostCents || 0),
            p_reference_id: payload.referenceId ? String(payload.referenceId) : null,
            p_reason: String(payload.reason || ''),
            p_performed_by: String(payload.performedBy || 'desktop'),
            p_idempotency_key: idempotencyKey,
            p_created_at: String(payload.createdAt || new Date().toISOString()),
          }),
        });
        if (!rpcRes.ok) {
          throw new Error(`Stock movement sync error (${rpcRes.status}): ${await rpcRes.text()}`);
        }
        break;
      }
      case 'SUPPLIER':
        await this.upsertSupabaseTable(url, anonKey, 'suppliers_sync', payload);
        break;
      case 'SERVICE':
        await this.upsertOptionalV11Table(url, anonKey, 'services_sync', payload);
        break;
      case 'CASH_SHIFT':
        await this.upsertOptionalV11Table(url, anonKey, 'cash_shifts_sync', payload);
        break;
      case 'CASH_MOVEMENT':
        await this.upsertOptionalV11Table(url, anonKey, 'cash_movements_sync', payload);
        break;
      case 'STOCK_COUNT':
        await this.upsertSupabaseTable(url, anonKey, 'stock_counts_sync', payload);
        break;
      case 'RETURN':
        await this.upsertSupabaseTable(url, anonKey, 'returns_sync', payload);
        break;
      case 'CONFLICT':
        await this.upsertSupabaseTable(url, anonKey, 'sync_conflicts_sync', payload);
        break;
      case 'EXPENSE':
        await this.upsertSupabaseTable(url, anonKey, 'expenses_sync', payload);
        break;
      case 'STAFF_ACCOUNT':
        await this.upsertSupabaseTable(url, anonKey, 'staff_accounts_sync', payload);
        break;
      case 'SETTINGS': {
        try {
          await this.upsertSupabaseTable(url, anonKey, 'business_settings_sync', payload);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('PGRST204') || msg.includes('400')) {
            const legacy = { ...payload };
            for (const k of [
              'counter_number',
              'default_receipt_printer',
              'default_a4_printer',
              'default_label_printer',
              'open_cash_drawer_on_cash',
              'auto_cut_receipt',
              'backup_retention_daily',
              'backup_retention_weekly',
              'backup_retention_monthly',
              'storage_warning_threshold_percent',
            ]) {
              delete legacy[k];
            }
            await this.upsertSupabaseTable(url, anonKey, 'business_settings_sync', legacy);
          } else {
            throw err;
          }
        }
        break;
      }
      case 'BACKUP_RECORD':
        await this.upsertSupabaseTable(url, anonKey, 'backup_records_sync', payload);
        break;
      case 'AUDIT_LOG':
        await this.upsertSupabaseTable(url, anonKey, 'audit_logs_sync', payload);
        break;
      case 'CATEGORY':
        await this.upsertSupabaseTable(url, anonKey, 'categories_sync', payload);
        break;
      case 'CUSTOMER':
        await this.upsertSupabaseTable(url, anonKey, 'customers_sync', payload);
        break;
      case 'CUSTOMER_PAYMENT':
        await this.upsertSupabaseTable(url, anonKey, 'customer_payments_sync', payload);
        break;
      default:
        break;
    }
  }

  private recordConflict(
    entityType: string,
    entityId: string,
    entityLabel: string,
    localVersion: number,
    remoteVersion: number,
    localPayload: Record<string, unknown>,
    remotePayload: Record<string, unknown>
  ): void {
    const existing = this.db
      .prepare("SELECT id FROM sync_conflicts WHERE entity_type = ? AND entity_id = ? AND resolution_status = 'OPEN'")
      .get(entityType, entityId);
    const id = existing ? String(existing.id) : `conf-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO sync_conflicts (id, entity_type, entity_id, entity_label, local_version, remote_version, local_payload_json, remote_payload_json, resolution_status, detected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
         ON CONFLICT(id) DO UPDATE SET local_version = excluded.local_version, remote_version = excluded.remote_version, local_payload_json = excluded.local_payload_json, remote_payload_json = excluded.remote_payload_json, detected_at = excluded.detected_at`
      )
      .run(id, entityType, entityId, entityLabel, localVersion, remoteVersion, JSON.stringify(localPayload), JSON.stringify(remotePayload), now);
    this.queueOutbox('CONFLICT', id, {
      id, entity_type: entityType, entity_id: entityId, entity_label: entityLabel,
      local_version: localVersion, remote_version: remoteVersion,
      local_payload_json: localPayload, remote_payload_json: remotePayload,
      resolution_status: 'OPEN', detected_at: now,
    }, now);
  }

  private markLocalSyncedVersion(entityType: string, entityId: string, version: number): void {
    const tableMap: Record<string, string> = {
      PRODUCT: 'products',
      CATEGORY: 'categories',
      CUSTOMER: 'customers',
      SUPPLIER: 'suppliers',
      SERVICE: 'services',
      CASH_SHIFT: 'cashier_shifts',
    };
    const tbl = tableMap[entityType];
    if (!tbl) return;
    this.db.prepare(`UPDATE ${tbl} SET last_synced_version = MAX(COALESCE(last_synced_version, 0), ?) WHERE id = ?`).run(version, entityId);
  }

  async fetchSupabaseStorageStats(): Promise<{
    dbBytes: number;
    storageBytes: number;
    storageObjectCount: number;
    dbQuotaBytes: number;
    storageQuotaBytes: number;
    salesCount: number;
    productsCount: number;
    customersCount: number;
    movementsCount: number;
    measuredAt: string;
  } | null> {
    const cfg = this.getCloudConfig();
    if (!cfg.enabled || !cfg.url || !cfg.anonKey || !this.accessToken) return null;
    try {
      const res = await this.authFetch(`${cfg.url}/rest/v1/rpc/get_supabase_storage_stats`, cfg.anonKey, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!res.ok) return null;
      const d = (await res.json()) as Record<string, unknown>;
      return {
        dbBytes: Number(d.db_bytes || 0),
        storageBytes: Number(d.storage_bytes || 0),
        storageObjectCount: Number(d.storage_object_count || 0),
        dbQuotaBytes: Number(d.db_quota_bytes || 524288000),
        storageQuotaBytes: Number(d.storage_quota_bytes || 1073741824),
        salesCount: Number(d.sales_count || 0),
        productsCount: Number(d.products_count || 0),
        customersCount: Number(d.customers_count || 0),
        movementsCount: Number(d.movements_count || 0),
        measuredAt: String(d.measured_at || new Date().toISOString()),
      };
    } catch {
      return null;
    }
  }

  private async uploadThumbnailIfNeeded(
    url: string,
    anonKey: string,
    dataUrl: string,
    knownHash: string | null
  ): Promise<{ hash: string; publicUrl: string } | null> {
    const match = /^data:(image\/(?:webp|jpeg|png));base64,(.+)$/.exec(dataUrl);
    if (!match) return null;
    const mime = match[1]!;
    const buf = Buffer.from(match[2]!, 'base64');
    if (buf.length > 262_144) return null; // Never upload bloated originals > 256 KB
    const hash = knownHash || crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
    const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
    const objectPath = `${hash}.${ext}`;
    const publicUrl = `${url}/storage/v1/object/public/product-thumbs/${objectPath}`;

    try {
      // Content-hash deduplication: skip upload if object already exists
      const headRes = await fetch(publicUrl, { method: 'HEAD' });
      if (headRes.ok) return { hash, publicUrl };

      const upRes = await this.authFetch(`${url}/storage/v1/object/product-thumbs/${objectPath}`, anonKey, {
        method: 'POST',
        headers: { 'Content-Type': mime, 'x-upsert': 'true' },
        body: buf,
      });
      if (upRes.ok) return { hash, publicUrl };
    } catch {
      // Non-fatal; local thumbnail stays intact
    }
    return null;
  }

  private queueOutbox(entityType: string, entityId: string, payload: unknown, createdAt: string): void {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, idempotency_key, payload_json, status, created_at)
         VALUES (?, ?, ?, 'UPSERT', 1, ?, ?, 'PENDING', ?)`
      )
      .run(id, entityType, entityId, id, JSON.stringify(payload), createdAt);
  }

  private async upsertSupabaseTable(url: string, anonKey: string, table: string, body: Record<string, unknown>): Promise<void> {
    const res = await this.authFetch(`${url}/rest/v1/${table}`, anonKey, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Supabase sync error (${res.status}): ${await res.text()}`);
  }

  private async upsertOptionalV11Table(url: string, anonKey: string, table: string, body: Record<string, unknown>): Promise<void> {
    const res = await this.authFetch(`${url}/rest/v1/${table}`, anonKey, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(body),
    });
    if (res.ok) return;
    if (res.status === 404) return; // Table awaits migration 007; skip safely without blocking core sync
    const txt = await res.text();
    if (txt.includes('PGRST205')) return;
    throw new Error(`Supabase sync error (${res.status}): ${txt}`);
  }

  private async patchSupabaseTable(url: string, anonKey: string, table: string, id: string, body: Record<string, unknown>): Promise<void> {
    const res = await this.authFetch(`${url}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, anonKey, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Supabase patch error (${res.status}): ${await res.text()}`);
  }

  private async authFetch(inputUrl: string, anonKey: string, init: RequestInit = {}): Promise<Response> {
    const buildHeaders = () => ({
      apikey: anonKey,
      Authorization: `Bearer ${this.accessToken}`,
      ...(init.headers || {}),
    });
    const send = async () => {
      try {
        return await fetch(inputUrl, { ...init, headers: buildHeaders() });
      } catch (err) {
        throw new CloudUnavailableError(`Cloud is not reachable: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    const res = await send();
    if (res.status !== 401) return res;
    const cfg = this.getCloudConfig();
    await this.refreshCloudToken(cfg.url, cfg.anonKey);
    return send();
  }

  private async ensureFreshToken(url: string, anonKey: string): Promise<void> {
    try {
      const claims = JSON.parse(Buffer.from(String(this.accessToken).split('.')[1] || '', 'base64url').toString()) as { exp?: number };
      if (claims.exp && claims.exp * 1000 - Date.now() > 120_000) return;
    } catch {
      return; // Not a readable JWT: let the server decide
    }
    await this.refreshCloudToken(url, anonKey);
  }

  /** A refresh token works once, so parallel callers share one request. */
  private refreshCloudToken(url: string, anonKey: string): Promise<void> {
    this.refreshing ??= this.requestNewToken(url, anonKey).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async requestNewToken(url: string, anonKey: string): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: this.refreshToken }),
      });
    } catch (err) {
      throw new CloudUnavailableError(`Cloud is not reachable: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (res.status === 429 || res.status >= 500) throw new CloudUnavailableError(`Cloud login is busy (${res.status}). Retrying.`);
    if (!res.ok) {
      this.accessToken = null;
      this.refreshToken = null;
      this.db.prepare("DELETE FROM sync_metadata WHERE key IN ('cloud_access_token','cloud_refresh_token')").run();
      void this.disconnectRealtime();
      throw new CloudUnavailableError('Cloud session expired. Please sign in again in Sync Settings.');
    }
    const json = (await res.json()) as Record<string, unknown>;
    this.accessToken = String(json.access_token || '');
    this.refreshToken = String(json.refresh_token || '');
    this.saveMeta('cloud_access_token', this.accessToken);
    this.saveMeta('cloud_refresh_token', this.refreshToken);
    if (this.rtClient && this.accessToken) {
      void this.rtClient.realtime.setAuth(this.accessToken);
    }
  }

  private getCloudConfig() {
    const r = this.db
      .prepare("SELECT sync_enabled, supabase_url, supabase_anon_key, device_id, counter_number FROM business_settings WHERE id = 'default'")
      .get();
    return {
      enabled: Number(r?.sync_enabled ?? 0) === 1,
      url: String(r?.supabase_url || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, ''),
      anonKey: String(
        r?.supabase_anon_key || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
      ),
      deviceId: String(r?.device_id || DEFAULT_DEVICE_ID),
      counterNumber: String(r?.counter_number || 'Counter 1'),
    };
  }

  private loadStoredCloudSession(): void {
    const a = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'cloud_access_token'").get();
    const r = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'cloud_refresh_token'").get();
    this.accessToken = a ? String(a.value) : null;
    this.refreshToken = r ? String(r.value) : null;
  }

  private saveMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO sync_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, new Date().toISOString());
  }
}
