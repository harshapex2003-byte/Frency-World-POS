import crypto from 'node:crypto';
import os from 'node:os';
import type { LocalDatabase } from '../db/sqliteAdapter';

export interface SyncStatusSnapshot {
  enabled: boolean;
  configured: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
  cloudAuthenticated: boolean;
}

export class SyncService {
  private timer: NodeJS.Timeout | null = null;
  private immediateTimer: NodeJS.Timeout | null = null;
  private isSyncing = false;
  private lastError: string | null = null;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private updateTelemetry: Record<string, unknown> = {};

  constructor(private readonly db: LocalDatabase, private readonly appVersion: string) {}

  setUpdateTelemetry(telemetry: Record<string, unknown>): void {
    this.updateTelemetry = telemetry;
  }

  start(): void {
    this.loadStoredCloudSession();
    void this.syncNow();
    this.timer = setInterval(() => {
      void this.syncNow();
    }, 30_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.immediateTimer) {
      clearTimeout(this.immediateTimer);
      this.immediateTimer = null;
    }
  }

  /**
   * Triggers a near-real-time debounced cloud push right after any local write.
   */
  scheduleImmediateSync(): void {
    if (this.immediateTimer) clearTimeout(this.immediateTimer);
    this.immediateTimer = setTimeout(() => {
      void this.syncNow();
    }, 500);
  }

  async signInCloudOwner(identifier: string, password: string): Promise<{ ok: boolean; error?: string }> {
    const cfg = this.getCloudConfig();
    if (!cfg.url || !cfg.anonKey) {
      return { ok: false, error: 'Configure Supabase URL and Publishable/Anon Key in Settings first.' };
    }
    const clean = identifier.trim();
    const email = clean.toLowerCase() === 'admin' ? 'harshapex2003@gmail.com' : clean;
    try {
      const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        return { ok: false, error: String(json.error_description || json.msg || 'Cloud login failed') };
      }
      this.accessToken = String(json.access_token || '');
      this.refreshToken = String(json.refresh_token || '');
      this.saveMeta('cloud_access_token', this.accessToken);
      this.saveMeta('cloud_refresh_token', this.refreshToken);
      this.enqueueInitialBackfill();
      void this.syncNow();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Ensures all existing local records (Admin account, products, sales, expenses, settings, backups)
   * are queued once so nothing created before cloud sign-in is missed.
   */
  enqueueInitialBackfill(): void {
    const done = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'backfilled_v1'").get();
    if (done) return;

    const now = new Date().toISOString();
    const cfg = this.getCloudConfig();

    this.db.transaction(() => {
      // Settings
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
          updated_at: String(s.updated_at),
        }, now);
      }

      // All staff accounts (never password hashes)
      const users = this.db.prepare('SELECT * FROM users').all();
      for (const u of users) {
        this.queueOutbox('STAFF_ACCOUNT', String(u.id), {
          id: u.id,
          username: u.username,
          full_name: u.full_name,
          role: u.role,
          permissions_json: JSON.parse(String(u.permissions_json || '[]')),
          is_active: Number(u.is_active) === 1,
          last_login_at: u.last_login_at,
          updated_at: u.updated_at,
        }, now);
      }

      // All categories
      const categories = this.db.prepare('SELECT * FROM categories').all();
      for (const c of categories) {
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
          updated_at: c.updated_at || c.created_at,
        }, now);
      }

      // All customers
      const customers = this.db.prepare('SELECT * FROM customers').all();
      for (const cu of customers) {
        this.queueOutbox('CUSTOMER', String(cu.id), {
          id: cu.id,
          name: cu.name,
          phone: cu.phone || '',
          address: cu.address || '',
          credit_limit_cents: Number(cu.credit_limit_cents || 0),
          credit_period_days: Number(cu.credit_period_days || 30),
          outstanding_balance_cents: Number(cu.outstanding_balance_cents || 0),
          is_active: Number(cu.is_active) === 1,
          updated_at: cu.updated_at,
        }, now);
      }

      // All products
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
          categoryName: p.category_name || null,
          purchasePriceCents: Number(p.purchase_price_cents),
          retailPriceCents: Number(p.retail_price_cents),
          stockQty: Number(p.stock_qty),
          minStockLevel: Number(p.min_stock_level),
          isActive: Number(p.is_active) === 1,
          updatedAt: p.updated_at,
        }, now);
      }

      // All sales with items
      const sales = this.db.prepare('SELECT * FROM sales').all();
      for (const sale of sales) {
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
          customerName: sale.customer_name,
          subtotalCents: Number(sale.subtotal_cents),
          itemDiscountCents: Number(sale.item_discount_cents),
          billDiscountCents: Number(sale.bill_discount_cents),
          totalDiscountCents: Number(sale.total_discount_cents),
          taxAmountCents: Number(sale.tax_amount_cents),
          grandTotalCents: Number(sale.grand_total_cents),
          paidAmountCents: Number(sale.paid_amount_cents),
          outstandingCents: Number(sale.outstanding_cents),
          totalCostCents: Number(sale.total_cost_cents),
          grossProfitCents: Number(sale.gross_profit_cents),
          items,
          deviceId: cfg.deviceId,
          createdAt: sale.created_at,
        }, now);
      }

      // All expenses
      const expenses = this.db.prepare('SELECT * FROM expenses').all();
      for (const ex of expenses) {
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

      // All backup records
      const backups = this.db.prepare('SELECT * FROM backup_records').all();
      for (const b of backups) {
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
    });
  }

  getStatus(): SyncStatusSnapshot {
    const cfg = this.getCloudConfig();
    const pending = Number(
      this.db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status IN ('PENDING','IN_FLIGHT')").get()?.c ?? 0
    );
    const failed = Number(this.db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status = 'FAILED'").get()?.c ?? 0);
    const lastSyncRow = this.db.prepare("SELECT value FROM sync_metadata WHERE key = 'last_sync_at'").get();
    return {
      enabled: cfg.enabled,
      configured: Boolean(cfg.url && cfg.anonKey),
      isOnline: this.lastError === null,
      isSyncing: this.isSyncing,
      pendingCount: pending,
      failedCount: failed,
      lastSyncAt: lastSyncRow ? String(lastSyncRow.value) : null,
      lastError: this.lastError,
      cloudAuthenticated: Boolean(this.accessToken),
    };
  }

  async syncNow(): Promise<SyncStatusSnapshot> {
    const cfg = this.getCloudConfig();
    if (!cfg.enabled || !cfg.url || !cfg.anonKey || !this.accessToken || this.isSyncing) {
      return this.getStatus();
    }

    this.isSyncing = true;
    try {
      this.enqueueInitialBackfill();
      const nowIso = new Date().toISOString();
      const pendingRows = this.db
        .prepare(
          `SELECT * FROM sync_outbox
           WHERE status IN ('PENDING', 'FAILED')
           AND (next_retry_at IS NULL OR next_retry_at <= ?)
           ORDER BY created_at ASC LIMIT 50`
        )
        .all(nowIso);

      for (const row of pendingRows) {
        const outboxId = String(row.id);
        const entityType = String(row.entity_type);
        const payload = JSON.parse(String(row.payload_json)) as Record<string, unknown>;
        try {
          await this.pushEntity(cfg.url, cfg.anonKey, entityType, payload);
          this.db
            .prepare("UPDATE sync_outbox SET status = 'SYNCED', synced_at = ?, last_error = NULL WHERE id = ?")
            .run(new Date().toISOString(), outboxId);
        } catch (err) {
          const attempts = Number(row.attempts) + 1;
          const backoffMs = Math.min(3600_000, Math.pow(2, attempts) * 5000);
          const nextRetry = new Date(Date.now() + backoffMs).toISOString();
          const msg = err instanceof Error ? err.message : String(err);
          this.db
            .prepare("UPDATE sync_outbox SET status = 'FAILED', attempts = ?, next_retry_at = ?, last_error = ? WHERE id = ?")
            .run(attempts, nextRetry, msg, outboxId);
          throw err;
        }
      }

      const lastBak = this.db
        .prepare("SELECT created_at FROM backup_records WHERE status = 'SUCCESS' ORDER BY created_at DESC LIMIT 1")
        .get();
      const remainingPending = Number(
        this.db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status IN ('PENDING','FAILED')").get()?.c ?? 0
      );

      // Heartbeat shop device status + software update telemetry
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
        ...this.updateTelemetry,
      });

      // Pull remote staff permissions & settings updates safely
      await this.pullRemoteChanges(cfg.url, cfg.anonKey);

      this.saveMeta('last_sync_at', new Date().toISOString());
      this.lastError = null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.isSyncing = false;
    }

    return this.getStatus();
  }

  private queueOutbox(entityType: string, entityId: string, payload: unknown, createdAt: string): void {
    this.db
      .prepare(
        `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
         VALUES (?, ?, ?, 'UPSERT', 1, ?, 'PENDING', ?)`
      )
      .run(crypto.randomUUID(), entityType, entityId, JSON.stringify(payload), createdAt);
  }

  private async pushEntity(url: string, anonKey: string, entityType: string, payload: Record<string, unknown>): Promise<void> {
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
          customer_name: payload.customerName,
          subtotal_cents: payload.subtotalCents,
          item_discount_cents: payload.itemDiscountCents,
          bill_discount_cents: payload.billDiscountCents,
          total_discount_cents: payload.totalDiscountCents,
          tax_amount_cents: payload.taxAmountCents,
          grand_total_cents: payload.grandTotalCents,
          paid_amount_cents: payload.paidAmountCents,
          outstanding_cents: payload.outstandingCents,
          total_cost_cents: payload.totalCostCents,
          gross_profit_cents: payload.grossProfitCents,
          items_json: payload.items,
          device_id: payload.deviceId || 'local',
          created_at: payload.createdAt,
        });
        break;
      case 'PRODUCT':
        await this.upsertSupabaseTable(url, anonKey, 'products_sync', {
          id: payload.id,
          name: payload.name,
          name_si: payload.nameSi || '',
          sku: payload.sku,
          barcode: payload.barcode || null,
          category_name: payload.categoryName || null,
          purchase_price_cents: payload.purchasePriceCents,
          retail_price_cents: payload.retailPriceCents,
          stock_qty: payload.stockQty,
          min_stock_level: payload.minStockLevel,
          is_active: payload.isActive,
          updated_at: payload.updatedAt,
        });
        break;
      case 'EXPENSE':
        await this.upsertSupabaseTable(url, anonKey, 'expenses_sync', payload);
        break;
      case 'STAFF_ACCOUNT':
        await this.upsertSupabaseTable(url, anonKey, 'staff_accounts_sync', payload);
        break;
      case 'SETTINGS':
        await this.upsertSupabaseTable(url, anonKey, 'business_settings_sync', payload);
        break;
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

  private async pullRemoteChanges(url: string, anonKey: string): Promise<void> {
    // Apply remote staff permission / active status changes without touching local financial records
    const res = await fetch(`${url}/rest/v1/staff_accounts_sync?select=id,permissions_json,is_active,updated_at`, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${this.accessToken}`,
      },
    });
    if (res.ok) {
      const rows = (await res.json()) as Array<{ id: string; permissions_json: string[]; is_active: boolean; updated_at: string }>;
      for (const r of rows) {
        const local = this.db.prepare('SELECT updated_at FROM users WHERE id = ?').get(r.id);
        if (local && new Date(r.updated_at).getTime() > new Date(String(local.updated_at)).getTime()) {
          this.db
            .prepare('UPDATE users SET permissions_json = ?, is_active = ?, updated_at = ? WHERE id = ?')
            .run(JSON.stringify(r.permissions_json), r.is_active ? 1 : 0, r.updated_at, r.id);
        }
      }
    }

    // Apply remote business settings updates (discount limit, credit/split toggles)
    const setRes = await fetch(`${url}/rest/v1/business_settings_sync?id=eq.default&select=*`, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${this.accessToken}`,
      },
    });
    if (setRes.ok) {
      const setRows = (await setRes.json()) as Array<Record<string, unknown>>;
      const remoteSet = setRows[0];
      const localSet = this.db.prepare("SELECT updated_at FROM business_settings WHERE id = 'default'").get();
      if (
        remoteSet &&
        localSet &&
        new Date(String(remoteSet.updated_at)).getTime() > new Date(String(localSet.updated_at)).getTime()
      ) {
        this.db
          .prepare(
            `UPDATE business_settings SET
              cashier_max_discount_percent = ?, enable_credit_sales = ?, enable_split_payments = ?, updated_at = ?
             WHERE id = 'default'`
          )
          .run(
            Number(remoteSet.cashier_max_discount_percent ?? 5),
            remoteSet.enable_credit_sales ? 1 : 0,
            remoteSet.enable_split_payments ? 1 : 0,
            String(remoteSet.updated_at)
          );
      }
    }
  }

  private async upsertSupabaseTable(url: string, anonKey: string, table: string, body: Record<string, unknown>): Promise<void> {
    const res = await fetch(`${url}/rest/v1/${table}`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(body),
    });

    if (res.status === 401 && this.refreshToken) {
      await this.refreshCloudToken(url, anonKey);
      const retry = await fetch(`${url}/rest/v1/${table}`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(body),
      });
      if (!retry.ok) {
        throw new Error(`Supabase sync error (${retry.status}): ${await retry.text()}`);
      }
      return;
    }

    if (!res.ok) {
      throw new Error(`Supabase sync error (${res.status}): ${await res.text()}`);
    }
  }

  private async refreshCloudToken(url: string, anonKey: string): Promise<void> {
    const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: this.refreshToken }),
    });
    if (!res.ok) throw new Error('Cloud session expired. Please re-authenticate in Sync Settings.');
    const json = (await res.json()) as Record<string, unknown>;
    this.accessToken = String(json.access_token || '');
    this.refreshToken = String(json.refresh_token || '');
    this.saveMeta('cloud_access_token', this.accessToken);
    this.saveMeta('cloud_refresh_token', this.refreshToken);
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
      deviceId: String(r?.device_id || 'local'),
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
