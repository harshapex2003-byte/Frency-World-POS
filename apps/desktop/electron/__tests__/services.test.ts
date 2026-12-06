import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DEFAULT_ROLE_PERMISSIONS, renderA4InvoiceHtml, renderThermalReceiptHtml } from '@frency/shared';
import { LocalDatabase } from '../../dist-electron/db/sqliteAdapter.js';
import { runMigrations } from '../../dist-electron/db/migrations.js';
import { seedSystemDefaults } from '../../dist-electron/db/seed.js';
import { AuthService } from '../../dist-electron/services/authService.js';
import { InventoryService } from '../../dist-electron/services/inventoryService.js';
import { BillingService } from '../../dist-electron/services/billingService.js';
import { OperationsService } from '../../dist-electron/services/operationsService.js';
import { BackupService } from '../../dist-electron/services/backupService.js';
import { SyncService } from '../../dist-electron/services/syncService.js';

function createIsolatedEnv() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'frency-v9-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const backupDir = path.join(tmpDir, 'backups');
  const db = new LocalDatabase(dbPath);
  runMigrations(db);
  seedSystemDefaults(db, backupDir);
  return { tmpDir, dbPath, backupDir, db };
}

test('V6.0+V9.0 Tests B,C,D,H,I,J,L: auth, RBAC, categories, Cash+Credit, repayments, 3M reports, thermal rendering & WAL restore', async () => {
  const { tmpDir, dbPath, backupDir, db } = createIsolatedEnv();
  assert.equal(db.checkIntegrity().ok, true);

  const auth = new AuthService(db);
  assert.equal(auth.hasAnyAdmin(), false);

  const adminSession = auth.completeSetupWizard({
    fullName: 'Owner Frency',
    username: 'owner',
    password: 'StrongPassword123',
    pin: '1234',
    businessName: 'Frency World',
    address: 'Galle - Udugama Rd, Walahanduwa',
    phone: '076 289 2757',
    whatsapp: '+94762892757',
    counterNumber: 'Counter 1',
  });

  const cashierUser = auth.upsertUser(adminSession.user, {
    username: 'cashier1',
    fullName: 'Cashier One',
    role: 'CASHIER',
    password: 'CashierPassword1',
    pin: '5678',
    permissions: DEFAULT_ROLE_PERMISSIONS.CASHIER,
    isActive: true,
  });
  const cashierSession = auth.login({ username: 'cashier1', password: 'CashierPassword1' }, 'pc-test');

  // Test L: Cashier permission enforcement (RBAC)
  assert.throws(() => auth.requirePermission(cashierSession.token, 'inventory.manage'), /Forbidden/);
  assert.throws(() => auth.requirePermission(cashierSession.token, 'users.manage'), /Forbidden/);
  assert.throws(() => auth.requirePermission(cashierSession.token, 'settings.manage'), /Forbidden/);

  const inv = new InventoryService(db);
  const ops = new OperationsService(db);
  const billing = new BillingService(db);
  const sync = new SyncService(db, '1.0.0');

  inv.upsertCategory({
    id: 'cat-sub-books',
    name: 'Exercise Books',
    nameSi: 'අභ්‍යාස පොත්',
    parentId: 'cat-stationery',
    color: '#DB2777',
    displayOrder: 1,
  });
  assert.throws(() => inv.upsertCategory({ name: 'Exercise Books' }), /already exists/);

  // Test B: Windows product creation & outbox queuing
  const product = inv.upsertProduct(adminSession.user, {
    name: 'Atlas Exercise Book 120P',
    nameSi: 'ඇට්ලස් අභ්‍යාස පොත',
    sku: 'ATL-120',
    barcode: '4791234567890',
    categoryId: 'cat-sub-books',
    brandId: null,
    supplierId: null,
    purchasePriceCents: 30000,
    retailPriceCents: 50000,
    wholesalePriceCents: 45000,
    stockQty: 50,
    minStockLevel: 10,
    unitOfMeasure: 'pcs',
    size: 'A4',
    colour: 'Blue',
    variantGroup: '',
    imageDataUrl: null,
    isFrequentlySold: true,
    isActive: true,
  });

  const cust = ops.upsertCustomer({
    name: 'Nimal Silva',
    phone: '0771122334',
    address: 'Galle',
    email: '',
    creditLimitCents: 1000000,
    creditPeriodDays: 30,
    outstandingBalanceCents: 0,
    notes: '',
    isActive: true,
  });

  // Test D: Mixed Cash + Credit Sale: 5,000 - 500 = 4,500; Cash 3,000; Credit 1,500
  const sale = billing.commitSale(adminSession.user, {
    counterNumber: 'Counter 1',
    shiftId: null,
    customerId: cust.id,
    customerNameSnapshot: cust.name,
    customerPhoneSnapshot: cust.phone,
    customerAddressSnapshot: cust.address,
    lines: [
      {
        lineId: 'l1',
        itemType: 'PRODUCT',
        productId: product.id,
        serviceId: null,
        sku: product.sku,
        barcode: product.barcode,
        name: product.name,
        nameSi: product.nameSi,
        qty: 10,
        unitPriceCents: 50000,
        costPriceCents: 30000,
        discountType: 'FIXED',
        discountValue: 50000,
      },
    ],
    billDiscountType: 'FIXED',
    billDiscountValue: 0,
    paymentMethod: 'SPLIT',
    payments: [
      { method: 'CASH', amountCents: 300000 },
      { method: 'CREDIT', amountCents: 150000 },
    ],
    cashReceivedCents: 300000,
    generateInvoice: true,
  });

  assert.equal(sale.grandTotalCents, 450000);
  assert.equal(sale.paidAmountCents, 300000);
  assert.equal(sale.outstandingCents, 150000);
  assert.equal(sale.paymentStatus, 'PARTIALLY_PAID');
  assert.equal(inv.findByBarcode('4791234567890')?.stockQty, 40);

  // Test H: Verify 58mm, 80mm thermal & A4 templates render Sinhala, discounts, cash & credit balance
  const settings = ops.getSettings();
  const h58 = renderThermalReceiptHtml({ settings, sale, language: 'si' }, '58mm');
  const h80 = renderThermalReceiptHtml({ settings, sale, language: 'si' }, '80mm');
  const a4 = renderA4InvoiceHtml({ settings, sale, language: 'en' });
  assert.match(h58, /ඇට්ලස්/);
  assert.match(h80, /4,500\.00/);
  assert.match(a4, /PARTIALLY/);

  // Test D cont.: Online remote partial repayment via SyncService (500) + local final repayment (1,000)
  const appliedOnlinePay = sync.reconcileRemoteCustomerPayment({
    id: 'web-pay-1',
    receipt_number: 'RCP-W001',
    customer_id: cust.id,
    sale_id: sale.id,
    amount_cents: 50000,
    method: 'BANK_TRANSFER',
    reference: 'WEB-REF-1',
    recorded_by: 'Web Admin',
    created_at: new Date().toISOString(),
  });
  assert.equal(appliedOnlinePay, true);
  // Idempotent duplicate check (must return false and NOT double-deduct)
  assert.equal(sync.reconcileRemoteCustomerPayment({
    id: 'web-pay-1',
    receipt_number: 'RCP-W001',
    customer_id: cust.id,
    sale_id: sale.id,
    amount_cents: 50000,
    method: 'BANK_TRANSFER',
    created_at: new Date().toISOString(),
  }), false);
  assert.equal(ops.listCustomers().find((c) => c.id === cust.id)?.outstandingBalanceCents, 100000);

  const rcp2 = ops.recordCustomerPayment(adminSession.user, cust.id, 100000, 'CASH', 'Final', sale.id);
  assert.equal(rcp2.newBalanceCents, 0);
  assert.equal(billing.getSaleById(sale.id).paymentStatus, 'PAID');
  assert.equal(inv.findByBarcode('4791234567890')?.stockQty, 40);

  // Test I: 3M Reports isolate credit repayments from sales revenue & enforce RBAC profit hiding
  const nowIso = new Date().toISOString();
  const sum = ops.getRangeFinancialSummary('2020-01-01T00:00:00.000Z', nowIso, true);
  assert.equal(sum.totalSalesCents, 450000);
  assert.equal(sum.creditCollectedCents, 150000);
  const cashierSalesReport = ops.runReport('SALES_SUMMARY', '2020-01-01T00:00:00.000Z', nowIso, cashierUser);
  assert.equal('gross_profit_cents' in (cashierSalesReport[0] || {}), false);

  // Test J: Backup & Isolated Database Restoration Verification
  const backup = new BackupService(db, backupDir);
  const bakRes = await backup.createBackup('Owner Frency', 'MANUAL');
  assert.equal(backup.verifyBackupFile(bakRes.filePath, bakRes.checksum).valid, true);

  const restoredPath = path.join(tmpDir, 'restored.db');
  const bakRaw = fs.readFileSync(bakRes.filePath);
  fs.writeFileSync(restoredPath, bakRes.compressed ? zlib.gunzipSync(bakRaw) : bakRaw);
  const restoredDb = new LocalDatabase(restoredPath);
  const restoredBilling = new BillingService(restoredDb);
  assert.equal(restoredBilling.getSaleById(sale.id).grandTotalCents, 450000);
  restoredDb.close();

  // Remote staff account deactivation immediately revokes cashier session
  db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(cashierUser.id);
  assert.throws(() => auth.getSession(cashierSession.token), /disabled/);

  sync.stop();
  db.close();
  assert.ok(fs.existsSync(dbPath));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('V9.0 Tests A,E,F,G: Web->Windows bidirectional sync, offline restart durability, delta stock math & conflict resolution', () => {
  const { tmpDir, dbPath, db } = createIsolatedEnv();
  const auth = new AuthService(db);
  const admin = auth.completeSetupWizard({
    fullName: 'Owner Frency',
    username: 'owner',
    password: 'StrongPassword123',
    pin: '1234',
    businessName: 'Frency World',
    address: 'Galle',
    phone: '076 289 2757',
    whatsapp: '+94762892757',
    counterNumber: 'Counter 1',
  });
  const inv = new InventoryService(db);
  const billing = new BillingService(db);
  let sync = new SyncService(db, '1.0.0');

  // Test A (Web -> Windows): Web Admin creates category & product, edits price/category online -> Desktop syncs it
  const catApplied = sync.reconcileRemoteCategory({
    id: 'cat-web-1',
    name: 'Printer Inks',
    name_si: 'මුද්‍රණ තීන්ත',
    parent_id: null,
    icon: 'Tag',
    color: '#DB2777',
    display_order: 2,
    is_active: true,
    is_archived: false,
    version: 1,
    updated_at: new Date().toISOString(),
  });
  assert.equal(catApplied, true);

  const prodCreatedOnline = sync.reconcileRemoteProduct({
    id: 'prod-web-1',
    name: 'Epson 003 Black Ink',
    name_si: 'එප්සන් තීන්ත',
    sku: 'EP-003-BK',
    barcode: '4799990001112',
    category_id: 'cat-web-1',
    purchase_price_cents: 150000,
    retail_price_cents: 220000,
    stock_qty: 20,
    min_stock_level: 5,
    is_active: true,
    version: 1,
    updated_at: new Date().toISOString(),
  });
  assert.equal(prodCreatedOnline, true);
  assert.equal(inv.findByBarcode('4799990001112')?.retailPriceCents, 220000);

  // Web edits price online (version 2)
  sync.reconcileRemoteProduct({
    id: 'prod-web-1',
    name: 'Epson 003 Black Ink (Genuine)',
    name_si: 'එප්සන් තීන්ත',
    sku: 'EP-003-BK',
    barcode: '4799990001112',
    category_id: 'cat-web-1',
    purchase_price_cents: 155000,
    retail_price_cents: 245000,
    stock_qty: 999, // Must be ignored on existing product metadata update!
    min_stock_level: 5,
    is_active: true,
    version: 2,
    updated_at: new Date(Date.now() + 1000).toISOString(),
  });
  const afterEdit = inv.findByBarcode('4799990001112')!;
  assert.equal(afterEdit.retailPriceCents, 245000);
  assert.equal(afterEdit.name, 'Epson 003 Black Ink (Genuine)');
  assert.equal(afterEdit.stockQty, 20); // Stock NOT overwritten by LWW metadata update!

  // Test E & F & G (Stock Delta): Offline POS sells 3 units -> Restart DB -> Remote +10 adjustment -> Final stock = 27 (never corrupted!)
  const offlineSale = billing.commitSale(admin.user, {
    counterNumber: 'Counter 1',
    shiftId: null,
    customerId: null,
    customerNameSnapshot: 'Walk-in',
    customerPhoneSnapshot: null,
    customerAddressSnapshot: null,
    lines: [
      {
        lineId: 'l-off-1',
        itemType: 'PRODUCT',
        productId: 'prod-web-1',
        serviceId: null,
        sku: 'EP-003-BK',
        barcode: '4799990001112',
        name: afterEdit.name,
        nameSi: afterEdit.nameSi,
        qty: 3,
        unitPriceCents: 245000,
        costPriceCents: 155000,
        discountType: 'PERCENT',
        discountValue: 0,
      },
    ],
    billDiscountType: 'PERCENT',
    billDiscountValue: 0,
    paymentMethod: 'CASH',
    payments: [{ method: 'CASH', amountCents: 735000 }],
    cashReceivedCents: 735000,
    generateInvoice: true,
  });
  assert.equal(inv.findByBarcode('4799990001112')?.stockQty, 17);

  // Restart Desktop DB simulation
  db.close();
  const db2 = new LocalDatabase(dbPath);
  const inv2 = new InventoryService(db2);
  sync = new SyncService(db2, '1.0.0');
  const pendingOutboxCount = Number(db2.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status = 'PENDING'").get()?.c ?? 0);
  assert.ok(pendingOutboxCount >= 2); // SALE + STOCK_MOVEMENT survived restart

  // Inbound remote Web POS stock adjustment (+10) & remote expense while offline
  sync.reconcileRemoteStockMovement({
    id: 'sm-web-adj-1',
    product_id: 'prod-web-1',
    movement_type: 'PURCHASE',
    qty_change: 10,
    unit_cost_cents: 155000,
    reason: 'Web Receiving PO-99',
    performed_by: 'Web Admin',
    created_at: new Date().toISOString(),
  });
  // Idempotent repeat of same movement must NOT double add
  assert.equal(sync.reconcileRemoteStockMovement({
    id: 'sm-web-adj-1',
    product_id: 'prod-web-1',
    movement_type: 'PURCHASE',
    qty_change: 10,
    created_at: new Date().toISOString(),
  }), false);
  // Idempotent repeat of offline sale must NOT duplicate
  assert.equal(sync.reconcileRemoteSale({ id: offlineSale.id, bill_number: offlineSale.billNumber, status: 'COMPLETED' }), false);
  assert.equal(inv2.findByBarcode('4799990001112')?.stockQty, 27); // Exact mathematical delta: 20 - 3 + 10 = 27

  // Test G (Metadata Conflict Detection & Deterministic Resolution)
  // Desktop edits product locally (version bumps to 3 + pending outbox)
  inv2.upsertProduct(admin.user, {
    id: 'prod-web-1',
    name: 'Epson 003 Ink Local Rename',
    nameSi: afterEdit.nameSi,
    sku: 'EP-003-BK',
    barcode: '4799990001112',
    categoryId: 'cat-web-1',
    brandId: null,
    supplierId: null,
    purchasePriceCents: 155000,
    retailPriceCents: 250000,
    wholesalePriceCents: null,
    stockQty: 27,
    minStockLevel: 5,
    unitOfMeasure: 'pcs',
    size: '',
    colour: '',
    variantGroup: '',
    imageDataUrl: null,
    isFrequentlySold: true,
    isActive: true,
  });

  // Web also edited same product concurrently (version 3, last_modified_by: 'web-admin')
  sync.reconcileRemoteProduct({
    id: 'prod-web-1',
    name: 'Epson 003 Ink Web Rename',
    name_si: afterEdit.nameSi,
    sku: 'EP-003-BK',
    barcode: '4799990001112',
    category_id: 'cat-web-1',
    purchase_price_cents: 155000,
    retail_price_cents: 260000,
    stock_qty: 27,
    min_stock_level: 5,
    is_active: true,
    version: 3,
    last_modified_by: 'web-admin',
    updated_at: new Date(Date.now() + 2000).toISOString(),
  });

  const conflicts = sync.listConflicts().filter((c) => c.resolutionStatus === 'OPEN');
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]?.entityType, 'PRODUCT');

  // Resolve in favor of Web Admin -> local price updates to 260000 deterministically
  sync.resolveConflict(conflicts[0]!.id, 'RESOLVED_REMOTE', admin.user.fullName);
  assert.equal(sync.listConflicts().filter((c) => c.resolutionStatus === 'OPEN').length, 0);
  assert.equal(inv2.findByBarcode('4799990001112')?.retailPriceCents, 260000);
  assert.equal(inv2.findByBarcode('4799990001112')?.stockQty, 27);

  sync.stop();
  db2.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('V10.0 Storage, Compressed GZIP Backups, GFS Retention, External Drive Copy, Pre-Migration Snapshot & Safe Cleanup', async () => {
  const { tmpDir, dbPath, backupDir, db } = createIsolatedEnv();
  const usbDir = path.join(tmpDir, 'usb-backup');
  const docsDir = path.join(tmpDir, 'documents');
  fs.mkdirSync(usbDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });

  const auth = new AuthService(db);
  const admin = auth.completeSetupWizard({
    fullName: 'Owner Frency',
    username: 'owner',
    password: 'StrongPassword123',
    pin: '1234',
    businessName: 'Frency World',
    address: 'Galle',
    phone: '076 289 2757',
    whatsapp: '+94762892757',
    counterNumber: 'Counter 1',
  });
  const ops = new OperationsService(db);
  const inv = new InventoryService(db);
  const billing = new BillingService(db);

  ops.updateSettings(admin.user, {
    usbBackupPath: usbDir,
    backupRetentionDaily: 2,
    backupRetentionWeekly: 1,
    backupRetentionMonthly: 1,
    storageWarningThresholdPercent: 85,
  });

  // Image dedup / hi-res kept locally vs cloud-safe outbox
  const p = inv.upsertProduct(admin.user, {
    name: 'Premium A4 Rim',
    nameSi: 'A4 කඩදාසි',
    sku: 'A4-80G',
    barcode: '4790001122334',
    categoryId: 'cat-stationery',
    brandId: null,
    supplierId: null,
    purchasePriceCents: 180000,
    retailPriceCents: 220000,
    wholesalePriceCents: null,
    stockQty: 30,
    minStockLevel: 5,
    unitOfMeasure: 'rim',
    size: 'A4',
    colour: 'White',
    variantGroup: '',
    imageDataUrl: 'data:image/png;base64,' + 'A'.repeat(200), // High-res local image
    thumbnailDataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
    thumbnailHash: 'deadbeef1234567890abcdef12345678',
    thumbnailUrl: null,
    isFrequentlySold: true,
    isActive: true,
  });
  assert.ok(p.imageDataUrl?.startsWith('data:image/png'));
  const prodOutbox = db.prepare("SELECT payload_json FROM sync_outbox WHERE entity_type = 'PRODUCT' AND entity_id = ? ORDER BY created_at DESC LIMIT 1").get(p.id);
  const parsedOutbox = JSON.parse(String(prodOutbox?.payload_json));
  assert.equal('imageDataUrl' in parsedOutbox, false); // High-res local image NEVER enters sync outbox
  assert.equal(parsedOutbox.thumbnailHash, 'deadbeef1234567890abcdef12345678');

  const sale = billing.commitSale(admin.user, {
    counterNumber: 'Counter 1',
    shiftId: null,
    customerId: null,
    customerNameSnapshot: 'Walk-in',
    customerPhoneSnapshot: null,
    customerAddressSnapshot: null,
    lines: [{
      lineId: 'l-v10', itemType: 'PRODUCT', productId: p.id, serviceId: null,
      sku: p.sku, barcode: p.barcode, name: p.name, nameSi: p.nameSi, qty: 2,
      unitPriceCents: 220000, costPriceCents: 180000, discountType: 'PERCENT', discountValue: 0,
    }],
    billDiscountType: 'PERCENT',
    billDiscountValue: 0,
    paymentMethod: 'CASH',
    payments: [{ method: 'CASH', amountCents: 440000 }],
    cashReceivedCents: 440000,
    generateInvoice: true,
  });

  // 1. Compressed .db.gz backup + USB secondary copy + SHA-256 checksum
  const backup = new BackupService(db, backupDir, undefined, undefined, docsDir);
  const bak = await backup.createBackup(admin.user.fullName, 'MANUAL');
  assert.ok(bak.filePath.endsWith('.db.gz'));
  assert.equal(bak.compressed, true);
  assert.equal(backup.verifyBackupFile(bak.filePath, bak.checksum).valid, true);
  assert.equal(fs.existsSync(path.join(usbDir, path.basename(bak.filePath))), true);

  // Encrypted + compressed (.db.gz.enc) backup roundtrip
  const encBak = await backup.createBackup(admin.user.fullName, 'MANUAL', { encryptPassphrase: 'TestSecret99!' });
  assert.ok(encBak.filePath.endsWith('.db.gz.enc'));
  assert.equal(backup.verifyBackupFile(encBak.filePath, encBak.checksum).valid, true);

  // 2. Restore compressed backup into isolated WAL-checkpointed DB and confirm sales preserved
  const restoreTarget = path.join(tmpDir, 'restore-target.db');
  await db.backupTo(restoreTarget);
  const isolatedRestoreDb = new LocalDatabase(restoreTarget);
  const restoreSvc = new BackupService(isolatedRestoreDb, backupDir);
  await restoreSvc.restoreFromBackup(admin.user, bak.filePath);
  const verifiedRestored = new LocalDatabase(restoreTarget);
  assert.equal(new BillingService(verifiedRestored).getSaleById(sale.id).grandTotalCents, 440000);
  verifiedRestored.close();

  // 3. Measured storage stats & lossless gzip compression savings
  const stats = backup.getStorageStats(1, null, null);
  const rawSnapshotBytes = zlib.gunzipSync(fs.readFileSync(bak.filePath)).length;
  assert.ok(stats.dbSizeBytes > 0);
  assert.ok(stats.diskFreeBytes > 0);
  assert.ok(stats.backupFileCount >= 2);
  assert.ok(bak.sizeBytes < rawSnapshotBytes);
  assert.equal(stats.warningThresholdPercent, 85);
  console.log(`[V10-MEASURED] sqliteFile=${stats.dbSizeBytes}B rawBackup=${rawSnapshotBytes}B gzBackup=${bak.sizeBytes}B encBackup=${encBak.sizeBytes}B bakFolder=${stats.backupFolderSizeBytes}B diskFreeGB=${(stats.diskFreeBytes / (1024 ** 3)).toFixed(2)}`);

  // 4. Safe Cleanup removes old temp doc + synced old outbox ONLY, preserving ALL sales & financial records
  const oldTmpPdf = path.join(docsDir, 'temp-old.tmp.pdf');
  fs.writeFileSync(oldTmpPdf, 'temporary-cache');
  const oldSyncedId = 'old-synced-1';
  db.prepare("INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at, synced_at) VALUES (?, 'PRODUCT', 'x', 'UPSERT', 1, '{}', 'SYNCED', '2025-01-01T00:00:00Z', '2025-01-01T00:00:00Z')").run(oldSyncedId);

  const cleanRes = backup.runSafeCleanup(admin.user);
  assert.equal(fs.existsSync(oldTmpPdf), false);
  assert.ok(cleanRes.prunedSyncOutboxRows >= 1);
  assert.equal(billing.getSaleById(sale.id).grandTotalCents, 440000); // Sales strictly untouched!

  // 5. Verified automatic pre-migration SQLite snapshot (VACUUM INTO) when upgrading existing v4 DB -> v5
  const migRoot = path.join(tmpDir, 'premig');
  const migDbPath = path.join(migRoot, 'data', 'v4.db');
  const v4Db = new LocalDatabase(migDbPath);
  v4Db.exec(`
    CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
    CREATE TABLE business_settings (id TEXT PRIMARY KEY);
    CREATE TABLE products (id TEXT PRIMARY KEY);
    CREATE TABLE backup_records (id TEXT PRIMARY KEY);
    CREATE TABLE services (id TEXT PRIMARY KEY);
    CREATE TABLE cashier_shifts (id TEXT PRIMARY KEY);
    INSERT INTO schema_migrations (version, name, applied_at) VALUES
      (1, 'initial_pos_erp_schema', '2026-01-01T00:00:00Z'),
      (2, 'v6_thermal_printing_and_branding_fields', '2026-01-01T00:00:00Z'),
      (3, 'v8_updates_and_runtime_settings', '2026-01-01T00:00:00Z'),
      (4, 'v9_bidirectional_sync_conflicts_and_credit', '2026-01-01T00:00:00Z');
  `);
  runMigrations(v4Db);
  const migBackups = fs.readdirSync(path.join(migRoot, 'backups'));
  assert.ok(migBackups.some((f) => f.startsWith('pre-migration-') && f.endsWith('.db')));
  v4Db.close();

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('V11.0 Unified Services, Cash Shifts & Cash Movements Bidirectional Reconciliation', () => {
  const { tmpDir, db } = createIsolatedEnv();
  const auth = new AuthService(db);
  const admin = auth.completeSetupWizard({
    fullName: 'Owner Frency',
    username: 'owner',
    password: 'StrongPassword123',
    pin: '1234',
    businessName: 'Frency World',
    address: 'Galle',
    phone: '076 289 2757',
    whatsapp: '+94762892757',
    counterNumber: 'Counter 1',
  });
  const inv = new InventoryService(db);
  const ops = new OperationsService(db);
  const sync = new SyncService(db, '1.0.0');

  // Local Service upsert emits SERVICE outbox event
  inv.upsertService({
    name: 'A4 Color Print',
    nameSi: 'වර්ණ මුද්‍රණය',
    code: 'PRT-CLR',
    category: 'Printing',
    pricingUnit: 'PAGE',
    defaultPriceCents: 10000,
    costEstimateCents: 2500,
    materialProductId: null,
    materialQtyPerUnit: 0,
    isActive: true,
  });
  assert.ok(db.prepare("SELECT id FROM sync_outbox WHERE entity_type = 'SERVICE'").get());

  // Local Cash Shift open + Cash In + close emit CASH_SHIFT and CASH_MOVEMENT outbox events
  const sh = ops.openShift(admin.user, 'Counter 1', 500000);
  ops.addCashMovement(admin.user, String(sh.id), 'CASH_IN', 250000, 'Float top-up');
  ops.closeShift(admin.user, String(sh.id), 750000, 'Clean close');
  assert.equal(db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE entity_type = 'CASH_SHIFT'").get()?.c, 2);
  assert.equal(db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE entity_type = 'CASH_MOVEMENT'").get()?.c, 1);

  // Remote Web service & remote Web cash shift + movement reconcile cleanly & idempotently
  const srvApplied = sync.reconcileRemoteService({
    id: 'srv-web-1',
    name: 'Spiral Binding',
    name_si: 'බයින්ඩින්',
    code: 'BIND-SP',
    category: 'Binding',
    pricing_unit: 'ITEM',
    default_price_cents: 25000,
    cost_estimate_cents: 6000,
    material_product_id: null,
    material_qty_per_unit: 0,
    is_active: true,
    version: 1,
    updated_at: '2026-12-06T05:00:00.000Z',
  });
  assert.equal(srvApplied, true);
  assert.ok(inv.listServices().some((s) => s.code === 'BIND-SP'));

  const shApplied = sync.reconcileRemoteCashShift({
    id: 'sh-web-1',
    user_id: admin.user.id,
    user_name: 'Owner Frency',
    counter_number: 'Web Counter',
    status: 'OPEN',
    opening_cash_cents: 300000,
    expected_cash_cents: 300000,
    opened_at: '2026-12-06T05:00:00.000Z',
    version: 1,
    updated_at: '2026-12-06T05:00:00.000Z',
  });
  assert.equal(shApplied, true);
  assert.equal(sync.reconcileRemoteCashMovement({
    id: 'cm-web-1',
    shift_id: 'sh-web-1',
    type: 'CASH_OUT',
    amount_cents: 50000,
    reason: 'Courier',
    recorded_by: 'Owner Frency',
    created_at: '2026-12-06T05:05:00.000Z',
  }), true);
  assert.equal(sync.reconcileRemoteCashMovement({
    id: 'cm-web-1',
    shift_id: 'sh-web-1',
    type: 'CASH_OUT',
    amount_cents: 50000,
    reason: 'Courier',
    recorded_by: 'Owner Frency',
    created_at: '2026-12-06T05:05:00.000Z',
  }), false); // Idempotent duplicate ignored

  sync.stop();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
