import type {
  BusinessSettings,
  Category,
  Customer,
  CustomerPaymentRecord,
  Permission,
  Product,
  SaleRecord,
  ServiceItem,
  StorageStatsSnapshot,
  Supplier,
  SyncConflictRecord,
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
  realtimeConnected: boolean;
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
  cloudAuthenticated: boolean;
}

export interface UpdateStateDto {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  downloadStatus: 'IDLE' | 'CHECKING' | 'AVAILABLE' | 'DOWNLOADING' | 'DOWNLOADED' | 'ERROR';
  installStatus: 'UP_TO_DATE' | 'PENDING_INSTALL' | 'INSTALL_ON_EXIT' | 'INSTALLED' | 'FAILED';
  downloadProgressPercent: number;
  bytesPerSecond: number;
  totalBytes: number;
  releaseDate: string | null;
  releaseNotes: string | null;
  lastCheckedAt: string | null;
  lastUpdatedAt: string | null;
  lastError: string | null;
  autoCheckEnabled: boolean;
  autoDownloadEnabled: boolean;
  installAfterClosing: boolean;
  activeOperationBusy: boolean;
  history: Array<{ version: string; status: string; timestamp: string; notes?: string }>;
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
    listCategories(token: string, includeArchived?: boolean): Promise<Category[]>;
    upsertCategory(
      token: string,
      payload:
        | string
        | {
            id?: string;
            name: string;
            nameSi?: string;
            parentId?: string | null;
            icon?: string;
            color?: string;
            displayOrder?: number;
            isActive?: boolean;
            isArchived?: boolean;
          }
    ): Promise<Category[]>;
    archiveCategory(token: string, id: string, archive: boolean): Promise<Category[]>;
    reassignCategoryProducts(token: string, fromId: string, toId: string | null): Promise<number>;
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
    getSaleAuditHistory(token: string, saleId: string): Promise<Record<string, unknown>[]>;
    saveDraft(token: string, counterNumber: string, payload: unknown): Promise<boolean>;
    loadDraft(token: string, counterNumber: string): Promise<unknown | null>;
    holdBill(token: string, customerId: string | null, customerName: string | null, payload: unknown): Promise<string>;
    listHeldBills(token: string): Promise<Array<{ id: string; holdNumber: string; customerName: string | null; payload: unknown; createdAt: string }>>;
    deleteHeldBill(token: string, id: string): Promise<boolean>;
  };
  ops: {
    listCustomers(token: string, search?: string): Promise<Customer[]>;
    upsertCustomer(token: string, payload: unknown): Promise<Customer>;
    recordCustomerPayment(
      token: string,
      customerId: string,
      amountCents: number,
      method: 'CASH' | 'CARD' | 'BANK_TRANSFER',
      ref: string,
      saleId?: string | null,
      notes?: string
    ): Promise<CustomerPaymentRecord>;
    listCustomerPayments(token: string, customerId?: string): Promise<CustomerPaymentRecord[]>;
    getCustomerStatement(
      token: string,
      customerId: string
    ): Promise<{ customer: Customer; openBills: Record<string, unknown>[]; payments: CustomerPaymentRecord[] }>;
    getCreditAging(token: string): Promise<Record<string, unknown>[]>;
    getRangeSummary(token: string, fromIso: string, toIso: string): Promise<Record<string, unknown>>;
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
    printTestThermal(token: string, paperSize?: '58mm' | '80mm'): Promise<{ success: boolean; error?: string }>;
    printCustomerPaymentThermal(token: string, payment: CustomerPaymentRecord): Promise<{ success: boolean; error?: string }>;
    generateCustomerPaymentPdf(token: string, payment: CustomerPaymentRecord, saveAs?: boolean): Promise<{ pdfPath: string; base64: string } | null>;
    printThermalDailySummary(token: string, fromIso: string, toIso: string): Promise<{ success: boolean; error?: string }>;
    generateInvoicePdf(token: string, saleId: string, saveAs?: boolean): Promise<{ pdfPath: string; base64: string } | null>;
    printA4Invoice(token: string, saleId: string): Promise<{ success: boolean; error?: string }>;
    generateLabelsPdf(token: string, items: unknown[], saveAs?: boolean): Promise<{ pdfPath: string; base64: string } | null>;
    openFile(token: string, filePath: string): Promise<void>;
    testCashDrawer(token: string, tcpUri: string): Promise<boolean>;
    pickFolder(token: string): Promise<string | null>;
  };
  backup: {
    createNow(token: string, passphrase?: string): Promise<{ id: string; filePath: string; sizeBytes: number; checksum: string; compressed: boolean }>;
    list(token: string): Promise<Record<string, unknown>[]>;
    verify(token: string, filePath: string, checksum?: string): Promise<{ valid: boolean; reason: string }>;
    restore(token: string, filePath?: string, passphrase?: string): Promise<boolean>;
    getStorageStats(token: string): Promise<StorageStatsSnapshot>;
    runSafeCleanup(token: string): Promise<{ freedBytes: number; removedBackups: number; removedTempDocs: number; prunedSyncOutboxRows: number }>;
  };
  sync: {
    status(token: string): Promise<SyncStatusDto>;
    syncNow(token: string): Promise<SyncStatusDto>;
    signInCloud(token: string, email: string, password: string): Promise<{ ok: boolean; error?: string }>;
    listConflicts(token: string): Promise<SyncConflictRecord[]>;
    resolveConflict(
      token: string,
      conflictId: string,
      choice: 'RESOLVED_LOCAL' | 'RESOLVED_REMOTE'
    ): Promise<SyncConflictRecord[]>;
    onStatusChanged(cb: (status: SyncStatusDto) => void): () => void;
    onDataUpdated(cb: (entities: string[]) => void): () => void;
  };
  updates: {
    getState(token: string): Promise<UpdateStateDto>;
    checkNow(token: string): Promise<UpdateStateDto>;
    download(token: string): Promise<UpdateStateDto>;
    installNow(token: string): Promise<boolean>;
    updatePrefs(token: string, patch: { autoCheckEnabled?: boolean; autoDownloadEnabled?: boolean; installAfterClosing?: boolean }): Promise<UpdateStateDto>;
    setActiveOperationBusy(token: string, busy: boolean): Promise<boolean>;
    onStateChanged(cb: (state: UpdateStateDto) => void): () => void;
  };
}

declare global {
  interface Window {
    frencyApi: FrencyElectronApi;
  }
}
