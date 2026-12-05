import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalDatabase } from '../../dist-electron/db/sqliteAdapter.js';
import { runMigrations } from '../../dist-electron/db/migrations.js';
import { seedSystemDefaults } from '../../dist-electron/db/seed.js';
import { AuthService } from '../../dist-electron/services/authService.js';
import { InventoryService } from '../../dist-electron/services/inventoryService.js';
import { BillingService } from '../../dist-electron/services/billingService.js';
import { BackupService } from '../../dist-electron/services/backupService.js';

test('end-to-end SQLite auth, inventory deduction, atomic sale, return, stock count, and WAL backup', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'frency-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const backupDir = path.join(tmpDir, 'backups');

  const db = new LocalDatabase(dbPath);
  runMigrations(db);
  seedSystemDefaults(db, backupDir);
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
  assert.equal(adminSession.user.role, 'SUPER_ADMIN');
  assert.equal(auth.hasAnyAdmin(), true);

  const inv = new InventoryService(db);
  const product = inv.upsertProduct(adminSession.user, {
    name: 'Atlas Exercise Book 120P',
    nameSi: 'ඇට්ලස් අභ්‍යාස පොත',
    sku: 'ATL-120',
    barcode: '4791234567890',
    categoryId: 'cat-stationery',
    brandId: null,
    supplierId: null,
    purchasePriceCents: 12000,
    retailPriceCents: 18000,
    wholesalePriceCents: 16000,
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

  const found = inv.findByBarcode('4791234567890');
  assert.equal(found?.id, product.id);

  const billing = new BillingService(db);
  const sale = billing.commitSale(adminSession.user, {
    counterNumber: 'Counter 1',
    shiftId: null,
    customerId: null,
    customerNameSnapshot: null,
    customerPhoneSnapshot: null,
    customerAddressSnapshot: null,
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
        qty: 5,
        unitPriceCents: 18000,
        costPriceCents: 12000,
        discountType: 'FIXED',
        discountValue: 5000,
      },
    ],
    billDiscountType: 'FIXED',
    billDiscountValue: 0,
    paymentMethod: 'CASH',
    payments: [{ method: 'CASH', amountCents: 85000 }],
    cashReceivedCents: 100000,
    generateInvoice: true,
  });

  assert.equal(sale.grandTotalCents, 85000);
  assert.equal(sale.changeGivenCents, 15000);
  assert.ok(sale.invoiceNumber);

  // Stock reduced atomically 50 -> 45
  const afterSaleProduct = inv.findByBarcode('4791234567890');
  assert.equal(afterSaleProduct?.stockQty, 45);

  // Outbox queued for Supabase sync
  const outbox = db.prepare("SELECT COUNT(*) as cnt FROM sync_outbox WHERE status = 'PENDING'").get();
  assert.ok(Number(outbox?.cnt) >= 2);

  // Return 2 items -> stock restored 45 -> 47
  billing.processReturn(adminSession.user, {
    saleId: sale.id,
    items: [{ saleItemId: sale.items[0]!.id, qty: 2, restoreStock: true }],
    refundMethod: 'CASH',
    reason: 'Customer exchanged size',
  });
  assert.equal(inv.findByBarcode('4791234567890')?.stockQty, 47);

  // WAL-safe backup + verification
  const backup = new BackupService(db, backupDir);
  const bakRes = await backup.createBackup('Owner Frency', 'MANUAL');
  assert.equal(backup.verifyBackupFile(bakRes.filePath, bakRes.checksum).valid, true);

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
