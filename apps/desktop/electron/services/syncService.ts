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
  private isSyncing = false;
  private lastError: string | null = null;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;

  constructor(private readonly db: LocalDatabase, private readonly appVersion: string) {}

  start(): void {
    this.loadStoredCloudSession();
    this.timer = setInterval(() => {
      void this.syncNow();
    }, 30_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async signInCloudOwner(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
    const cfg = this.getCloudConfig();
    if (!cfg.url || !cfg.anonKey) {
      return { ok: false, error: 'Configure Supabase URL and Anon Key in Settings first.' };
    }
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
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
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
      const nowIso = new Date().toISOString();
      const pendingRows = this.db
        .prepare(
          `SELECT * FROM sync_outbox
           WHERE status IN ('PENDING', 'FAILED')
           AND (next_retry_at IS NULL OR next_retry_at <= ?)
           ORDER BY created_at ASC LIMIT 25`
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

      // Heartbeat shop device status
      await this.upsertSupabaseTable(cfg.url, cfg.anonKey, 'shop_devices', {
        id: cfg.deviceId,
        name: os.hostname(),
        counter_number: cfg.counterNumber,
        app_version: this.appVersion,
        is_online: true,
        last_seen_at: new Date().toISOString(),
        last_sync_at: new Date().toISOString(),
        pending_sync_count: 0,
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
    if (!res.ok) return;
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
