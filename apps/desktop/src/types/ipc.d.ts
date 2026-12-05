import type {
  BusinessSettings,
  Customer,
  Permission,
  Product,
  SaleRecord,
  ServiceItem,
  Supplier,
  UserSummary,
} from '@frency/shared';

export interface AuthSessionDto {
  token: string;
  user: UserSummary;
  loggedInAt: string;
}

export interface SyncStatusDto {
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

export interface FrencyElectronApi {
  getAppInfo(): Promise<{
    version: string;
    userDataPath: string;
    dbPath: string;
    integrity: { ok: boolean; message: string };
  }>;
  auth: {
    needsSetup(): Promise<boolean>;
    completeSetup(payload: unknown): Promise<AuthSessionDto>;
    login(payload: { username: string; password?: string; pin?: string }): Promise<AuthSessionDto>;
    loginByPin(pin: string): Promise<AuthSessionDto>;
    logout(token: string): Promise<boolean>;
    me(token: string): Promise<AuthSessionDto>;
    verifyApproverPin(token: string, pin: string, perm: Permission): Promise<UserSummary>;
    listUsers(token: string): Promise<UserSummary[]>;
    upsertUser(token: string, payload: unknown): Promise<UserSummary>;
    listLoginHistory(token: string): Promise<Record<string, unknown>[]>;
  };
  settings: {
    get(token?: string): Promise<BusinessSettings>;
    update(token: string, patch: Partial<BusinessSettings>): Promise<BusinessSettings>;
  };
  inventory: {
    listProducts(token: string, filters?: unknown): Promise<Product[]>;
    findByBarcode(token: string, barcode: string): Promise<Product | null>;
    generateBarcode(token: string): Promise<string>;
    upsertProduct(token: string, payload: unknown): Promise<Product>;
    adjustStock(token: string, payload: unknown): Promise<boolean>;
    receivePurchase(token: string, payload: unknown): Promise<string>;
    listCategories(token: string): Promise<Array<{ id: string; name: string; nameSi: string }>>;
    upsertCategory(token: string, name: string, nameSi: string): Promise<Array<{ id: string; name: string; nameSi: string }>>;
    listBrands(token: string): Promise<Array<{ id: string; name: string }>>;
    upsertBrand(token: string, name: string): Promise<Array<{ id: string; name: string }>>;
    listServices(token: string): Promise<ServiceItem[]>;
    upsertService(token: string, payload: unknown): Promise<ServiceItem[]>;
    listMovements(token: string): Promise<Record<string, unknown>[]>;
    importProductsFile(token: string): Promise<{ imported: number }>;
    exportProductsFile(token: string, format: 'csv' | 'xlsx'): Promise<string | null>;
    createStockCount(token: string, scope: 'ALL' | 'CATEGORY', categoryId: string | null, notes: string): Promise<string>;
    listStockCounts(token: string): Promise<Record<string, unknown>[]>;
    getStockCountItems(token: string, sessionId: string): Promise<Record<string, unknown>[]>;
    updateStockCountItem(token: string, itemId: string, countedQty: number, damagedQty: number, reason: string): Promise<boolean>;
    submitStockCount(token: string, sessionId: string): Promise<boolean>;
    approveStockCount(token: string, sessionId: string, approve: boolean): Promise<boolean>;
  };
  pos: {
    commitSale(token: string, payload: unknown): Promise<SaleRecord>;
    ensureInvoice(token: string, saleId: string): Promise<SaleRecord>;
    processReturn(token: string, payload: unknown): Promise<{ returnNumber: string; refundAmountCents: number }>;
    listSales(token: string, filters?: unknown): Promise<{ rows: SaleRecord[]; total: number }>;
    getSale(token: string, saleId: string): Promise<SaleRecord>;
    saveDraft(token: string, counterNumber: string, payload: unknown): Promise<boolean>;
    loadDraft(token: string, counterNumber: string): Promise<unknown | null>;
    holdBill(token: string, customerId: string | null, customerName: string | null, payload: unknown): Promise<string>;
    listHeldBills(token: string): Promise<Array<{ id: string; holdNumber: string; customerName: string | null; payload: unknown; createdAt: string }>>;
    deleteHeldBill(token: string, id: string): Promise<boolean>;
  };
  ops: {
    listCustomers(token: string, search?: string): Promise<Customer[]>;
    upsertCustomer(token: string, payload: unknown): Promise<Customer>;
    recordCustomerPayment(token: string, customerId: string, amountCents: number, method: string, ref: string): Promise<boolean>;
    listSuppliers(token: string): Promise<Supplier[]>;
    upsertSupplier(token: string, payload: unknown): Promise<Supplier>;
    getActiveShift(token: string): Promise<Record<string, unknown> | null>;
    openShift(token: string, counterNumber: string, openingCashCents: number): Promise<Record<string, unknown>>;
    addCashMovement(token: string, shiftId: string, type: 'CASH_IN' | 'CASH_OUT', amountCents: number, reason: string): Promise<boolean>;
    closeShift(token: string, shiftId: string, actualCashCents: number, notes: string): Promise<Record<string, unknown>>;
    listShifts(token: string): Promise<Record<string, unknown>[]>;
    addExpense(token: string, payload: unknown): Promise<boolean>;
    listExpenses(token: string): Promise<Record<string, unknown>[]>;
    getDashboard(token: string): Promise<Record<string, unknown>>;
    runReport(token: string, reportType: string, fromIso: string, toIso: string): Promise<Record<string, unknown>[]>;
    exportReport(token: string, title: string, rows: unknown[], format: 'csv' | 'xlsx'): Promise<string | null>;
    listAuditLogs(token: string): Promise<Record<string, unknown>[]>;
  };
  hardware: {
    listPrinters(token: string): Promise<Array<{ name: string; displayName: string; isDefault: boolean }>>;
    printThermal(token: string, saleId: string, options?: unknown): Promise<{ success: boolean; error?: string }>;
    generateInvoicePdf(token: string, saleId: string, saveAs?: boolean): Promise<{ pdfPath: string; base64: string } | null>;
    printA4Invoice(token: string, saleId: string): Promise<{ success: boolean; error?: string }>;
    generateLabelsPdf(token: string, items: unknown[], saveAs?: boolean): Promise<{ pdfPath: string; base64: string } | null>;
    openFile(token: string, filePath: string): Promise<void>;
    testCashDrawer(token: string, tcpUri: string): Promise<boolean>;
    pickFolder(token: string): Promise<string | null>;
  };
  backup: {
    createNow(token: string, passphrase?: string): Promise<{ id: string; filePath: string; sizeBytes: number; checksum: string }>;
    list(token: string): Promise<Record<string, unknown>[]>;
    verify(token: string, filePath: string, checksum?: string): Promise<{ valid: boolean; reason: string }>;
    restore(token: string, filePath?: string, passphrase?: string): Promise<boolean>;
  };
  sync: {
    status(token: string): Promise<SyncStatusDto>;
    syncNow(token: string): Promise<SyncStatusDto>;
    signInCloud(token: string, email: string, password: string): Promise<{ ok: boolean; error?: string }>;
  };
}

declare global {
  interface Window {
    frencyApi: FrencyElectronApi;
  }
}
