import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_ROLE_PERMISSIONS } from '@frency/shared';
import { LocalDatabase } from '../../dist-electron/db/sqliteAdapter.js';
import { runMigrations } from '../../dist-electron/db/migrations.js';
import { seedSystemDefaults } from '../../dist-electron/db/seed.js';
import { AuthService } from '../../dist-electron/services/authService.js';
import { InventoryService } from '../../dist-electron/services/inventoryService.js';
import { BillingService } from '../../dist-electron/services/billingService.js';
import { OperationsService } from '../../dist-electron/services/operationsService.js';
import { BackupService } from '../../dist-electron/services/backupService.js';

test('end-to-end V6.0 SQLite auth, categories, Cash+Credit sale, repayments, 3M reports, RBAC, and WAL backup', async () => {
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

  const cashierUser = auth.upsertUser(adminSession.user, {
    username: 'cashier1',
    fullName: 'Cashier One',
    role: 'CASHIER',
    password: 'CashierPassword1',
    pin: '5678',
    permissions: DEFAULT_ROLE_PERMISSIONS.CASHIER,
    isActive: true,
  });

  const inv = new InventoryService(db);
  const ops = new OperationsService(db);
  const billing = new BillingService(db);

  // Dynamic Category Management (subcategory + duplicate guard)
  inv.upsertCategory({
    id: 'cat-sub-books',
    name: 'Exercise Books',
    nameSi: 'අභ්‍යාස පොත්',
    parentId: 'cat-stationery',
    color: '#DB2777',
    displayOrder: 1,
  });
  assert.throws(() => inv.upsertCategory({ name: 'Exercise Books' }), /already exists/);

  const product = inv.upsertProduct(adminSession.user, {
    name: 'Atlas Exercise Book 120P',
    nameSi: 'ඇට්ලස් අභ්‍යාස පොත',
    sku: 'ATL-120',
    barcode: '4791234567890',
    categoryId: 'cat-sub-books',
    brandId: null,
    supplierId: null,
    purchasePriceCents: 30000, // LKR 300
    retailPriceCents: 50000, // LKR 500
    wholesalePriceCents: null,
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

  // Customer for Cash + Credit sale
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

  // Mixed Cash + Credit Sale: Subtotal 5,000 - Disc 500 = 4,500; Cash 3,000; Credit 1,500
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

  // Partial then full credit repayment (must not double-count as sales revenue or change stock)
  const rcp1 = ops.recordCustomerPayment(adminSession.user, cust.id, 100000, 'CASH', 'Part 1', sale.id);
  assert.equal(rcp1.newBalanceCents, 50000);
  const rcp2 = ops.recordCustomerPayment(adminSession.user, cust.id, 50000, 'BANK_TRANSFER', 'Part 2', sale.id);
  assert.equal(rcp2.newBalanceCents, 0);

  const settledSale = billing.getSaleById(sale.id);
  assert.equal(settledSale.paymentStatus, 'PAID');
  assert.equal(settledSale.outstandingCents, 0);
  assert.equal(inv.findByBarcode('4791234567890')?.stockQty, 40);

  // 3-Month Financial Summary separates sales revenue from credit repayments
  const nowIso = new Date().toISOString();
  const sum = ops.getRangeFinancialSummary('2020-01-01T00:00:00.000Z', nowIso, true);
  assert.equal(sum.totalSalesCents, 450000);
  assert.equal(sum.creditCollectedCents, 150000);

  // RBAC: Cashier cannot see confidential profit columns in reports
  const cashierSalesReport = ops.runReport('SALES_SUMMARY', '2020-01-01T00:00:00.000Z', nowIso, cashierUser);
  assert.equal('gross_profit_cents' in (cashierSalesReport[0] || {}), false);

  // Return 2 items -> stock restored 40 -> 42
  billing.processReturn(adminSession.user, {
    saleId: sale.id,
    items: [{ saleItemId: sale.items[0]!.id, qty: 2, restoreStock: true }],
    refundMethod: 'CASH',
    reason: 'Exchange',
  });
  assert.equal(inv.findByBarcode('4791234567890')?.stockQty, 42);

  // WAL-safe backup + verification
  const backup = new BackupService(db, backupDir);
  const bakRes = await backup.createBackup('Owner Frency', 'MANUAL');
  assert.equal(backup.verifyBackupFile(bakRes.filePath, bakRes.checksum).valid, true);

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
