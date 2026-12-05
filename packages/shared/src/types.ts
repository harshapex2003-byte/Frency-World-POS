export type Role = 'SUPER_ADMIN' | 'SUPERVISOR' | 'CASHIER';

export type Language = 'en' | 'si';

export type Permission =
  | 'pos.sell'
  | 'pos.discount.item'
  | 'pos.discount.bill'
  | 'pos.discount.override'
  | 'pos.hold_resume'
  | 'pos.invoice.generate'
  | 'pos.return.process'
  | 'pos.history.view'
  | 'inventory.view'
  | 'inventory.manage'
  | 'inventory.adjust'
  | 'inventory.approve'
  | 'inventory.stock_count'
  | 'inventory.labels'
  | 'services.manage'
  | 'customers.manage'
  | 'suppliers.manage'
  | 'cash.shift'
  | 'cash.expenses'
  | 'reports.view'
  | 'reports.export'
  | 'users.manage'
  | 'settings.manage'
  | 'backup.manage'
  | 'sync.manage'
  | 'audit.view';

export type PaymentMethod = 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT' | 'SPLIT';

export type PaymentStatus = 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';

export type PaperSize = '58mm' | '80mm';

export type DiscountType = 'PERCENT' | 'FIXED';

export interface BusinessSettings {
  id: string;
  businessName: string;
  businessCategory: string;
  address: string;
  phone: string;
  whatsapp: string;
  logoDataUrl: string | null;
  currency: 'LKR';
  timezone: 'Asia/Colombo';
  defaultLanguage: Language;
  taxEnabled: boolean;
  taxLabel: string;
  taxRatePercent: number;
  taxRegNumber: string;
  invoicePrefix: string;
  receiptPrefix: string;
  nextInvoiceNumber: number;
  nextReceiptNumber: number;
  receiptFooterMessage: string;
  returnPolicyText: string;
  invoiceTermsText: string;
  cashierMaxDiscountPercent: number;
  enableCreditSales: boolean;
  enableSplitPayments: boolean;
  autoPrintReceipt: boolean;
  defaultPaperSize: PaperSize;
  receiptCopies: number;
  defaultReceiptPrinter: string;
  defaultA4Printer: string;
  defaultLabelPrinter: string;
  labelWidthMm: number;
  labelHeightMm: number;
  openCashDrawerOnCash: boolean;
  autoCutReceipt: boolean;
  silentPrintReceipt: boolean;
  printReceiptLogo: boolean;
  businessStampDataUrl: string | null;
  authorizedSignatureDataUrl: string | null;
  backupFolderPath: string;
  backupRetentionDays: number;
  backupRetentionDaily?: number;
  backupRetentionWeekly?: number;
  backupRetentionMonthly?: number;
  storageWarningThresholdPercent?: number;
  autoBackupEnabled: boolean;
  backupTime: string;
  usbBackupPath: string;
  syncEnabled: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  counterNumber: string;
  deviceId: string;
  updatedAt: string;
}

export interface UserSummary {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  permissions: Permission[];
  isActive: boolean;
  hasPin: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  nameSi: string;
  sku: string;
  barcode: string;
  categoryId: string | null;
  categoryName?: string;
  brandId: string | null;
  brandName?: string;
  supplierId: string | null;
  supplierName?: string;
  purchasePriceCents: number;
  retailPriceCents: number;
  wholesalePriceCents: number | null;
  stockQty: number;
  minStockLevel: number;
  unitOfMeasure: string;
  size: string;
  colour: string;
  variantGroup: string;
  imageDataUrl: string | null;
  thumbnailDataUrl?: string | null;
  thumbnailHash?: string | null;
  thumbnailUrl?: string | null;
  isFrequentlySold: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  nameSi: string;
  code: string;
  category: string;
  pricingUnit: 'PAGE' | 'SHEET' | 'ITEM' | 'SIZE' | 'CUSTOM';
  defaultPriceCents: number;
  costEstimateCents: number;
  materialProductId: string | null;
  materialQtyPerUnit: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  nameSi: string;
  parentId: string | null;
  parentName?: string | null;
  icon: string;
  color: string;
  displayOrder: number;
  isActive: boolean;
  isArchived: boolean;
  productCount?: number;
  totalStockQty?: number;
  stockValuationCents?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  email: string;
  creditLimitCents: number;
  creditPeriodDays: number;
  outstandingBalanceCents: number;
  notes: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address: string;
  email: string;
  outstandingBalanceCents: number;
  notes: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CartLineInput {
  lineId: string;
  itemType: 'PRODUCT' | 'SERVICE';
  productId: string | null;
  serviceId: string | null;
  sku: string;
  barcode: string;
  name: string;
  nameSi: string;
  qty: number;
  unitPriceCents: number;
  costPriceCents: number;
  discountType: DiscountType;
  discountValue: number; // percent (0-100) if PERCENT, or cents if FIXED
  discountReason?: string;
}

export interface CalculatedLineItem extends CartLineInput {
  originalLineTotalCents: number;
  discountAmountCents: number;
  discountPercentEffective: number;
  finalLineTotalCents: number;
  lineProfitCents: number;
}

export interface BillCalculationInput {
  lines: CartLineInput[];
  billDiscountType: DiscountType;
  billDiscountValue: number;
  taxEnabled?: boolean;
  taxRatePercent?: number;
}

export interface BillCalculationResult {
  lines: CalculatedLineItem[];
  subtotalCents: number;
  itemDiscountsTotalCents: number;
  afterItemDiscountCents: number;
  billDiscountCents: number;
  totalDiscountCents: number;
  totalSavingsCents: number;
  taxAmountCents: number;
  grandTotalCents: number;
  totalCostCents: number;
  grossProfitCents: number;
}

export interface PaymentEntryInput {
  method: Exclude<PaymentMethod, 'SPLIT'>;
  amountCents: number;
  reference?: string;
}

export interface SaleCommitInput {
  id?: string;
  counterNumber: string;
  shiftId: string | null;
  customerId: string | null;
  customerNameSnapshot: string | null;
  customerPhoneSnapshot: string | null;
  customerAddressSnapshot: string | null;
  lines: CartLineInput[];
  billDiscountType: DiscountType;
  billDiscountValue: number;
  billDiscountReason?: string;
  discountApprovedByUserId?: string | null;
  paymentMethod: PaymentMethod;
  payments: PaymentEntryInput[];
  cashReceivedCents: number;
  generateInvoice: boolean;
  dueDate?: string | null;
  creditApprovedByUserId?: string | null;
  notes?: string;
  language?: Language;
}

export interface SaleRecord {
  id: string;
  billNumber: string;
  invoiceNumber: string | null;
  status: 'COMPLETED' | 'RETURNED' | 'PARTIALLY_RETURNED' | 'VOIDED';
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  counterNumber: string;
  cashierId: string;
  cashierName: string;
  shiftId: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerAddress: string | null;
  subtotalCents: number;
  itemDiscountCents: number;
  billDiscountCents: number;
  totalDiscountCents: number;
  taxAmountCents: number;
  grandTotalCents: number;
  paidAmountCents: number;
  outstandingCents: number;
  cashReceivedCents: number;
  changeGivenCents: number;
  totalCostCents: number;
  grossProfitCents: number;
  dueDate?: string | null;
  printStatus?: string;
  syncStatus?: string;
  notes: string | null;
  createdAt: string;
  items: SaleItemRecord[];
  payments: PaymentRecord[];
}

export interface SaleItemRecord {
  id: string;
  saleId: string;
  itemType: 'PRODUCT' | 'SERVICE';
  productId: string | null;
  serviceId: string | null;
  sku: string;
  barcode: string;
  name: string;
  nameSi: string;
  qty: number;
  unitPriceCents: number;
  costPriceCents: number;
  originalAmountCents: number;
  discountType: DiscountType;
  discountValue: number;
  discountCents: number;
  finalAmountCents: number;
}

export interface PaymentRecord {
  id: string;
  saleId: string;
  method: Exclude<PaymentMethod, 'SPLIT'>;
  amountCents: number;
  reference: string | null;
  createdAt: string;
}

export interface DocumentRenderData {
  settings: Pick<
    BusinessSettings,
    | 'businessName'
    | 'businessCategory'
    | 'address'
    | 'phone'
    | 'whatsapp'
    | 'logoDataUrl'
    | 'taxEnabled'
    | 'taxLabel'
    | 'taxRegNumber'
    | 'receiptFooterMessage'
    | 'returnPolicyText'
    | 'invoiceTermsText'
  > & {
    printReceiptLogo?: boolean;
    businessStampDataUrl?: string | null;
    authorizedSignatureDataUrl?: string | null;
  };
  sale: SaleRecord;
  isReprint?: boolean;
  copyNumber?: number;
  language?: Language;
}

export interface CustomerPaymentRecord {
  id: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  saleId: string | null;
  billNumber: string | null;
  amountCents: number;
  method: 'CASH' | 'CARD' | 'BANK_TRANSFER';
  reference: string | null;
  previousBalanceCents: number;
  newBalanceCents: number;
  recordedBy: string;
  notes: string | null;
  createdAt: string;
}

export interface CreditPaymentReceiptData {
  settings: DocumentRenderData['settings'];
  payment: CustomerPaymentRecord;
  language?: Language;
}

export interface ThermalDailySummaryData {
  settings: DocumentRenderData['settings'];
  dateLabel: string;
  printedBy: string;
  totalBills: number;
  totalSalesCents: number;
  totalDiscountsCents: number;
  cashSalesCents: number;
  cardSalesCents: number;
  bankSalesCents: number;
  creditIssuedCents: number;
  creditCollectedCents: number;
  expensesCents: number;
  refundsCents: number;
}

export type SyncHealthBadge =
  | 'ONLINE_SYNCED'
  | 'SYNCING'
  | 'PENDING'
  | 'OFFLINE'
  | 'FAILED'
  | 'CONFLICT';

export type RemotePrintJobStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUBMITTED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface SyncConflictRecord {
  id: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  localVersion: number;
  remoteVersion: number;
  localPayload: Record<string, unknown>;
  remotePayload: Record<string, unknown>;
  resolutionStatus: 'OPEN' | 'RESOLVED_LOCAL' | 'RESOLVED_REMOTE' | 'MERGED';
  resolvedBy?: string | null;
  detectedAt: string;
  resolvedAt?: string | null;
}

export interface StorageStatsSnapshot {
  dbSizeBytes: number;
  walSizeBytes: number;
  backupFolderSizeBytes: number;
  backupFileCount: number;
  mediaFolderSizeBytes: number;
  tempCacheSizeBytes: number;
  diskTotalBytes: number;
  diskFreeBytes: number;
  diskUsedPercent: number;
  lastBackupAt: string | null;
  pendingSyncCount: number;
  lastSyncAt: string | null;
  warningThresholdPercent: number;
  localWarningLevel: 'OK' | 'WARN_70' | 'WARN_85' | 'CRITICAL_95';
  supabase?: {
    dbBytes: number;
    storageBytes: number;
    storageObjectCount: number;
    dbQuotaBytes: number;
    storageQuotaBytes: number;
    salesCount: number;
    productsCount: number;
    customersCount: number;
    movementsCount: number;
    measuredAt: string;
  } | null;
}
