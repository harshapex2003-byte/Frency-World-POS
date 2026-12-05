import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  LoginSchema,
  ProductUpsertSchema,
  SaleCommitSchema,
  SetupWizardSchema,
  type Permission,
} from '@frency/shared';
import { LocalDatabase } from './db/sqliteAdapter';
import { runMigrations } from './db/migrations';
import { seedSystemDefaults } from './db/seed';
import { AuthService } from './services/authService';
import { BillingService } from './services/billingService';
import { InventoryService } from './services/inventoryService';
import { OperationsService } from './services/operationsService';
import { PrinterService } from './services/printerService';
import { BackupService } from './services/backupService';
import { SyncService } from './services/syncService';
import { UpdateService } from './services/updateService';

let mainWindow: BrowserWindow | null = null;
let db: LocalDatabase;
let authService: AuthService;
let billingService: BillingService;
let inventoryService: InventoryService;
let operationsService: OperationsService;
let printerService: PrinterService;
let backupService: BackupService;
let syncService: SyncService;
let updateService: UpdateService;
let dbIntegrityResult: { ok: boolean; message: string } = { ok: true, message: 'ok' };

function initializeBackend() {
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'data', 'frency-world.db');
  const defaultBackupDir = path.join(userDataDir, 'backups');
  const pdfDir = path.join(userDataDir, 'documents');
  const mediaDir = path.join(userDataDir, 'media');

  db = new LocalDatabase(dbPath);
  dbIntegrityResult = db.checkIntegrity();
  runMigrations(db);
  seedSystemDefaults(db, defaultBackupDir);

  authService = new AuthService(db);
  billingService = new BillingService(db);
  inventoryService = new InventoryService(db);
  operationsService = new OperationsService(db);
  printerService = new PrinterService(db, pdfDir);
  syncService = new SyncService(db, app.getVersion());
  syncService.setHooks({
    onStatusChanged: (st) => {
      mainWindow?.webContents.send('sync:statusChanged', st);
    },
    onDataUpdated: (entities) => {
      mainWindow?.webContents.send('sync:dataUpdated', entities);
    },
    onRemotePrintJob: async (job) => {
      const settings = operationsService.getSettings();
      const systemActor = {
        id: 'remote-admin',
        username: 'web-admin',
        fullName: job.requested_by || 'Web Admin Remote Print',
        role: 'SUPER_ADMIN' as const,
        permissions: [],
        isActive: true,
        hasPin: false,
        lastLoginAt: null,
        createdAt: job.created_at,
        updatedAt: job.created_at,
      };
      if (job.doc_type === 'A4_INVOICE' && job.sale_id) {
        const sale = billingService.getSaleById(job.sale_id);
        return printerService.printA4Invoice(systemActor, { settings, sale }, settings.defaultA4Printer);
      }
      if (job.doc_type === 'PAYMENT_RECEIPT' && job.payload_json?.payment) {
        return printerService.printCustomerPaymentThermal(
          {
            settings,
            payment: job.payload_json.payment as Parameters<typeof printerService.printCustomerPaymentThermal>[0]['payment'],
            language: settings.defaultLanguage,
          },
          job.paper_size || settings.defaultPaperSize,
          settings.defaultReceiptPrinter,
          settings.silentPrintReceipt
        );
      }
      if (job.sale_id) {
        const sale = billingService.getSaleById(job.sale_id);
        return printerService.printThermalReceipt(
          systemActor,
          { settings, sale, language: settings.defaultLanguage },
          {
            paperSize: job.paper_size || settings.defaultPaperSize,
            printerName: settings.defaultReceiptPrinter,
            copies: job.copies || settings.receiptCopies,
            silent: settings.silentPrintReceipt,
            openCashDrawer: sale.paymentMethod === 'CASH' && settings.openCashDrawerOnCash,
            autoCut: settings.autoCutReceipt,
          }
        );
      }
      const html = String(job.payload_json?.html || '');
      if (!html) return { success: false, error: 'Missing print payload or sale_id' };
      return printerService.printThermalHtmlDirect(
        html,
        job.paper_size || settings.defaultPaperSize,
        settings.defaultReceiptPrinter,
        settings.silentPrintReceipt
      );
    },
  });
  backupService = new BackupService(
    db,
    defaultBackupDir,
    async () => {
      initializeBackend();
    },
    mediaDir,
    pdfDir
  );
  updateService = new UpdateService(db, backupService, () => mainWindow);
  updateService.setHooks({
    onTelemetrySync: (telemetry) => {
      syncService.setUpdateTelemetry(telemetry);
      syncService.scheduleImmediateSync();
    },
  });

  backupService.startScheduler();
  syncService.start();
  updateService.start();
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    title: 'Frency World Smart POS & ERP Pro',
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.maximize();

  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
    mainWindow.loadURL(devUrl).catch(() => {
      mainWindow?.loadFile(path.join(__dirname, '../dist/index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function registerIpcHandlers() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    userDataPath: app.getPath('userData'),
    dbPath: db.filePath,
    integrity: dbIntegrityResult,
  }));

  // Auth & Setup
  ipcMain.handle('auth:needsSetup', () => !authService.hasAnyAdmin());
  ipcMain.handle('auth:completeSetup', (_e, raw) => {
    const parsed = SetupWizardSchema.parse(raw);
    const res = authService.completeSetupWizard(parsed);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('auth:login', (_e, raw) => {
    const parsed = LoginSchema.parse(raw);
    const settings = operationsService.getSettings();
    return authService.login(parsed, settings.deviceId);
  });
  ipcMain.handle('auth:loginByPin', (_e, pin: string) => {
    const settings = operationsService.getSettings();
    return authService.loginByPin(String(pin), settings.deviceId);
  });
  ipcMain.handle('auth:logout', (_e, token: string) => {
    authService.logout(token);
    return true;
  });
  ipcMain.handle('auth:me', (_e, token: string) => authService.getSession(token));
  ipcMain.handle('auth:verifyApproverPin', (_e, token: string, pin: string, perm: Permission) => {
    authService.getSession(token);
    return authService.verifyApproverPin(pin, perm);
  });
  ipcMain.handle('auth:listUsers', (_e, token: string) => {
    authService.requirePermission(token, 'users.manage');
    return authService.listUsers();
  });
  ipcMain.handle('auth:upsertUser', (_e, token: string, payload) => {
    const session = authService.requirePermission(token, 'users.manage');
    const res = authService.upsertUser(session.user, payload);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('auth:listLoginHistory', (_e, token: string) => {
    authService.requirePermission(token, 'audit.view');
    return authService.listLoginHistory();
  });

  // Settings
  ipcMain.handle('settings:get', (_e, token?: string) => {
    if (token) authService.getSession(token);
    return operationsService.getSettings();
  });
  ipcMain.handle('settings:update', (_e, token: string, patch) => {
    const session = authService.requirePermission(token, 'settings.manage');
    const res = operationsService.updateSettings(session.user, patch);
    syncService.scheduleImmediateSync();
    return res;
  });

  // Inventory & Stock Counting
  ipcMain.handle('inv:listProducts', (_e, token: string, filters) => {
    authService.requirePermission(token, 'inventory.view');
    return inventoryService.listProducts(filters);
  });
  ipcMain.handle('inv:findByBarcode', (_e, token: string, barcode: string) => {
    authService.getSession(token);
    return inventoryService.findByBarcode(barcode);
  });
  ipcMain.handle('inv:generateBarcode', (_e, token: string) => {
    authService.requirePermission(token, 'inventory.manage');
    return inventoryService.generateUniqueBarcode();
  });
  ipcMain.handle('inv:upsertProduct', (_e, token: string, raw) => {
    const session = authService.requirePermission(token, 'inventory.manage');
    const parsed = ProductUpsertSchema.parse(raw);
    const res = inventoryService.upsertProduct(session.user, parsed);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('inv:adjustStock', (_e, token: string, payload) => {
    const session = authService.requirePermission(token, 'inventory.adjust');
    inventoryService.adjustStock(session.user, payload);
    syncService.scheduleImmediateSync();
    return true;
  });
  ipcMain.handle('inv:receivePurchase', (_e, token: string, payload) => {
    const session = authService.requirePermission(token, 'inventory.manage');
    const res = inventoryService.receivePurchaseStock(session.user, payload);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('inv:listCategories', (_e, token: string, includeArchived?: boolean) => {
    authService.getSession(token);
    return inventoryService.listCategories(Boolean(includeArchived));
  });
  ipcMain.handle('inv:upsertCategory', (_e, token: string, payload: unknown) => {
    authService.requirePermission(token, 'inventory.manage');
    const res =
      typeof payload === 'string'
        ? inventoryService.upsertCategory({ name: payload })
        : inventoryService.upsertCategory(payload as Parameters<typeof inventoryService.upsertCategory>[0]);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('inv:archiveCategory', (_e, token: string, id: string, archive: boolean) => {
    authService.requirePermission(token, 'inventory.manage');
    inventoryService.archiveCategory(id, archive);
    syncService.scheduleImmediateSync();
    return inventoryService.listCategories(true);
  });
  ipcMain.handle('inv:reassignCategoryProducts', (_e, token: string, fromId: string, toId: string | null) => {
    authService.requirePermission(token, 'inventory.manage');
    const changed = inventoryService.reassignCategoryProducts(fromId, toId);
    syncService.scheduleImmediateSync();
    return changed;
  });
  ipcMain.handle('inv:listBrands', (_e, token: string) => {
    authService.getSession(token);
    return inventoryService.listBrands();
  });
  ipcMain.handle('inv:upsertBrand', (_e, token: string, name: string) => {
    authService.requirePermission(token, 'inventory.manage');
    inventoryService.upsertBrand(name);
    return inventoryService.listBrands();
  });
  ipcMain.handle('inv:listServices', (_e, token: string) => {
    authService.getSession(token);
    return inventoryService.listServices();
  });
  ipcMain.handle('inv:upsertService', (_e, token: string, payload) => {
    authService.requirePermission(token, 'services.manage');
    inventoryService.upsertService(payload);
    return inventoryService.listServices();
  });
  ipcMain.handle('inv:listMovements', (_e, token: string) => {
    authService.requirePermission(token, 'inventory.view');
    return inventoryService.listStockMovements();
  });
  ipcMain.handle('inv:importProductsFile', async (_e, token: string) => {
    const session = authService.requirePermission(token, 'inventory.manage');
    const res = await dialog.showOpenDialog(mainWindow!, {
      filters: [{ name: 'Spreadsheets', extensions: ['csv', 'xlsx', 'xls'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { imported: 0 };
    const wb = XLSX.readFile(res.filePaths[0]!);
    const sheet = wb.Sheets[wb.SheetNames[0]!]!;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
    let imported = 0;
    for (const r of rows) {
      const name = String(r.name || r.Name || '').trim();
      const sku = String(r.sku || r.SKU || `SKU-${Date.now()}-${imported}`).trim();
      if (!name) continue;
      inventoryService.upsertProduct(session.user, {
        name,
        nameSi: String(r.nameSi || r.name_si || ''),
        sku,
        barcode: String(r.barcode || r.Barcode || ''),
        categoryId: null,
        brandId: null,
        supplierId: null,
        purchasePriceCents: Math.round(Number(r.purchasePrice || r.purchase_price || 0) * 100),
        retailPriceCents: Math.round(Number(r.retailPrice || r.retail_price || 0) * 100),
        wholesalePriceCents: null,
        stockQty: Number(r.stockQty || r.stock || 0),
        minStockLevel: Number(r.minStock || 5),
        unitOfMeasure: String(r.unit || 'pcs'),
        size: String(r.size || ''),
        colour: String(r.colour || ''),
        variantGroup: '',
        imageDataUrl: null,
        isFrequentlySold: false,
        isActive: true,
      });
      imported++;
    }
    return { imported };
  });
  ipcMain.handle('inv:exportProductsFile', async (_e, token: string, format: 'csv' | 'xlsx') => {
    authService.requirePermission(token, 'inventory.view');
    const products = inventoryService.listProducts({ includeInactive: true });
    const exportRows = products.map((p) => ({
      Name: p.name,
      Name_Sinhala: p.nameSi,
      SKU: p.sku,
      Barcode: p.barcode,
      Category: p.categoryName || '',
      Purchase_LKR: (p.purchasePriceCents / 100).toFixed(2),
      Retail_LKR: (p.retailPriceCents / 100).toFixed(2),
      Stock: p.stockQty,
      Min_Stock: p.minStockLevel,
      Unit: p.unitOfMeasure,
    }));
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: `frency-products.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (res.canceled || !res.filePath) return null;
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Products');
    XLSX.writeFile(wb, res.filePath, { bookType: format });
    return res.filePath;
  });

  ipcMain.handle('inv:createStockCount', (_e, token: string, scope: 'ALL' | 'CATEGORY', categoryId: string | null, notes: string) => {
    const session = authService.requirePermission(token, 'inventory.stock_count');
    return inventoryService.createStockCountSession(session.user, scope, categoryId, notes);
  });
  ipcMain.handle('inv:listStockCounts', (_e, token: string) => {
    authService.requirePermission(token, 'inventory.stock_count');
    return inventoryService.listStockCountSessions();
  });
  ipcMain.handle('inv:getStockCountItems', (_e, token: string, sessionId: string) => {
    authService.requirePermission(token, 'inventory.stock_count');
    return inventoryService.getStockCountItems(sessionId);
  });
  ipcMain.handle('inv:updateStockCountItem', (_e, token: string, itemId: string, countedQty: number, damagedQty: number, reason: string) => {
    authService.requirePermission(token, 'inventory.stock_count');
    inventoryService.updateStockCountItem(itemId, countedQty, damagedQty, reason);
    return true;
  });
  ipcMain.handle('inv:submitStockCount', (_e, token: string, sessionId: string) => {
    authService.requirePermission(token, 'inventory.stock_count');
    inventoryService.submitStockCountSession(sessionId);
    return true;
  });
  ipcMain.handle('inv:approveStockCount', (_e, token: string, sessionId: string, approve: boolean) => {
    const session = authService.requirePermission(token, 'inventory.approve');
    inventoryService.approveStockCountSession(session.user, sessionId, approve);
    syncService.scheduleImmediateSync();
    return true;
  });

  // POS & Billing
  ipcMain.handle('pos:commitSale', (_e, token: string, raw) => {
    const session = authService.requirePermission(token, 'pos.sell');
    const parsed = SaleCommitSchema.parse(raw);
    const res = billingService.commitSale(session.user, parsed);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('pos:ensureInvoice', (_e, token: string, saleId: string) => {
    const session = authService.requirePermission(token, 'pos.invoice.generate');
    const res = billingService.ensureInvoiceForSale(session.user, saleId);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('pos:processReturn', (_e, token: string, payload) => {
    const session = authService.requirePermission(token, 'pos.return.process');
    const res = billingService.processReturn(session.user, payload);
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('pos:listSales', (_e, token: string, filters) => {
    authService.requirePermission(token, 'pos.history.view');
    return billingService.listSales(filters);
  });
  ipcMain.handle('pos:getSale', (_e, token: string, saleId: string) => {
    authService.requirePermission(token, 'pos.history.view');
    return billingService.getSaleById(saleId);
  });
  ipcMain.handle('pos:getSaleAuditHistory', (_e, token: string, saleId: string) => {
    authService.requirePermission(token, 'pos.history.view');
    return billingService.getSaleAuditHistory(saleId);
  });
  ipcMain.handle('pos:saveDraft', (_e, token: string, counterNumber: string, payload) => {
    const session = authService.getSession(token);
    billingService.saveDraft(session.user.id, counterNumber, payload);
    return true;
  });
  ipcMain.handle('pos:loadDraft', (_e, token: string, counterNumber: string) => {
    const session = authService.getSession(token);
    return billingService.loadDraft(session.user.id, counterNumber);
  });
  ipcMain.handle('pos:holdBill', (_e, token: string, customerId: string | null, customerName: string | null, payload) => {
    const session = authService.requirePermission(token, 'pos.hold_resume');
    return billingService.holdBill(session.user.id, customerId, customerName, payload);
  });
  ipcMain.handle('pos:listHeldBills', (_e, token: string) => {
    authService.requirePermission(token, 'pos.hold_resume');
    return billingService.listHeldBills();
  });
  ipcMain.handle('pos:deleteHeldBill', (_e, token: string, id: string) => {
    authService.requirePermission(token, 'pos.hold_resume');
    billingService.deleteHeldBill(id);
    return true;
  });

  // Operations, Shifts, Expenses, Dashboards, Reports
  ipcMain.handle('ops:listCustomers', (_e, token: string, search?: string) => {
    authService.getSession(token);
    return operationsService.listCustomers(search);
  });
  ipcMain.handle('ops:upsertCustomer', (_e, token: string, payload) => {
    authService.requirePermission(token, 'customers.manage');
    return operationsService.upsertCustomer(payload);
  });
  ipcMain.handle(
    'ops:recordCustomerPayment',
    (
      _e,
      token: string,
      customerId: string,
      amountCents: number,
      method: 'CASH' | 'CARD' | 'BANK_TRANSFER',
      ref: string,
      saleId?: string | null,
      notes?: string
    ) => {
      const session = authService.requirePermission(token, 'customers.manage');
      const rec = operationsService.recordCustomerPayment(session.user, customerId, amountCents, method, ref, saleId, notes);
      syncService.scheduleImmediateSync();
      return rec;
    }
  );
  ipcMain.handle('ops:listCustomerPayments', (_e, token: string, customerId?: string) => {
    authService.getSession(token);
    return operationsService.listCustomerPayments(customerId);
  });
  ipcMain.handle('ops:getCustomerStatement', (_e, token: string, customerId: string) => {
    authService.getSession(token);
    return operationsService.getCustomerStatement(customerId);
  });
  ipcMain.handle('ops:getCreditAging', (_e, token: string) => {
    authService.requirePermission(token, 'reports.view');
    return operationsService.getCreditAging();
  });
  ipcMain.handle('ops:getRangeSummary', (_e, token: string, fromIso: string, toIso: string) => {
    const session = authService.requirePermission(token, 'reports.view');
    const includeConfidential = session.user.role === 'SUPER_ADMIN' || session.user.role === 'SUPERVISOR';
    return operationsService.getRangeFinancialSummary(fromIso, toIso, includeConfidential);
  });
  ipcMain.handle('ops:listSuppliers', (_e, token: string) => {
    authService.getSession(token);
    return operationsService.listSuppliers();
  });
  ipcMain.handle('ops:upsertSupplier', (_e, token: string, payload) => {
    authService.requirePermission(token, 'suppliers.manage');
    return operationsService.upsertSupplier(payload);
  });
  ipcMain.handle('ops:getActiveShift', (_e, token: string) => {
    const session = authService.getSession(token);
    return operationsService.getActiveShift(session.user.id);
  });
  ipcMain.handle('ops:openShift', (_e, token: string, counterNumber: string, openingCashCents: number) => {
    const session = authService.requirePermission(token, 'cash.shift');
    return operationsService.openShift(session.user, counterNumber, openingCashCents);
  });
  ipcMain.handle('ops:addCashMovement', (_e, token: string, shiftId: string, type: 'CASH_IN' | 'CASH_OUT', amountCents: number, reason: string) => {
    const session = authService.requirePermission(token, 'cash.shift');
    operationsService.addCashMovement(session.user, shiftId, type, amountCents, reason);
    return true;
  });
  ipcMain.handle('ops:closeShift', (_e, token: string, shiftId: string, actualCashCents: number, notes: string) => {
    const session = authService.requirePermission(token, 'cash.shift');
    return operationsService.closeShift(session.user, shiftId, actualCashCents, notes);
  });
  ipcMain.handle('ops:listShifts', (_e, token: string) => {
    authService.requirePermission(token, 'cash.shift');
    return operationsService.listShifts();
  });
  ipcMain.handle('ops:addExpense', (_e, token: string, payload) => {
    const session = authService.requirePermission(token, 'cash.expenses');
    operationsService.addExpense(session.user, payload);
    syncService.scheduleImmediateSync();
    return true;
  });
  ipcMain.handle('ops:listExpenses', (_e, token: string) => {
    authService.requirePermission(token, 'cash.expenses');
    return operationsService.listExpenses();
  });
  ipcMain.handle('ops:getDashboard', (_e, token: string) => {
    const session = authService.getSession(token);
    return operationsService.getDashboardMetrics(session.user);
  });
  ipcMain.handle('ops:runReport', (_e, token: string, reportType: string, fromIso: string, toIso: string) => {
    const session = authService.requirePermission(token, 'reports.view');
    return operationsService.runReport(reportType, fromIso, toIso, session.user);
  });
  ipcMain.handle('ops:exportReport', async (_e, token: string, title: string, rows: Record<string, unknown>[], format: 'csv' | 'xlsx') => {
    authService.requirePermission(token, 'reports.export');
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: `${title.toLowerCase().replace(/\s+/g, '-')}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (res.canceled || !res.filePath) return null;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, res.filePath, { bookType: format });
    return res.filePath;
  });
  ipcMain.handle('ops:listAuditLogs', (_e, token: string) => {
    authService.requirePermission(token, 'audit.view');
    return operationsService.listAuditLogs();
  });

  // Hardware & Documents
  ipcMain.handle('hw:listPrinters', async (_e, token: string) => {
    authService.getSession(token);
    if (!mainWindow) return [];
    return printerService.listWindowsPrinters(mainWindow);
  });
  ipcMain.handle('hw:printThermal', async (_e, token: string, saleId: string, options) => {
    const session = authService.getSession(token);
    const settings = operationsService.getSettings();
    const sale = billingService.getSaleById(saleId);
    return printerService.printThermalReceipt(
      session.user,
      { settings, sale, isReprint: options?.isReprint, copyNumber: options?.copyNumber, language: options?.language },
      {
        paperSize: options?.paperSize || settings.defaultPaperSize,
        printerName: options?.printerName ?? settings.defaultReceiptPrinter,
        copies: options?.copies ?? settings.receiptCopies,
        silent: options?.silent ?? settings.silentPrintReceipt,
        openCashDrawer: options?.openCashDrawer ?? (sale.paymentMethod === 'CASH' && settings.openCashDrawerOnCash),
        autoCut: settings.autoCutReceipt,
      }
    );
  });
  ipcMain.handle('hw:printTestThermal', async (_e, token: string, paperSize?: '58mm' | '80mm') => {
    const session = authService.getSession(token);
    const settings = operationsService.getSettings();
    const sz = paperSize || settings.defaultPaperSize;
    const summaryHtml = (await import('@frency/shared')).renderThermalReceiptHtml(
      {
        settings,
        sale: {
          id: 'test',
          billNumber: 'TEST-0001',
          invoiceNumber: null,
          status: 'COMPLETED',
          paymentStatus: 'PAID',
          paymentMethod: 'CASH',
          counterNumber: settings.counterNumber,
          cashierId: session.user.id,
          cashierName: session.user.fullName,
          shiftId: null,
          customerId: null,
          customerName: 'Printer Test',
          customerPhone: null,
          customerAddress: null,
          subtotalCents: 25000,
          itemDiscountCents: 2500,
          billDiscountCents: 0,
          totalDiscountCents: 2500,
          taxAmountCents: 0,
          grandTotalCents: 22500,
          paidAmountCents: 22500,
          outstandingCents: 0,
          cashReceivedCents: 50000,
          changeGivenCents: 27500,
          totalCostCents: 0,
          grossProfitCents: 0,
          notes: null,
          createdAt: new Date().toISOString(),
          items: [
            {
              id: 't1',
              saleId: 'test',
              itemType: 'PRODUCT',
              productId: null,
              serviceId: null,
              sku: 'TEST',
              barcode: '200000000001',
              name: `Printer Test Item (${sz})`,
              nameSi: 'පරීක්ෂණ අයිතමය',
              qty: 1,
              unitPriceCents: 25000,
              costPriceCents: 0,
              originalAmountCents: 25000,
              discountType: 'FIXED',
              discountValue: 2500,
              discountCents: 2500,
              finalAmountCents: 22500,
            },
          ],
          payments: [{ id: 'tp1', saleId: 'test', method: 'CASH', amountCents: 22500, reference: null, createdAt: new Date().toISOString() }],
        },
        language: settings.defaultLanguage,
      },
      sz
    );
    return printerService.printThermalHtmlDirect(summaryHtml, sz, settings.defaultReceiptPrinter, settings.silentPrintReceipt);
  });
  ipcMain.handle('hw:printCustomerPaymentThermal', async (_e, token: string, payment) => {
    authService.getSession(token);
    const settings = operationsService.getSettings();
    return printerService.printCustomerPaymentThermal(
      { settings, payment, language: settings.defaultLanguage },
      settings.defaultPaperSize,
      settings.defaultReceiptPrinter,
      settings.silentPrintReceipt
    );
  });
  ipcMain.handle('hw:generateCustomerPaymentPdf', async (_e, token: string, payment, saveAs?: boolean) => {
    authService.getSession(token);
    const settings = operationsService.getSettings();
    let savePath: string | undefined;
    if (saveAs) {
      const res = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: `${payment.receiptNumber}.pdf`,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      });
      if (res.canceled || !res.filePath) return null;
      savePath = res.filePath;
    }
    return printerService.generateCustomerPaymentPdf({ settings, payment, language: settings.defaultLanguage }, savePath);
  });
  ipcMain.handle('hw:printThermalDailySummary', async (_e, token: string, fromIso: string, toIso: string) => {
    const session = authService.requirePermission(token, 'reports.view');
    const settings = operationsService.getSettings();
    const sum = operationsService.getRangeFinancialSummary(fromIso, toIso, false);
    return printerService.printThermalDailySummary(
      {
        settings,
        dateLabel: `${fromIso.slice(0, 10)} to ${toIso.slice(0, 10)}`,
        printedBy: session.user.fullName,
        totalBills: Number(sum.totalBills),
        totalSalesCents: Number(sum.totalSalesCents),
        totalDiscountsCents: Number(sum.totalDiscountsCents),
        cashSalesCents: Number(sum.cashSalesCents),
        cardSalesCents: Number(sum.cardSalesCents),
        bankSalesCents: Number(sum.bankSalesCents),
        creditIssuedCents: Number(sum.creditIssuedCents),
        creditCollectedCents: Number(sum.creditCollectedCents),
        expensesCents: Number(sum.expensesCents),
        refundsCents: Number(sum.refundsCents),
      },
      settings.defaultPaperSize,
      settings.defaultReceiptPrinter,
      settings.silentPrintReceipt
    );
  });
  ipcMain.handle('hw:generateInvoicePdf', async (_e, token: string, saleId: string, saveAs?: boolean) => {
    const session = authService.requirePermission(token, 'pos.invoice.generate');
    const settings = operationsService.getSettings();
    const sale = billingService.ensureInvoiceForSale(session.user, saleId);
    let savePath: string | undefined;
    if (saveAs) {
      const res = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: `${sale.invoiceNumber || sale.billNumber}.pdf`,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      });
      if (res.canceled || !res.filePath) return null;
      savePath = res.filePath;
    }
    return printerService.generateA4InvoicePdf(session.user, { settings, sale }, savePath);
  });
  ipcMain.handle('hw:printA4Invoice', async (_e, token: string, saleId: string) => {
    const session = authService.requirePermission(token, 'pos.invoice.generate');
    const settings = operationsService.getSettings();
    const sale = billingService.ensureInvoiceForSale(session.user, saleId);
    return printerService.printA4Invoice(session.user, { settings, sale }, settings.defaultA4Printer);
  });
  ipcMain.handle('hw:generateLabelsPdf', async (_e, token: string, items, saveAs?: boolean) => {
    authService.requirePermission(token, 'inventory.labels');
    const settings = operationsService.getSettings();
    let savePath: string | undefined;
    if (saveAs) {
      const res = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: `frency-barcode-labels.pdf`,
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      });
      if (res.canceled || !res.filePath) return null;
      savePath = res.filePath;
    }
    return printerService.generateBarcodeLabelsPdf(
      items,
      settings.labelWidthMm,
      settings.labelHeightMm,
      settings.businessName,
      savePath
    );
  });
  ipcMain.handle('hw:openFile', async (_e, token: string, filePath: string) => {
    authService.getSession(token);
    if (fs.existsSync(filePath)) {
      await printerService.openFileInOs(filePath);
    }
  });
  ipcMain.handle('hw:testCashDrawer', async (_e, token: string, tcpUri: string) => {
    authService.getSession(token);
    await printerService.openCashDrawerTcp(tcpUri);
    return true;
  });
  ipcMain.handle('hw:pickFolder', async (_e, token: string) => {
    authService.getSession(token);
    const res = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'] });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  // Backup & Restore
  ipcMain.handle('bak:createNow', async (_e, token: string, passphrase?: string) => {
    const session = authService.requirePermission(token, 'backup.manage');
    const res = await backupService.createBackup(session.user.fullName, 'MANUAL', { encryptPassphrase: passphrase });
    syncService.scheduleImmediateSync();
    return res;
  });
  ipcMain.handle('bak:list', (_e, token: string) => {
    authService.requirePermission(token, 'backup.manage');
    return backupService.listBackups();
  });
  ipcMain.handle('bak:verify', (_e, token: string, filePath: string, checksum?: string) => {
    authService.requirePermission(token, 'backup.manage');
    return backupService.verifyBackupFile(filePath, checksum);
  });
  ipcMain.handle('bak:restore', async (_e, token: string, filePath?: string, passphrase?: string) => {
    const session = authService.requirePermission(token, 'backup.manage');
    let target = filePath;
    if (!target) {
      const res = await dialog.showOpenDialog(mainWindow!, {
        filters: [{ name: 'Frency Backups', extensions: ['db', 'gz', 'enc'] }],
        properties: ['openFile'],
      });
      if (res.canceled || res.filePaths.length === 0) return false;
      target = res.filePaths[0]!;
    }
    await backupService.restoreFromBackup(session.user, target, passphrase);
    return true;
  });
  ipcMain.handle('bak:getStorageStats', async (_e, token: string) => {
    authService.getSession(token);
    const st = syncService.getStatus();
    const supa = await syncService.fetchSupabaseStorageStats();
    return backupService.getStorageStats(st.pendingCount, st.lastSyncAt, supa);
  });
  ipcMain.handle('bak:runSafeCleanup', (_e, token: string) => {
    const session = authService.requirePermission(token, 'backup.manage');
    return backupService.runSafeCleanup(session.user);
  });

  // Sync
  ipcMain.handle('sync:status', (_e, token: string) => {
    authService.getSession(token);
    return syncService.getStatus();
  });
  ipcMain.handle('sync:syncNow', (_e, token: string) => {
    authService.getSession(token);
    return syncService.syncNow();
  });
  ipcMain.handle('sync:signInCloud', (_e, token: string, email: string, password: string) => {
    authService.requirePermission(token, 'sync.manage');
    return syncService.signInCloudOwner(email, password);
  });
  ipcMain.handle('sync:listConflicts', (_e, token: string) => {
    authService.getSession(token);
    return syncService.listConflicts();
  });
  ipcMain.handle('sync:resolveConflict', (_e, token: string, conflictId: string, choice: 'RESOLVED_LOCAL' | 'RESOLVED_REMOTE') => {
    const session = authService.requirePermission(token, 'sync.manage');
    syncService.resolveConflict(conflictId, choice, session.user.fullName);
    return syncService.listConflicts();
  });

  // Software Updates
  ipcMain.handle('upd:getState', (_e, token: string) => {
    authService.getSession(token);
    return updateService.getState();
  });
  ipcMain.handle('upd:checkNow', (_e, token: string) => {
    authService.getSession(token);
    return updateService.checkForUpdates('manual');
  });
  ipcMain.handle('upd:download', (_e, token: string) => {
    authService.requirePermission(token, 'settings.manage');
    return updateService.downloadUpdate();
  });
  ipcMain.handle('upd:installNow', async (_e, token: string) => {
    authService.requirePermission(token, 'settings.manage');
    await updateService.installUpdateSafely();
    return true;
  });
  ipcMain.handle('upd:updatePrefs', (_e, token: string, patch) => {
    authService.requirePermission(token, 'settings.manage');
    return updateService.updatePrefs(patch);
  });
  ipcMain.handle('upd:setActiveOperationBusy', (_e, token: string, busy: boolean) => {
    authService.getSession(token);
    updateService.setActiveOperationBusy(busy);
    return true;
  });
}

app.whenReady().then(() => {
  initializeBackend();
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  updateService?.stop();
  backupService?.stopScheduler();
  syncService?.stop();
  db?.close();
  if (process.platform !== 'darwin') app.quit();
});
