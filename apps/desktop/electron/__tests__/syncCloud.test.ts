import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalDatabase } from '../../dist-electron/db/sqliteAdapter.js';
import { runMigrations } from '../../dist-electron/db/migrations.js';
import { seedSystemDefaults } from '../../dist-electron/db/seed.js';
import { AuthService } from '../../dist-electron/services/authService.js';
import { InventoryService } from '../../dist-electron/services/inventoryService.js';
import { BillingService } from '../../dist-electron/services/billingService.js';
import { SyncService } from '../../dist-electron/services/syncService.js';

type Row = Record<string, unknown>;

const cleanups: Array<() => void> = [];
afterEach(() => { for (const fn of cleanups.splice(0).reverse()) fn(); });

/** Reads the real cloud columns from supabase/migrations so payload/schema drift fails the test. */
function loadCloudColumns(): Map<string, Set<string>> {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../supabase/migrations');
  const tables = new Map<string, Set<string>>();
  for (const f of fs.readdirSync(dir).sort()) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of sql.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+) \(([\s\S]*?)\n\);/g)) {
      const set = tables.get(m[1]!) ?? new Set<string>();
      for (const line of m[2]!.split('\n')) {
        const col = /^\s*([a-z_]+)\s+[A-Z]/.exec(line);
        if (col) set.add(col[1]!);
      }
      tables.set(m[1]!, set);
    }
    for (const m of sql.matchAll(/ALTER TABLE public\.(\w+)([\s\S]*?);/g)) {
      for (const c of m[2]!.matchAll(/ADD COLUMN IF NOT EXISTS (\w+)/g)) tables.get(m[1]!)?.add(c[1]!);
    }
  }
  return tables;
}

async function fakeSupabase(opts: { profile?: Row | null; pageCap?: number; loginError?: Row } = {}) {
  const columns = loadCloudColumns();
  const data = new Map<string, Row[]>();
  for (const t of columns.keys()) data.set(t, []);
  data.set('admin_profiles', opts.profile === null ? [] : [opts.profile ?? { id: 'u1', role: 'SUPER_ADMIN', is_active: true }]);
  const failures: string[] = [];
  const state = { reject: null as null | ((table: string, body: Row) => boolean), refreshStatus: 200, expireAccess: false };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url!, 'http://x');
      const send = (code: number, body?: unknown) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(body === undefined ? '' : JSON.stringify(body));
      };
      const p = url.pathname;
      if (p === '/auth/v1/token') {
        if (url.searchParams.get('grant_type') === 'refresh_token') {
          if (state.refreshStatus !== 200) return send(state.refreshStatus, { msg: 'Invalid Refresh Token' });
          state.expireAccess = false;
        } else if (opts.loginError) return send(400, opts.loginError);
        return send(200, { access_token: 'tok', refresh_token: 'ref', user: { id: 'u1' } });
      }
      if (state.expireAccess) return send(401, { message: 'JWT expired' });
      if (p === '/rest/v1/rpc/apply_desktop_stock_movement') {
        const b = JSON.parse(raw) as Row;
        const mv = data.get('stock_movements_sync')!;
        const prod = data.get('products_sync')!.find((r) => r.id === b.p_product_id);
        if (mv.some((r) => r.id === b.p_id) || !prod) return send(200, false);
        const now = new Date().toISOString();
        mv.push({ id: b.p_id, product_id: b.p_product_id, qty_change: b.p_qty_change, movement_type: b.p_movement_type, created_at: b.p_created_at });
        Object.assign(prod, { stock_qty: Number(prod.stock_qty) + Number(b.p_qty_change), version: Number(prod.version) + 1, updated_at: now, last_modified_by: 'desktop' });
        return send(200, true);
      }
      const table = p.replace('/rest/v1/', '');
      const rows = data.get(table);
      if (!rows) return send(404, { code: 'PGRST205' });
      if (req.method === 'GET') {
        let out = [...rows];
        for (const [k, v] of url.searchParams) {
          if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
          const [op, ...rest] = v.split('.');
          const val = rest.join('.');
          if (op === 'eq') out = out.filter((r) => String(r[k]) === val);
          if (op === 'gt') out = out.filter((r) => Date.parse(String(r[k])) > Date.parse(val));
          if (op === 'gte') out = out.filter((r) => Date.parse(String(r[k])) >= Date.parse(val));
        }
        const keys = (url.searchParams.get('order') || '').split(',').filter(Boolean).map((k) => k.split('.')[0]!);
        out.sort((a, b) => { for (const k of keys) { const c = String(a[k]).localeCompare(String(b[k])); if (c) return c; } return 0; });
        const off = Number(url.searchParams.get('offset') || 0);
        const lim = Math.min(Number(url.searchParams.get('limit') || 1000), opts.pageCap ?? 1000);
        return send(200, out.slice(off, off + lim));
      }
      const body = JSON.parse(raw) as Row;
      const unknown = Object.keys(body).filter((k) => !columns.get(table)?.has(k));
      if (unknown.length || state.reject?.(table, body)) {
        failures.push(`${table}: ${unknown.join(',') || 'rejected'}`);
        return send(400, { code: unknown.length ? 'PGRST204' : '23514', message: 'rejected' });
      }
      const id = req.method === 'PATCH' ? url.searchParams.get('id')!.slice(3) : String(body.id);
      const cur = rows.find((r) => r.id === id);
      if (cur) Object.assign(cur, body);
      else if (req.method === 'POST') rows.push({ ...body });
      return send(201);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  cleanups.push(() => { server.closeAllConnections(); server.close(); });
  return { data, failures, state, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

function shop(url: string) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'frency-sync-'));
  const db = new LocalDatabase(path.join(tmpDir, 'test.db'));
  runMigrations(db);
  seedSystemDefaults(db, path.join(tmpDir, 'backups'));
  const admin = new AuthService(db).completeSetupWizard({
    fullName: 'Owner', username: 'owner', password: 'StrongPassword123', pin: '1234', businessName: 'Frency World',
    address: 'Galle', phone: '076', whatsapp: '+94', counterNumber: 'Counter 1',
  });
  db.prepare("UPDATE business_settings SET sync_enabled = 1, supabase_url = ?, supabase_anon_key = 'k' WHERE id = 'default'").run(url);
  const sync = new SyncService(db, '1.0.2');
  // Realtime needs a websocket server; everything else runs for real over HTTP.
  (sync as unknown as { connectRealtime: () => Promise<void> }).connectRealtime = async () => undefined;
  const idle = async () => { do await new Promise((r) => setTimeout(r, 25)); while (sync.getStatus().isSyncing); };
  const settle = async () => { await idle(); await sync.syncNow(); await idle(); };
  const product = (id: string, name: string, stockQty: number) =>
    new InventoryService(db).upsertProduct(admin.user, {
      id, name, nameSi: '', sku: `SKU-${id}`, barcode: '', categoryId: null, brandId: null, supplierId: null,
      purchasePriceCents: 100, retailPriceCents: 200, wholesalePriceCents: null, stockQty, minStockLevel: 1, unitOfMeasure: 'pcs',
      size: '', colour: '', variantGroup: '', imageDataUrl: null, isFrequentlySold: false, isActive: true,
    });
  const sell = (id: string, qty: number) =>
    new BillingService(db).commitSale(admin.user, {
      counterNumber: 'Counter 1', shiftId: null, customerId: null, customerNameSnapshot: 'Walk-in', customerPhoneSnapshot: null,
      customerAddressSnapshot: null,
      lines: [{ lineId: crypto.randomUUID(), itemType: 'PRODUCT', productId: id, serviceId: null, sku: `SKU-${id}`, barcode: '', name: id, nameSi: '', qty, unitPriceCents: 200, costPriceCents: 100, discountType: 'PERCENT', discountValue: 0 }],
      billDiscountType: 'PERCENT', billDiscountValue: 0, paymentMethod: 'CASH', payments: [{ method: 'CASH', amountCents: 200 * qty }],
      cashReceivedCents: 200 * qty, generateInvoice: false,
    });
  const stock = (id: string) => Number(db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(id)?.stock_qty);
  cleanups.push(() => { sync.stop(); db.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); });
  return { db, sync, product, sell, stock, settle };
}

const cloudProduct = (id: string, stock: number, at: string, extra: Row = {}): Row => ({
  id, name: id, name_si: '', sku: `SKU-${id}`, barcode: null, purchase_price_cents: 100, retail_price_cents: 200, stock_qty: stock,
  min_stock_level: 1, is_active: true, version: 1, updated_at: at, last_modified_by: 'web-admin', ...extra,
});
const ago = (sec: number) => new Date(Date.now() - sec * 1000).toISOString();

test('first sign-in uploads the whole shop with payloads that match the cloud schema', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  s.product('p1', 'Pen', 50);
  s.sell('p1', 3);
  assert.deepEqual(await s.sync.signInCloudOwner('Admin', 'x'), { ok: true });
  await s.settle();
  assert.deepEqual(cloud.failures, []);
  assert.equal(s.sync.getStatus().pendingCount + s.sync.getStatus().failedCount, 0);
  assert.equal(cloud.data.get('products_sync')!.find((r) => r.id === 'p1')!.stock_qty, 47);
  assert.equal(cloud.data.get('sales_sync')!.length, 1);
  assert.equal(cloud.data.get('shop_devices')!.length, 1);
  assert.equal(s.stock('p1'), 47);
});

test('a cloud that was emptied is filled again on the next sign-in, and a healthy one is left alone', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  s.product('p1', 'Pen', 50);
  s.sell('p1', 3);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  const queued = () => Number(s.db.prepare('SELECT COUNT(*) c FROM sync_outbox').get()!.c);
  const before = queued();
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  assert.equal(queued(), before);

  for (const [t, rows] of cloud.data) if (t !== 'admin_profiles') rows.length = 0;
  s.product('p2', 'Book', 10); // added while disconnected
  s.sell('p1', 2);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  assert.deepEqual(cloud.failures, []);
  const stock = (id: string) => cloud.data.get('products_sync')!.find((r) => r.id === id)?.stock_qty;
  assert.equal(stock('p1'), 45);
  assert.equal(stock('p2'), 10);
  assert.equal(cloud.data.get('sales_sync')!.length, 2);
  assert.equal(s.stock('p1'), 45);
  assert.equal(s.sync.getStatus().pendingCount + s.sync.getStatus().failedCount, 0);
});

test('the first upload keeps product photos', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  s.product('p1', 'Pen', 5);
  s.db.prepare("UPDATE products SET thumbnail_hash = 'h1', thumbnail_url = 'http://img/h1.webp' WHERE id = 'p1'").run();
  await s.sync.signInCloudOwner('Gihan', 'x');
  await s.settle();
  assert.equal(cloud.data.get('products_sync')!.find((r) => r.id === 'p1')!.thumbnail_url, 'http://img/h1.webp');
});

test('a bill number that already exists from another PC is skipped instead of blocking the sale', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  s.product('p1', 'Pen', 50);
  s.sell('p1', 1);
  s.sell('p1', 1);
  s.db.prepare("UPDATE business_settings SET next_receipt_number = 1, next_invoice_number = 1 WHERE id = 'default'").run();
  s.sell('p1', 1);
  s.sell('p1', 1);
  const bills = s.db.prepare('SELECT bill_number b FROM sales ORDER BY b').all().map((r) => String(r.b).slice(-5));
  assert.deepEqual(bills, ['00001', '00002', '00003', '00004']);
  assert.equal(s.stock('p1'), 46);
});

test('a quick item that is not in the inventory sells and syncs without touching stock', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  s.product('p1', 'Pen', 50);
  const admin = { id: String(s.db.prepare('SELECT id FROM users LIMIT 1').get()!.id), fullName: 'Owner', role: 'CASHIER' };
  const sale = new BillingService(s.db).commitSale(admin as never, {
    counterNumber: 'Counter 1', shiftId: null, customerId: null, customerNameSnapshot: null, customerPhoneSnapshot: null, customerAddressSnapshot: null,
    lines: [{ lineId: 'q', itemType: 'PRODUCT', productId: null, serviceId: null, sku: 'QUICK', barcode: '', name: 'Umbrella', nameSi: '', qty: 2, unitPriceCents: 75000, costPriceCents: 50000, discountType: 'FIXED', discountValue: 0 }],
    billDiscountType: 'PERCENT', billDiscountValue: 0, paymentMethod: 'CASH', payments: [{ method: 'CASH', amountCents: 150000 }], cashReceivedCents: 150000, generateInvoice: false,
  });
  assert.equal(sale.grandTotalCents, 150000);
  assert.equal(sale.grossProfitCents, 50000);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  assert.deepEqual(cloud.failures, []);
  assert.equal(cloud.data.get('sales_sync')!.length, 1);
  assert.equal(cloud.data.get('products_sync')!.length, 1);
  assert.equal(s.stock('p1'), 50);
});

test('an account without a Frency World role is refused with a clear message', async () => {
  const cloud = await fakeSupabase({ profile: null });
  const s = shop(cloud.url);
  const res = await s.sync.signInCloudOwner('someone@example.com', 'x');
  assert.equal(res.ok, false);
  assert.match(res.error!, /no Frency World role/);
  assert.equal(s.sync.getStatus().cloudAuthenticated, false);
});

test('an unconfirmed owner email gives an actionable message', async () => {
  const cloud = await fakeSupabase({ loginError: { error_code: 'email_not_confirmed', msg: 'Email not confirmed' } });
  const s = shop(cloud.url);
  assert.match((await s.sync.signInCloudOwner('Admin', 'x')).error!, /not confirmed yet/);
});

test('one rejected record does not block the others, and stale retries never overwrite newer data', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  cloud.state.reject = (t, b) => t === 'products_sync' && b.id === 'bad';
  s.product('bad', 'Bad', 10);
  s.sell('bad', 2);
  s.product('good', 'Good', 5);
  await s.settle();
  assert.ok(cloud.data.get('products_sync')!.some((r) => r.id === 'good'));
  assert.ok(s.sync.getStatus().failedCount >= 1);
  assert.match(s.sync.getStatus().lastError!, /PRODUCT/);
  cloud.state.reject = null;
  s.product('bad', 'Bad renamed', 8);
  s.db.prepare('UPDATE sync_outbox SET next_retry_at = NULL').run();
  await s.settle();
  const bad = cloud.data.get('products_sync')!.find((r) => r.id === 'bad')!;
  assert.equal(bad.name, 'Bad renamed');
  assert.equal(bad.stock_qty, 8);
  assert.equal(s.sync.getStatus().lastError, null);
});

test('web product with earlier web sales is not deducted twice, later web sales are', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  const at = ago(60);
  cloud.data.get('products_sync')!.push(cloudProduct('w1', 8, at));
  cloud.data.get('stock_movements_sync')!.push({ id: 'm1', product_id: 'w1', movement_type: 'SALE', qty_change: -2, previous_qty: 10, new_qty: 8, performed_by: 'web', created_at: at });
  await s.settle();
  assert.equal(s.stock('w1'), 8);
  const now = new Date().toISOString();
  Object.assign(cloud.data.get('products_sync')!.find((r) => r.id === 'w1')!, { stock_qty: 7, version: 2, updated_at: now });
  cloud.data.get('stock_movements_sync')!.push({ id: 'm2', product_id: 'w1', movement_type: 'SALE', qty_change: -1, previous_qty: 8, new_qty: 7, performed_by: 'web', created_at: now });
  await s.settle();
  assert.equal(s.stock('w1'), 7);
});

test('web credit sale plus repayment made while the shop was offline leaves the right balance', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  const t1 = ago(90), t2 = ago(60);
  cloud.data.get('customers_sync')!.push({ id: 'c1', name: 'Nimal', phone: '1', address: '', outstanding_balance_cents: 600, credit_limit_cents: 0, credit_period_days: 30, is_active: true, version: 3, updated_at: t2 });
  cloud.data.get('sales_sync')!.push({ id: 'ws1', bill_number: 'WEB-1', status: 'COMPLETED', payment_status: 'PARTIALLY_PAID', payment_method: 'CREDIT', counter_number: 'Web POS', cashier_id: 'x', cashier_name: 'web', customer_id: 'c1', subtotal_cents: 1000, grand_total_cents: 1000, paid_amount_cents: 400, outstanding_cents: 600, items_json: [], device_id: 'web-pos', version: 2, created_at: t1, updated_at: t2 });
  cloud.data.get('customer_payments_sync')!.push({ id: 'cp1', receipt_number: 'R1', customer_id: 'c1', customer_name: 'Nimal', sale_id: 'ws1', amount_cents: 400, method: 'CASH', previous_balance_cents: 1000, new_balance_cents: 600, recorded_by: 'web', created_at: t2 });
  await s.settle();
  assert.equal(s.db.prepare("SELECT outstanding_balance_cents b FROM customers WHERE id = 'c1'").get()!.b, 600);
  const sale = s.db.prepare("SELECT paid_amount_cents p, outstanding_cents o FROM sales WHERE id = 'ws1'").get()!;
  assert.deepEqual([sale.p, sale.o], [400, 600]);
});

test('pull reads every page even when many rows share one timestamp', async () => {
  const cloud = await fakeSupabase({ pageCap: 500 });
  const at = ago(60);
  for (let i = 0; i < 1203; i++) cloud.data.get('products_sync')!.push(cloudProduct(`x${String(i).padStart(5, '0')}`, 1, at));
  const s = shop(cloud.url);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  assert.equal(Number(s.db.prepare("SELECT COUNT(*) c FROM products WHERE id LIKE 'x%'").get()!.c), 1203);
});

test('a shop PC clock that runs fast does not hide later web edits', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  cloud.data.get('categories_sync')!.push({ id: 'fast', name: 'Fast', version: 1, is_active: true, updated_at: ago(-900) });
  await s.settle();
  cloud.data.get('categories_sync')!.push({ id: 'web2', name: 'Web', version: 1, is_active: true, updated_at: new Date().toISOString() });
  await s.settle();
  assert.ok(s.db.prepare("SELECT id FROM categories WHERE id = 'web2'").get());
});

test('one bad cloud row does not stop the rest of the sync', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  await s.sync.signInCloudOwner('Admin', 'x');
  s.product('p1', 'Pen', 5);
  await s.settle();
  cloud.data.get('products_sync')!.push(cloudProduct('dup', 1, ago(0), { sku: 'SKU-p1' }), cloudProduct('ok', 4, ago(0)));
  s.product('p2', 'Book', 5);
  await s.settle();
  assert.equal(s.stock('ok'), 4);
  assert.ok(cloud.data.get('products_sync')!.some((r) => r.id === 'p2'));
  assert.match(s.sync.getStatus().lastError!, /products_sync/);
});

test('selling then editing a product on the desktop is not reported as a web conflict', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  s.product('p1', 'Pen', 50);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  s.sell('p1', 1);
  await s.sync.syncNow();
  s.product('p1', 'Pen Blue', 49);
  await s.settle();
  assert.equal(s.sync.listConflicts().length, 0);
  assert.equal(cloud.data.get('products_sync')!.find((r) => r.id === 'p1')!.name, 'Pen Blue');
});

test('a request made during a running sync is not lost, and an expired session is reported', async () => {
  const cloud = await fakeSupabase();
  const s = shop(cloud.url);
  await s.sync.signInCloudOwner('Admin', 'x');
  await s.settle();
  const running = s.sync.syncNow();
  s.product('late', 'Late', 1);
  void s.sync.syncNow();
  await running;
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(cloud.data.get('products_sync')!.some((r) => r.id === 'late'));

  cloud.state.expireAccess = true;
  await s.sync.syncNow();
  assert.equal(s.sync.getStatus().cloudAuthenticated, true);
  cloud.state.expireAccess = true;
  cloud.state.refreshStatus = 400;
  await s.sync.syncNow();
  assert.equal(s.sync.getStatus().cloudAuthenticated, false);
  assert.match(s.sync.getStatus().lastError!, /expired/);
});
