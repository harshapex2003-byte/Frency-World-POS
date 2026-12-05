import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBillTotals,
  settleSalePayments,
  toCents,
  formatLkr,
  renderThermalReceiptHtml,
  renderA4InvoiceHtml,
  hasPermission,
  DEFAULT_ROLE_PERMISSIONS,
} from '../../dist/index.js';

test('integer minor-unit LKR math avoids floating-point drift', () => {
  assert.equal(toCents(19.99), 1999);
  assert.equal(toCents('1,250.50'), 125050);
  assert.equal(formatLkr(125050), 'LKR 1,250.50');
});

test('bill calculation handles item % and fixed bill discounts deterministically', () => {
  const result = calculateBillTotals({
    lines: [
      {
        lineId: '1',
        itemType: 'PRODUCT',
        productId: 'p1',
        serviceId: null,
        sku: 'BK-01',
        barcode: '479000100001',
        name: 'CR Book 120P',
        nameSi: 'CR පොත',
        qty: 2,
        unitPriceCents: 25000, // LKR 250.00
        costPriceCents: 18000,
        discountType: 'PERCENT',
        discountValue: 10, // 50.00 off 500.00 -> 450.00
      },
      {
        lineId: '2',
        itemType: 'SERVICE',
        productId: null,
        serviceId: 's1',
        sku: 'PRT-CLR',
        barcode: '',
        name: 'Colour Print A4',
        nameSi: 'වර්ණ මුද්‍රණය',
        qty: 3,
        unitPriceCents: 10000, // LKR 100.00 -> 300.00
        costPriceCents: 3000,
        discountType: 'FIXED',
        discountValue: 0,
      },
    ],
    billDiscountType: 'FIXED',
    billDiscountValue: 5000, // LKR 50.00 off 750.00 -> 700.00
  });

  assert.equal(result.subtotalCents, 80000);
  assert.equal(result.itemDiscountsTotalCents, 5000);
  assert.equal(result.billDiscountCents, 5000);
  assert.equal(result.totalDiscountCents, 10000);
  assert.equal(result.grandTotalCents, 70000);
  assert.equal(result.totalCostCents, 45000);
  assert.equal(result.grossProfitCents, 25000);
});

test('payment settlement computes exact cash change and rejects unauthorized credit', () => {
  const cashOk = settleSalePayments(70000, [{ method: 'CASH', amountCents: 100000 }], 100000, false);
  assert.equal(cashOk.valid, true);
  assert.equal(cashOk.paidAmountCents, 70000);
  assert.equal(cashOk.changeGivenCents, 30000);
  assert.equal(cashOk.paymentStatus, 'PAID');

  const creditBlocked = settleSalePayments(70000, [{ method: 'CASH', amountCents: 20000 }], 20000, false);
  assert.equal(creditBlocked.valid, false);
  assert.equal(creditBlocked.paymentStatus, 'PARTIALLY_PAID');
});

test('58mm, 80mm thermal receipts and A4 invoice render with identical canonical figures', () => {
  const docData = {
    settings: {
      businessName: 'Frency World',
      businessCategory: 'Printing, Graphic Designing, Stationery & School Supplies',
      address: 'Galle - Udugama Rd, Walahanduwa',
      phone: '076 289 2757',
      whatsapp: '+94762892757',
      logoDataUrl: null,
      taxEnabled: false,
      taxLabel: 'VAT',
      taxRegNumber: '',
      receiptFooterMessage: 'Thank you!',
      returnPolicyText: 'Exchange within 7 days with bill.',
      invoiceTermsText: 'Goods once sold will not be refunded.',
    },
    sale: {
      id: 'sale-1',
      billNumber: 'FW-2026-0001',
      invoiceNumber: 'INV-2026-0001',
      status: 'COMPLETED' as const,
      paymentStatus: 'PAID' as const,
      paymentMethod: 'CASH' as const,
      counterNumber: 'Counter 1',
      cashierId: 'u1',
      cashierName: 'Kasun',
      shiftId: 'sh1',
      customerId: null,
      customerName: 'Nimal Perera',
      customerPhone: '0771234567',
      customerAddress: null,
      subtotalCents: 80000,
      itemDiscountCents: 5000,
      billDiscountCents: 5000,
      totalDiscountCents: 10000,
      taxAmountCents: 0,
      grandTotalCents: 70000,
      paidAmountCents: 70000,
      outstandingCents: 0,
      cashReceivedCents: 100000,
      changeGivenCents: 30000,
      totalCostCents: 45000,
      grossProfitCents: 25000,
      notes: null,
      createdAt: '2026-12-05T10:00:00.000Z',
      items: [
        {
          id: 'si-1',
          saleId: 'sale-1',
          itemType: 'PRODUCT' as const,
          productId: 'p1',
          serviceId: null,
          sku: 'BK-01',
          barcode: '479000100001',
          name: 'CR Book 120P',
          nameSi: 'CR පොත',
          qty: 2,
          unitPriceCents: 25000,
          costPriceCents: 18000,
          originalAmountCents: 50000,
          discountType: 'PERCENT' as const,
          discountValue: 10,
          discountCents: 5000,
          finalAmountCents: 45000,
        },
      ],
      payments: [{ id: 'pay-1', saleId: 'sale-1', method: 'CASH' as const, amountCents: 70000, reference: null, createdAt: '2026-12-05T10:00:00.000Z' }],
    },
    isReprint: true,
    copyNumber: 2,
  };

  const html58 = renderThermalReceiptHtml(docData, '58mm');
  const html80 = renderThermalReceiptHtml(docData, '80mm');
  const htmlA4 = renderA4InvoiceHtml(docData);

  assert.match(html58, /58mm auto/);
  assert.match(html58, /DUPLICATE COPY #2/);
  assert.match(html58, /LKR 700\.00/);
  assert.match(html80, /80mm auto/);
  assert.match(html80, /LKR 700\.00/);
  assert.match(htmlA4, /A4 portrait/);
  assert.match(htmlA4, /INV-2026-0001/);
  assert.match(htmlA4, /LKR 700\.00/);
});

test('RBAC permission helper enforces role boundaries', () => {
  assert.equal(hasPermission('CASHIER', DEFAULT_ROLE_PERMISSIONS.CASHIER, 'pos.sell'), true);
  assert.equal(hasPermission('CASHIER', DEFAULT_ROLE_PERMISSIONS.CASHIER, 'backup.manage'), false);
  assert.equal(hasPermission('SUPER_ADMIN', [], 'backup.manage'), true);
});
