import {
  DEFAULT_ROLE_PERMISSIONS,
  formatLkr,
  hasPermission,
  type BusinessSettings,
  type PaymentStatus,
  type Permission,
  type Role,
  type SaleRecord,
} from '@frency/shared';
import * as XLSX from 'xlsx';

export const WEB_PERMISSIONS: Permission[] = [
  'pos.sell', 'pos.discount.item', 'pos.discount.bill', 'pos.discount.override',
  'pos.hold_resume', 'pos.invoice.generate', 'pos.return.process', 'pos.history.view',
  'inventory.view', 'inventory.manage', 'inventory.adjust', 'inventory.approve',
  'inventory.stock_count', 'inventory.labels', 'services.manage', 'customers.manage',
  'suppliers.manage', 'cash.shift', 'cash.expenses', 'reports.view', 'reports.export',
  'users.manage', 'settings.manage', 'backup.manage', 'sync.manage', 'audit.view',
];

export interface WebDeviceRow {
  id: string;
  name: string;
  counter_number: string;
  app_version: string;
  latest_version?: string | null;
  update_available?: boolean;
  download_status?: string;
  install_status?: string;
  last_update_at?: string | null;
  update_error?: string | null;
  is_online: boolean;
  last_seen_at: string;
  last_sync_at: string | null;
  last_backup_at: string | null;
  pending_sync_count: number;
  conflict_count?: number;
}

export interface WebCategoryRow {
  id: string;
  name: string;
  name_si: string;
  parent_id: string | null;
  icon: string;
  color: string;
  display_order: number;
  is_active: boolean;
  is_archived: boolean;
  version?: number;
  updated_at: string;
}

export interface WebProductRow {
  id: string;
  name: string;
  name_si: string;
  sku: string;
  barcode: string | null;
  category_id?: string | null;
  category_name: string | null;
  supplier_id?: string | null;
  purchase_price_cents: number;
  retail_price_cents: number;
  wholesale_price_cents?: number | null;
  stock_qty: number;
  min_stock_level: number;
  unit_of_measure?: string;
  size?: string;
  colour?: string;
  variant_group?: string;
  thumbnail_hash?: string | null;
  thumbnail_url?: string | null;
  is_frequently_sold?: boolean;
  is_active: boolean;
  version?: number;
  updated_at: string;
}

export interface WebCustomerRow {
  id: string;
  name: string;
  phone: string;
  address: string;
  email?: string;
  notes?: string;
  credit_limit_cents: number;
  credit_period_days: number;
  outstanding_balance_cents: number;
  is_active: boolean;
  version?: number;
  updated_at: string;
}

export interface WebSupplierRow {
  id: string;
  name: string;
  phone: string;
  address: string;
  email: string;
  outstanding_balance_cents: number;
  notes: string;
  is_active: boolean;
  version?: number;
  updated_at: string;
}

export interface WebSaleRow {
  id: string;
  bill_number: string;
  invoice_number: string | null;
  status: string;
  payment_status: string;
  payment_method: string;
  counter_number: string;
  cashier_id: string;
  cashier_name: string;
  customer_id?: string | null;
  customer_name: string | null;
  customer_phone?: string | null;
  customer_address?: string | null;
  subtotal_cents: number;
  item_discount_cents: number;
  bill_discount_cents: number;
  total_discount_cents: number;
  tax_amount_cents: number;
  grand_total_cents: number;
  paid_amount_cents: number;
  outstanding_cents: number;
  cash_received_cents?: number;
  change_given_cents?: number;
  total_cost_cents: number;
  gross_profit_cents: number;
  due_date?: string | null;
  notes?: string | null;
  items_json: Array<Record<string, unknown>>;
  created_at: string;
  updated_at?: string;
}

export interface WebCustomerPaymentRow {
  id: string;
  receipt_number: string;
  customer_id: string;
  customer_name: string;
  sale_id: string | null;
  bill_number: string | null;
  amount_cents: number;
  method: string;
  reference: string | null;
  previous_balance_cents: number;
  new_balance_cents: number;
  recorded_by: string;
  notes?: string | null;
  created_at: string;
}

export interface WebExpenseRow {
  id: string;
  category: string;
  description: string;
  amount_cents: number;
  payment_method: string;
  recorded_by: string;
  expense_date: string;
  created_at: string;
}

export interface WebStaffRow {
  id: string;
  username: string;
  full_name: string;
  role: 'SUPER_ADMIN' | 'SUPERVISOR' | 'CASHIER';
  permissions_json: string[];
  is_active: boolean;
  last_login_at: string | null;
  version?: number;
  updated_at: string;
}

export interface WebSettingsRow {
  id: string;
  business_name: string;
  business_category: string;
  address: string;
  phone: string;
  whatsapp: string;
  cashier_max_discount_percent: number;
  enable_credit_sales: boolean;
  enable_split_payments: boolean;
  receipt_footer_message?: string;
  return_policy_text?: string;
  invoice_terms_text?: string;
  default_paper_size?: '58mm' | '80mm';
  auto_print_receipt?: boolean;
  silent_print_receipt?: boolean;
  print_receipt_logo?: boolean;
  receipt_copies?: number;
  tax_enabled?: boolean;
  tax_label?: string;
  tax_rate_percent?: number;
  tax_reg_number?: string;
  invoice_prefix?: string;
  receipt_prefix?: string;
  logo_data_url?: string | null;
  business_stamp_data_url?: string | null;
  authorized_signature_data_url?: string | null;
  counter_number?: string;
  default_receipt_printer?: string;
  default_a4_printer?: string;
  default_label_printer?: string;
  open_cash_drawer_on_cash?: boolean;
  auto_cut_receipt?: boolean;
  backup_retention_daily?: number;
  backup_retention_weekly?: number;
  backup_retention_monthly?: number;
  storage_warning_threshold_percent?: number;
  version?: number;
  updated_at: string;
}

export interface WebAdminProfileRow {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  permissions_json: Permission[];
  is_active: boolean;
}

export interface WebServiceRow {
  id: string;
  name: string;
  name_si: string;
  code: string;
  category: string;
  pricing_unit: 'PAGE' | 'SHEET' | 'ITEM' | 'SIZE' | 'CUSTOM';
  default_price_cents: number;
  cost_estimate_cents: number;
  material_product_id?: string | null;
  material_qty_per_unit?: number;
  is_active: boolean;
  version?: number;
  updated_at: string;
}

export interface WebCashShiftRow {
  id: string;
  user_id: string;
  user_name: string;
  counter_number: string;
  status: 'OPEN' | 'CLOSED';
  opening_cash_cents: number;
  expected_cash_cents: number;
  actual_cash_cents?: number | null;
  variance_cents?: number | null;
  notes?: string;
  opened_at: string;
  closed_at?: string | null;
  version?: number;
  updated_at?: string;
}

export interface WebCashMovementRow {
  id: string;
  shift_id: string;
  type: 'CASH_IN' | 'CASH_OUT';
  amount_cents: number;
  reason: string;
  recorded_by: string;
  created_at: string;
}

export interface WebStockMovementRow {
  id: string;
  product_id: string;
  movement_type: string;
  qty_change: number;
  previous_qty: number;
  new_qty: number;
  unit_cost_cents: number;
  reference_id: string | null;
  reason: string;
  performed_by: string;
  source_origin: string;
  created_at: string;
}

export interface WebStockCountRow {
  id: string;
  session_number: string;
  scope: string;
  category_id: string | null;
  status: string;
  notes: string;
  items_json: Array<Record<string, unknown>>;
  created_by: string;
  approved_by: string | null;
  created_at: string;
  approved_at: string | null;
}

export interface WebReturnRow {
  id: string;
  return_number: string;
  sale_id: string;
  refund_amount_cents: number;
  refund_method: string;
  reason: string;
  status: string;
  items_json: Array<Record<string, unknown>>;
  requested_by: string;
  created_at: string;
}

export interface WebRemotePrintJobRow {
  id: string;
  sale_id: string | null;
  payment_id: string | null;
  doc_type: 'THERMAL_58' | 'THERMAL_80' | 'A4_INVOICE' | 'PAYMENT_RECEIPT';
  paper_size: '58mm' | '80mm';
  copies: number;
  payload_json: Record<string, unknown>;
  status: 'PENDING' | 'PROCESSING' | 'SUBMITTED' | 'FAILED' | 'CANCELLED' | 'EXPIRED';
  error_message: string | null;
  requested_by: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WebBackupRow {
  id: string;
  file_path: string;
  size_bytes: number;
  trigger_type: string;
  status: string;
  created_by: string;
  created_at: string;
}

export interface WebAuditRow {
  id: string;
  user_name: string;
  device_id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  created_at: string;
}

export interface WebConflictRow {
  id: string;
  entity_type: string;
  entity_id: string;
  entity_label: string;
  local_version: number;
  remote_version: number;
  local_payload_json: Record<string, unknown>;
  remote_payload_json: Record<string, unknown>;
  resolution_status: string;
  detected_at: string;
}

export function toDocSettings(s: WebSettingsRow | null): Pick<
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
} {
  return {
    businessName: s?.business_name || 'Frency World',
    businessCategory: s?.business_category || 'Printing, Graphic Designing, Stationery and School Supplies',
    address: s?.address || 'Galle - Udugama Rd, Walahanduwa',
    phone: s?.phone || '076 289 2757',
    whatsapp: s?.whatsapp || '+94762892757',
    logoDataUrl: s?.logo_data_url || null,
    taxEnabled: Boolean(s?.tax_enabled),
    taxLabel: s?.tax_label || 'VAT',
    taxRegNumber: s?.tax_reg_number || '',
    receiptFooterMessage: s?.receipt_footer_message || 'Thank you for shopping at Frency World!',
    returnPolicyText: s?.return_policy_text || 'Items can be exchanged within 7 days with original receipt.',
    invoiceTermsText: s?.invoice_terms_text || 'Thank you for your business.',
    printReceiptLogo: s?.print_receipt_logo !== false,
    businessStampDataUrl: s?.business_stamp_data_url || null,
    authorizedSignatureDataUrl: s?.authorized_signature_data_url || null,
  };
}

export function mapWebSaleToCanonical(s: WebSaleRow): SaleRecord {
  return {
    id: s.id,
    billNumber: s.bill_number,
    invoiceNumber: s.invoice_number,
    status: (s.status as SaleRecord['status']) || 'COMPLETED',
    paymentStatus: (s.payment_status === 'DUE' ? 'UNPAID' : s.payment_status) as PaymentStatus,
    paymentMethod: (s.payment_method as SaleRecord['paymentMethod']) || 'CASH',
    counterNumber: s.counter_number || 'Counter 1',
    cashierId: s.cashier_id,
    cashierName: s.cashier_name,
    shiftId: null,
    customerId: s.customer_id || null,
    customerName: s.customer_name,
    customerPhone: s.customer_phone || null,
    customerAddress: s.customer_address || null,
    subtotalCents: Number(s.subtotal_cents || 0),
    itemDiscountCents: Number(s.item_discount_cents || 0),
    billDiscountCents: Number(s.bill_discount_cents || 0),
    totalDiscountCents: Number(s.total_discount_cents || 0),
    taxAmountCents: Number(s.tax_amount_cents || 0),
    grandTotalCents: Number(s.grand_total_cents || 0),
    paidAmountCents: Number(s.paid_amount_cents || 0),
    outstandingCents: Number(s.outstanding_cents || 0),
    cashReceivedCents: Number(s.cash_received_cents ?? s.paid_amount_cents ?? 0),
    changeGivenCents: Number(s.change_given_cents ?? 0),
    totalCostCents: Number(s.total_cost_cents || 0),
    grossProfitCents: Number(s.gross_profit_cents || 0),
    dueDate: s.due_date || null,
    notes: s.notes || null,
    createdAt: s.created_at,
    items: (s.items_json || []).map((it, idx) => ({
      id: String(it.id || `${s.id}-item-${idx}`),
      saleId: s.id,
      itemType: (String(it.itemType || 'PRODUCT') as 'PRODUCT' | 'SERVICE'),
      productId: it.productId ? String(it.productId) : it.product_id ? String(it.product_id) : null,
      serviceId: it.serviceId ? String(it.serviceId) : null,
      sku: String(it.sku || ''),
      barcode: String(it.barcode || ''),
      name: String(it.name || 'Item'),
      nameSi: String(it.nameSi || ''),
      qty: Number(it.qty ?? it.quantity ?? 1),
      unitPriceCents: Number(it.unitPriceCents ?? it.unit_price_cents ?? 0),
      costPriceCents: Number(it.costPriceCents ?? 0),
      originalAmountCents: Number(it.originalAmountCents ?? it.line_total_cents ?? 0),
      discountType: (String(it.discountType || 'PERCENT') as 'PERCENT' | 'FIXED'),
      discountValue: Number(it.discountValue || 0),
      discountCents: Number(it.discountCents || 0),
      finalAmountCents: Number(it.finalAmountCents ?? it.line_total_cents ?? 0),
    })),
    payments: [
      {
        id: `${s.id}-p`,
        saleId: s.id,
        method: s.payment_method === 'CARD' ? 'CARD' : s.payment_method === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : s.payment_method === 'CREDIT' ? 'CREDIT' : 'CASH',
        amountCents: Number(s.paid_amount_cents || s.grand_total_cents || 0),
        reference: null,
        createdAt: s.created_at,
      },
    ],
  };
}

export function exportRowsToFile(filename: string, rows: Array<Record<string, unknown>>, format: 'csv' | 'xlsx'): void {
  const formatted = rows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) {
      out[k] = k.endsWith('_cents') && typeof v === 'number' ? formatLkr(v) : v;
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(formatted);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Frency Report');
  XLSX.writeFile(wb, `${filename}.${format}`, { bookType: format });
}

export function printHtmlWindow(html: string): void {
  const win = window.open('', '_blank', 'width=920,height=720');
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 300);
}

export function hasWebPerm(profile: WebAdminProfileRow | null, perm: Permission): boolean {
  if (!profile || !profile.is_active) return false;
  const effective = Array.isArray(profile.permissions_json) && profile.permissions_json.length > 0
    ? profile.permissions_json
    : DEFAULT_ROLE_PERMISSIONS[profile.role] || [];
  return hasPermission(profile.role, effective, perm);
}

export function printBarcodeLabelsHtml(products: WebProductRow[], businessName = 'Frency World'): void {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cards = products
    .slice(0, 60)
    .map(
      (p) => `
      <div style="border:1px dashed #64748b;padding:6px;border-radius:4px;text-align:center;page-break-inside:avoid;">
        <div style="font-size:9px;font-weight:700;color:#172554;">${esc(businessName)}</div>
        <div style="font-size:11px;font-weight:800;margin:2px 0;">${esc(p.name)}</div>
        <div style="font-family:monospace;font-size:13px;letter-spacing:2px;font-weight:700;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;padding:2px 0;margin:3px 0;">*${esc(p.barcode || p.sku)}*</div>
        <div style="font-size:9px;color:#475569;">SKU: ${esc(p.sku)}</div>
        <div style="font-size:12px;font-weight:900;color:#DB2777;">${esc(formatLkr(Number(p.retail_price_cents)))}</div>
      </div>`
    )
    .join('');
  printHtmlWindow(`<!doctype html><html><head><title>${esc(businessName)} Barcode Labels</title><style>body{font-family:sans-serif;padding:12px;} .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}</style></head><body><div class="grid">${cards}</div></body></html>`);
}
