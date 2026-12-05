import { contextBridge, ipcRenderer } from 'electron';

export type IpcInvoker = <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>;

const invoke: IpcInvoker = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('frencyApi', {
  getAppInfo: () => invoke('app:info'),
  auth: {
    needsSetup: () => invoke<boolean>('auth:needsSetup'),
    completeSetup: (payload: unknown) => invoke('auth:completeSetup', payload),
    login: (payload: unknown) => invoke('auth:login', payload),
    loginByPin: (pin: string) => invoke('auth:loginByPin', pin),
    logout: (token: string) => invoke('auth:logout', token),
    me: (token: string) => invoke('auth:me', token),
    verifyApproverPin: (token: string, pin: string, perm: string) =>
      invoke('auth:verifyApproverPin', token, pin, perm),
    listUsers: (token: string) => invoke('auth:listUsers', token),
    upsertUser: (token: string, payload: unknown) => invoke('auth:upsertUser', token, payload),
    listLoginHistory: (token: string) => invoke('auth:listLoginHistory', token),
  },
  settings: {
    get: (token?: string) => invoke('settings:get', token),
    update: (token: string, patch: unknown) => invoke('settings:update', token, patch),
  },
  inventory: {
    listProducts: (token: string, filters?: unknown) => invoke('inv:listProducts', token, filters),
    findByBarcode: (token: string, barcode: string) => invoke('inv:findByBarcode', token, barcode),
    generateBarcode: (token: string) => invoke<string>('inv:generateBarcode', token),
    upsertProduct: (token: string, payload: unknown) => invoke('inv:upsertProduct', token, payload),
    adjustStock: (token: string, payload: unknown) => invoke('inv:adjustStock', token, payload),
    receivePurchase: (token: string, payload: unknown) => invoke('inv:receivePurchase', token, payload),
    listCategories: (token: string, includeArchived?: boolean) =>
      invoke('inv:listCategories', token, includeArchived),
    upsertCategory: (token: string, payload: unknown) =>
      invoke('inv:upsertCategory', token, payload),
    archiveCategory: (token: string, id: string, archive: boolean) =>
      invoke('inv:archiveCategory', token, id, archive),
    reassignCategoryProducts: (token: string, fromId: string, toId: string | null) =>
      invoke('inv:reassignCategoryProducts', token, fromId, toId),
    listBrands: (token: string) => invoke('inv:listBrands', token),
    upsertBrand: (token: string, name: string) => invoke('inv:upsertBrand', token, name),
    listServices: (token: string) => invoke('inv:listServices', token),
    upsertService: (token: string, payload: unknown) => invoke('inv:upsertService', token, payload),
    listMovements: (token: string) => invoke('inv:listMovements', token),
    importProductsFile: (token: string) => invoke('inv:importProductsFile', token),
    exportProductsFile: (token: string, format: 'csv' | 'xlsx') =>
      invoke('inv:exportProductsFile', token, format),
    createStockCount: (token: string, scope: 'ALL' | 'CATEGORY', categoryId: string | null, notes: string) =>
      invoke<string>('inv:createStockCount', token, scope, categoryId, notes),
    listStockCounts: (token: string) => invoke('inv:listStockCounts', token),
    getStockCountItems: (token: string, sessionId: string) => invoke('inv:getStockCountItems', token, sessionId),
    updateStockCountItem: (token: string, itemId: string, countedQty: number, damagedQty: number, reason: string) =>
      invoke('inv:updateStockCountItem', token, itemId, countedQty, damagedQty, reason),
    submitStockCount: (token: string, sessionId: string) => invoke('inv:submitStockCount', token, sessionId),
    approveStockCount: (token: string, sessionId: string, approve: boolean) =>
      invoke('inv:approveStockCount', token, sessionId, approve),
  },
  pos: {
    commitSale: (token: string, payload: unknown) => invoke('pos:commitSale', token, payload),
    ensureInvoice: (token: string, saleId: string) => invoke('pos:ensureInvoice', token, saleId),
    processReturn: (token: string, payload: unknown) => invoke('pos:processReturn', token, payload),
    listSales: (token: string, filters?: unknown) => invoke('pos:listSales', token, filters),
    getSale: (token: string, saleId: string) => invoke('pos:getSale', token, saleId),
    getSaleAuditHistory: (token: string, saleId: string) => invoke('pos:getSaleAuditHistory', token, saleId),
    saveDraft: (token: string, counterNumber: string, payload: unknown) =>
      invoke('pos:saveDraft', token, counterNumber, payload),
    loadDraft: (token: string, counterNumber: string) => invoke('pos:loadDraft', token, counterNumber),
    holdBill: (token: string, customerId: string | null, customerName: string | null, payload: unknown) =>
      invoke<string>('pos:holdBill', token, customerId, customerName, payload),
    listHeldBills: (token: string) => invoke('pos:listHeldBills', token),
    deleteHeldBill: (token: string, id: string) => invoke('pos:deleteHeldBill', token, id),
  },
  ops: {
    listCustomers: (token: string, search?: string) => invoke('ops:listCustomers', token, search),
    upsertCustomer: (token: string, payload: unknown) => invoke('ops:upsertCustomer', token, payload),
    recordCustomerPayment: (
      token: string,
      customerId: string,
      amountCents: number,
      method: string,
      ref: string,
      saleId?: string | null,
      notes?: string
    ) => invoke('ops:recordCustomerPayment', token, customerId, amountCents, method, ref, saleId, notes),
    listCustomerPayments: (token: string, customerId?: string) =>
      invoke('ops:listCustomerPayments', token, customerId),
    getCustomerStatement: (token: string, customerId: string) =>
      invoke('ops:getCustomerStatement', token, customerId),
    getCreditAging: (token: string) => invoke('ops:getCreditAging', token),
    getRangeSummary: (token: string, fromIso: string, toIso: string) =>
      invoke('ops:getRangeSummary', token, fromIso, toIso),
    listSuppliers: (token: string) => invoke('ops:listSuppliers', token),
    upsertSupplier: (token: string, payload: unknown) => invoke('ops:upsertSupplier', token, payload),
    getActiveShift: (token: string) => invoke('ops:getActiveShift', token),
    openShift: (token: string, counterNumber: string, openingCashCents: number) =>
      invoke('ops:openShift', token, counterNumber, openingCashCents),
    addCashMovement: (token: string, shiftId: string, type: 'CASH_IN' | 'CASH_OUT', amountCents: number, reason: string) =>
      invoke('ops:addCashMovement', token, shiftId, type, amountCents, reason),
    closeShift: (token: string, shiftId: string, actualCashCents: number, notes: string) =>
      invoke('ops:closeShift', token, shiftId, actualCashCents, notes),
    listShifts: (token: string) => invoke('ops:listShifts', token),
    addExpense: (token: string, payload: unknown) => invoke('ops:addExpense', token, payload),
    listExpenses: (token: string) => invoke('ops:listExpenses', token),
    getDashboard: (token: string) => invoke('ops:getDashboard', token),
    runReport: (token: string, reportType: string, fromIso: string, toIso: string) =>
      invoke('ops:runReport', token, reportType, fromIso, toIso),
    exportReport: (token: string, title: string, rows: unknown[], format: 'csv' | 'xlsx') =>
      invoke('ops:exportReport', token, title, rows, format),
    listAuditLogs: (token: string) => invoke('ops:listAuditLogs', token),
  },
  hardware: {
    listPrinters: (token: string) => invoke('hw:listPrinters', token),
    printThermal: (token: string, saleId: string, options?: unknown) =>
      invoke('hw:printThermal', token, saleId, options),
    printTestThermal: (token: string, paperSize?: '58mm' | '80mm') =>
      invoke('hw:printTestThermal', token, paperSize),
    printCustomerPaymentThermal: (token: string, payment: unknown) =>
      invoke('hw:printCustomerPaymentThermal', token, payment),
    generateCustomerPaymentPdf: (token: string, payment: unknown, saveAs?: boolean) =>
      invoke('hw:generateCustomerPaymentPdf', token, payment, saveAs),
    printThermalDailySummary: (token: string, fromIso: string, toIso: string) =>
      invoke('hw:printThermalDailySummary', token, fromIso, toIso),
    generateInvoicePdf: (token: string, saleId: string, saveAs?: boolean) =>
      invoke('hw:generateInvoicePdf', token, saleId, saveAs),
    printA4Invoice: (token: string, saleId: string) => invoke('hw:printA4Invoice', token, saleId),
    generateLabelsPdf: (token: string, items: unknown[], saveAs?: boolean) =>
      invoke('hw:generateLabelsPdf', token, items, saveAs),
    openFile: (token: string, filePath: string) => invoke('hw:openFile', token, filePath),
    testCashDrawer: (token: string, tcpUri: string) => invoke('hw:testCashDrawer', token, tcpUri),
    pickFolder: (token: string) => invoke<string | null>('hw:pickFolder', token),
  },
  backup: {
    createNow: (token: string, passphrase?: string) => invoke('bak:createNow', token, passphrase),
    list: (token: string) => invoke('bak:list', token),
    verify: (token: string, filePath: string, checksum?: string) => invoke('bak:verify', token, filePath, checksum),
    restore: (token: string, filePath?: string, passphrase?: string) =>
      invoke('bak:restore', token, filePath, passphrase),
    getStorageStats: (token: string) => invoke('bak:getStorageStats', token),
    runSafeCleanup: (token: string) => invoke('bak:runSafeCleanup', token),
  },
  sync: {
    status: (token: string) => invoke('sync:status', token),
    syncNow: (token: string) => invoke('sync:syncNow', token),
    signInCloud: (token: string, email: string, password: string) =>
      invoke('sync:signInCloud', token, email, password),
    listConflicts: (token: string) => invoke('sync:listConflicts', token),
    resolveConflict: (token: string, conflictId: string, choice: 'RESOLVED_LOCAL' | 'RESOLVED_REMOTE') =>
      invoke('sync:resolveConflict', token, conflictId, choice),
    onStatusChanged: (cb: (status: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, st: unknown) => cb(st);
      ipcRenderer.on('sync:statusChanged', listener);
      return () => ipcRenderer.removeListener('sync:statusChanged', listener);
    },
    onDataUpdated: (cb: (entities: string[]) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, entities: string[]) => cb(entities);
      ipcRenderer.on('sync:dataUpdated', listener);
      return () => ipcRenderer.removeListener('sync:dataUpdated', listener);
    },
  },
  updates: {
    getState: (token: string) => invoke('upd:getState', token),
    checkNow: (token: string) => invoke('upd:checkNow', token),
    download: (token: string) => invoke('upd:download', token),
    installNow: (token: string) => invoke('upd:installNow', token),
    updatePrefs: (token: string, patch: unknown) => invoke('upd:updatePrefs', token, patch),
    setActiveOperationBusy: (token: string, busy: boolean) => invoke('upd:setActiveOperationBusy', token, busy),
    onStateChanged: (cb: (state: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, state: unknown) => cb(state);
      ipcRenderer.on('update:stateChanged', listener);
      return () => ipcRenderer.removeListener('update:stateChanged', listener);
    },
  },
});
