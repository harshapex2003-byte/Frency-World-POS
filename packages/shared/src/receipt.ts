import { formatLkr } from './currency.js';
import { t } from './i18n.js';
import type {
  CreditPaymentReceiptData,
  DocumentRenderData,
  PaperSize,
  ThermalDailySummaryData,
} from './types.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatColomboDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: iso, time: '' };
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(d);
  return { date, time };
}

/**
 * Generates an SVG Code-39/pseudo-128 style crisp monochrome barcode graphic
 * strictly offline for thermal receipts and barcode labels.
 */
export function generateOfflineBarcodeSvg(code: string, widthPx = 180, heightPx = 36): string {
  const clean = (code || '000000').trim();
  const bars: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    bars.push(2, 1, (ch % 3) + 1, 1, ((ch >> 2) % 3) + 1, 1);
  }
  const totalUnits = bars.reduce((a, b) => a + b, 0) + 10;
  const unitW = widthPx / totalUnits;
  let x = 5 * unitW;
  const rects: string[] = [];
  bars.forEach((u, idx) => {
    const w = u * unitW;
    if (idx % 2 === 0) {
      rects.push(`<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${heightPx}" fill="#000"/>`);
    }
    x += w;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}" shape-rendering="crispEdges">${rects.join('')}</svg>`;
}

/**
 * Dedicated thermal receipt HTML generator with independent layouts for 58mm and 80mm paper.
 * Never scales A4. Designed for Windows thermal driver printing & Chromium printToPDF/window.print.
 */
export function renderThermalReceiptHtml(data: DocumentRenderData, paperSize: PaperSize): string {
  const { settings, sale, isReprint, copyNumber, language = 'en' } = data;
  const is58 = paperSize === '58mm';
  const pageWidthMm = is58 ? 58 : 80;
  const contentWidthMm = is58 ? 48 : 72;
  const baseFontPx = is58 ? 10 : 11.5;
  const { date, time } = formatColomboDateTime(sale.createdAt);

  const itemsHtml = sale.items
    .map((item) => {
      const displayName = language === 'si' && item.nameSi ? item.nameSi : item.name;
      const hasDiscount = item.discountCents > 0;
      if (is58) {
        return `
          <div class="item-58">
            <div class="item-name">${escapeHtml(displayName)}</div>
            <div class="item-row">
              <span>${item.qty} x ${formatLkr(item.unitPriceCents, false)}</span>
              <span class="bold">${formatLkr(item.finalAmountCents, false)}</span>
            </div>
            ${
              hasDiscount
                ? `<div class="item-disc">Orig: ${formatLkr(item.originalAmountCents, false)} · Disc: -${formatLkr(item.discountCents, false)}</div>`
                : ''
            }
          </div>`;
      }
      return `
        <tr>
          <td class="col-item">
            <div class="item-name">${escapeHtml(displayName)}</div>
            ${hasDiscount ? `<div class="item-disc">Orig: ${formatLkr(item.originalAmountCents, false)} · Disc: -${formatLkr(item.discountCents, false)}</div>` : ''}
          </td>
          <td class="col-qty num">${item.qty}</td>
          <td class="col-price num">${formatLkr(item.unitPriceCents, false)}</td>
          <td class="col-amt num bold">${formatLkr(item.finalAmountCents, false)}</td>
        </tr>`;
    })
    .join('');

  const logoBlock =
    settings.printReceiptLogo !== false && settings.logoDataUrl
      ? `<div class="logo-wrap"><img src="${settings.logoDataUrl}" alt="Logo" class="mono-logo"/></div>`
      : '';

  const addressLine = settings.address ? `<div>${escapeHtml(settings.address)}</div>` : '';
  const whatsappLine = settings.whatsapp ? `<div>WhatsApp: ${escapeHtml(settings.whatsapp)}</div>` : '';
  const taxLine =
    settings.taxEnabled && settings.taxRegNumber
      ? `<div>${escapeHtml(settings.taxLabel)}: ${escapeHtml(settings.taxRegNumber)}</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="${language}">
<head>
<meta charset="utf-8" />
<title>Receipt ${escapeHtml(sale.billNumber)}</title>
<style>
  @page { size: ${pageWidthMm}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    /* Drivers start at the left edge of the printable area (72mm / 48mm), not of the paper: centring cut the right side. */
    margin: 0;
    padding: 2.5mm ${is58 ? '2mm' : '4mm'};
    width: ${contentWidthMm}mm;
    font-family: 'Inter', 'Noto Sans Sinhala', 'Segoe UI', Arial, sans-serif;
    font-size: ${baseFontPx}px;
    line-height: 1.32;
    color: #000;
    background: #fff;
  }
  .center { text-align: center; }
  .right { text-align: right; }
  .bold { font-weight: 700; }
  .mono-logo {
    max-width: ${is58 ? '28mm' : '36mm'};
    max-height: 14mm;
    filter: grayscale(100%) contrast(150%);
    margin-bottom: 2px;
  }
  .biz-name { font-size: ${is58 ? 14 : 16}px; font-weight: 800; letter-spacing: 0.3px; }
  .biz-cat { font-size: ${is58 ? 9 : 10}px; margin-bottom: 2px; }
  .biz-meta { font-size: ${is58 ? 9 : 10}px; }
  .divider { border-top: 1px dashed #000; margin: 5px 0; }
  .divider-solid { border-top: 1.5px solid #000; margin: 5px 0; }
  .copy-badge {
    border: 1px solid #000;
    display: inline-block;
    padding: 1px 6px;
    font-weight: 800;
    font-size: 9px;
    margin: 3px 0;
  }
  .meta-grid { font-size: ${is58 ? 9 : 10}px; }
  .meta-row { display: flex; justify-content: space-between; gap: 4px; }
  .item-58 { margin-bottom: 4px; border-bottom: 1px dotted #999; padding-bottom: 2px; }
  .item-row { display: flex; justify-content: space-between; }
  .item-name { font-weight: 600; word-break: break-word; }
  .item-disc { font-size: ${is58 ? 8.5 : 9.5}px; font-style: italic; }
  table.items-80 { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.items-80 th {
    border-bottom: 1px solid #000;
    font-size: 9.5px;
    text-align: left;
    padding: 2px 1px;
  }
  table.items-80 th.num, table.items-80 td.num { text-align: right; }
  table.items-80 td { padding: 3px 1px; vertical-align: top; border-bottom: 1px dotted #bbb; }
  .col-item { width: 36%; }
  .col-qty { width: 9%; }
  .col-price { width: 26%; }
  .col-amt { width: 29%; }
  .sum-row { display: flex; justify-content: space-between; margin: 1.5px 0; }
  .grand-total {
    display: flex;
    justify-content: space-between;
    font-size: ${is58 ? 13 : 15}px;
    font-weight: 800;
    padding: 3px 0;
    border-top: 1.5px solid #000;
    border-bottom: 1.5px solid #000;
    margin: 4px 0;
  }
  .savings-box {
    text-align: center;
    font-weight: 700;
    font-size: ${is58 ? 9.5 : 10.5}px;
    border: 1px dashed #000;
    padding: 2px;
    margin: 4px 0;
  }
  .footer { font-size: ${is58 ? 8.5 : 9.5}px; margin-top: 6px; }
  .dev { font-size: 8px; margin-top: 4px; opacity: 0.85; }
  .barcode-wrap { margin-top: 5px; display: flex; flex-direction: column; align-items: center; }
</style>
</head>
<body>
  <div class="center">
    ${logoBlock}
    <div class="biz-name">${escapeHtml(settings.businessName)}</div>
    <div class="biz-cat">${escapeHtml(settings.businessCategory)}</div>
    <div class="biz-meta">
      ${addressLine}
      <div>Tel: ${escapeHtml(settings.phone)}</div>
      ${whatsappLine}
      ${taxLine}
    </div>
    ${
      isReprint
        ? `<div class="copy-badge">${escapeHtml(t(language, 'reprintCopy'))}${copyNumber ? ` #${copyNumber}` : ''}</div>`
        : ''
    }
  </div>

  <div class="divider"></div>

  <div class="meta-grid">
    <div class="meta-row"><span>Bill No:</span><span class="bold">${escapeHtml(sale.billNumber)}</span></div>
    <div class="meta-row"><span>Date: ${escapeHtml(date)}</span><span>${escapeHtml(time)}</span></div>
    <div class="meta-row"><span>Cashier: ${escapeHtml(sale.cashierName)}</span><span>${escapeHtml(sale.counterNumber)}</span></div>
    ${sale.customerName ? `<div class="meta-row"><span>Customer:</span><span>${escapeHtml(sale.customerName)}</span></div>` : ''}
  </div>

  <div class="divider"></div>

  ${
    is58
      ? `<div>${itemsHtml}</div>`
      : `<table class="items-80">
          <thead>
            <tr>
              <th class="col-item">Item</th>
              <th class="col-qty num">Qty</th>
              <th class="col-price num">Price</th>
              <th class="col-amt num">Total</th>
            </tr>
          </thead>
          <tbody>${itemsHtml}</tbody>
        </table>`
  }

  <div class="divider"></div>

  <div>
    <div class="sum-row"><span>${escapeHtml(t(language, 'subtotal'))}</span><span>${formatLkr(sale.subtotalCents)}</span></div>
    ${
      sale.itemDiscountCents > 0
        ? `<div class="sum-row"><span>${escapeHtml(t(language, 'itemDiscounts'))}</span><span>-${formatLkr(sale.itemDiscountCents)}</span></div>`
        : ''
    }
    ${
      sale.billDiscountCents > 0
        ? `<div class="sum-row"><span>Bill Discount</span><span>-${formatLkr(sale.billDiscountCents)}</span></div>`
        : ''
    }
    ${
      sale.totalDiscountCents > 0
        ? `<div class="sum-row bold"><span>${escapeHtml(t(language, 'totalDiscount'))}</span><span>-${formatLkr(sale.totalDiscountCents)}</span></div>`
        : ''
    }
    ${
      sale.taxAmountCents > 0
        ? `<div class="sum-row"><span>${escapeHtml(settings.taxLabel)}</span><span>${formatLkr(sale.taxAmountCents)}</span></div>`
        : ''
    }
  </div>

  <div class="grand-total">
    <span>TOTAL</span>
    <span>${formatLkr(sale.grandTotalCents)}</span>
  </div>

  ${
    sale.totalDiscountCents > 0
      ? `<div class="savings-box">You Saved ${formatLkr(sale.totalDiscountCents)}!</div>`
      : ''
  }

  ${(() => {
    const cashPaid = sale.payments
      .filter((p) => p.method === 'CASH')
      .reduce((s, p) => s + p.amountCents, 0);
    const cardPaid = sale.payments
      .filter((p) => p.method === 'CARD')
      .reduce((s, p) => s + p.amountCents, 0);
    const bankPaid = sale.payments
      .filter((p) => p.method === 'BANK_TRANSFER')
      .reduce((s, p) => s + p.amountCents, 0);
    const statusText =
      sale.paymentStatus === 'PAID'
        ? 'PAID'
        : sale.paymentStatus === 'PARTIALLY_PAID'
        ? 'PARTIALLY PAID'
        : 'UNPAID';
    return `
      <div class="meta-grid">
        <div class="sum-row bold"><span>Payment Status:</span><span>${statusText}</span></div>
        ${cashPaid > 0 ? `<div class="sum-row"><span>Cash Paid</span><span>${formatLkr(Math.min(cashPaid, sale.paidAmountCents))}</span></div>` : ''}
        ${cardPaid > 0 ? `<div class="sum-row"><span>Card Paid</span><span>${formatLkr(cardPaid)}</span></div>` : ''}
        ${bankPaid > 0 ? `<div class="sum-row"><span>Bank / Other Paid</span><span>${formatLkr(bankPaid)}</span></div>` : ''}
        ${sale.cashReceivedCents > 0 ? `<div class="sum-row"><span>Cash Received</span><span>${formatLkr(sale.cashReceivedCents)}</span></div>` : ''}
        ${sale.changeGivenCents > 0 ? `<div class="sum-row bold"><span>Balance / Change</span><span>${formatLkr(sale.changeGivenCents)}</span></div>` : ''}
        ${sale.outstandingCents > 0 ? `<div class="sum-row bold"><span>Credit / Outstanding</span><span>${formatLkr(sale.outstandingCents)}</span></div>` : ''}
        ${sale.outstandingCents > 0 && sale.dueDate ? `<div class="sum-row"><span>Credit Due Date</span><span>${escapeHtml(sale.dueDate)}</span></div>` : ''}
      </div>`;
  })()}

  <div class="divider"></div>

  <div class="center footer">
    <div class="bold">${escapeHtml(settings.receiptFooterMessage || t(language, 'thankYou'))}</div>
    ${settings.returnPolicyText ? `<div style="margin-top:3px;">${escapeHtml(settings.returnPolicyText)}</div>` : ''}
    <div class="barcode-wrap">
      ${generateOfflineBarcodeSvg(sale.billNumber, is58 ? 140 : 185, 28)}
      <div style="font-size:8px;margin-top:1px;">${escapeHtml(sale.billNumber)}</div>
    </div>
    <div class="dev">System by Harsh Apex Digital Solutions</div>
  </div>
</body>
</html>`;
}

/**
 * Generates raw ESC/POS byte buffer for compatible USB/Network/Bluetooth serial thermal printers.
 */
export function buildEscPosReceiptBytes(
  data: DocumentRenderData,
  paperSize: PaperSize,
  options: { openDrawer?: boolean; autoCut?: boolean } = {}
): Uint8Array {
  const cols = paperSize === '58mm' ? 32 : 48;
  const out: number[] = [];
  const push = (...bytes: number[]) => out.push(...bytes);
  const text = (str: string) => {
    const clean = str.replace(/[^\x20-\x7E\n]/g, '?');
    for (let i = 0; i < clean.length; i++) out.push(clean.charCodeAt(i));
  };
  const line = (str = '') => text(str + '\n');
  const lr = (left: string, right: string) => {
    const space = Math.max(1, cols - left.length - right.length);
    line(left.slice(0, cols - right.length - 1) + ' '.repeat(space) + right);
  };
  const dash = () => line('-'.repeat(cols));

  // Initialize ESC @
  push(0x1b, 0x40);
  if (options.openDrawer) {
    // Drawer kick pin 2
    push(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }
  // Center + Bold
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  line(data.settings.businessName);
  push(0x1b, 0x45, 0x00);
  line(data.settings.businessCategory);
  if (data.settings.address) line(data.settings.address);
  line(`Tel: ${data.settings.phone}`);
  if (data.isReprint) line(`*** DUPLICATE COPY ***`);

  // Left align
  push(0x1b, 0x61, 0x00);
  dash();
  lr('Bill:', data.sale.billNumber);
  lr('Date:', new Date(data.sale.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' }));
  lr('Cashier:', data.sale.cashierName);
  if (data.sale.customerName) lr('Customer:', data.sale.customerName);
  dash();

  for (const item of data.sale.items) {
    line(item.name.slice(0, cols));
    lr(` ${item.qty} x ${formatLkr(item.unitPriceCents, false)}`, formatLkr(item.finalAmountCents, false));
    if (item.discountCents > 0) {
      lr('  Discount', `-${formatLkr(item.discountCents, false)}`);
    }
  }

  dash();
  lr('Subtotal', formatLkr(data.sale.subtotalCents));
  if (data.sale.totalDiscountCents > 0) {
    lr('Total Discount', `-${formatLkr(data.sale.totalDiscountCents)}`);
  }
  push(0x1b, 0x45, 0x01);
  lr('GRAND TOTAL', formatLkr(data.sale.grandTotalCents));
  push(0x1b, 0x45, 0x00);
  lr(`Paid (${data.sale.paymentMethod})`, formatLkr(data.sale.paidAmountCents));
  if (data.sale.changeGivenCents > 0) lr('Change', formatLkr(data.sale.changeGivenCents));
  if (data.sale.outstandingCents > 0) lr('Outstanding', formatLkr(data.sale.outstandingCents));
  dash();

  push(0x1b, 0x61, 0x01);
  line(data.settings.receiptFooterMessage || 'Thank you!');
  if (data.settings.returnPolicyText) line(data.settings.returnPolicyText);
  line('Harsh Apex Digital Solutions');
  line('');
  line('');
  if (options.autoCut !== false) {
    push(0x1d, 0x56, 0x41, 0x03);
  }
  return new Uint8Array(out);
}

/**
 * Thermal receipt for customer credit repayments (never counted as new product sales).
 */
export function renderCustomerPaymentThermalHtml(
  data: CreditPaymentReceiptData,
  paperSize: PaperSize
): string {
  const { settings, payment } = data;
  const is58 = paperSize === '58mm';
  const pageWidthMm = is58 ? 58 : 80;
  const contentWidthMm = is58 ? 48 : 72;
  const { date, time } = formatColomboDateTime(payment.createdAt);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>${escapeHtml(payment.receiptNumber)}</title>
<style>
  @page { size: ${pageWidthMm}mm auto; margin: 0; }
  body { box-sizing: border-box; margin: 0; padding: 3mm ${is58 ? '2mm' : '4mm'}; width: ${contentWidthMm}mm; font-family: 'Inter','Noto Sans Sinhala',Arial,sans-serif; font-size: ${is58 ? 10 : 11}px; color: #000; }
  .center { text-align: center; } .bold { font-weight: 700; }
  .div { border-top: 1px dashed #000; margin: 5px 0; }
  .row { display: flex; justify-content: space-between; margin: 2px 0; }
  .big { font-size: ${is58 ? 13 : 15}px; font-weight: 800; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 3px 0; margin: 4px 0; }
</style></head><body>
  <div class="center">
    <div class="bold" style="font-size:${is58 ? 14 : 16}px;">${escapeHtml(settings.businessName)}</div>
    <div>Tel: ${escapeHtml(settings.phone)}</div>
    <div class="bold" style="margin-top:4px;">CREDIT PAYMENT RECEIPT</div>
  </div>
  <div class="div"></div>
  <div class="row"><span>Receipt No:</span><span class="bold">${escapeHtml(payment.receiptNumber)}</span></div>
  <div class="row"><span>Date: ${escapeHtml(date)}</span><span>${escapeHtml(time)}</span></div>
  <div class="row"><span>Customer:</span><span class="bold">${escapeHtml(payment.customerName)}</span></div>
  ${payment.billNumber ? `<div class="row"><span>Bill Ref:</span><span>${escapeHtml(payment.billNumber)}</span></div>` : ''}
  <div class="row"><span>Method:</span><span>${escapeHtml(payment.method)}</span></div>
  <div class="div"></div>
  <div class="row"><span>Previous Balance</span><span>${formatLkr(payment.previousBalanceCents)}</span></div>
  <div class="row big"><span>PAID AMOUNT</span><span>${formatLkr(payment.amountCents)}</span></div>
  <div class="row bold"><span>Remaining Balance</span><span>${formatLkr(payment.newBalanceCents)}</span></div>
  <div class="div"></div>
  <div class="center" style="font-size:9px;">
    <div>Received By: ${escapeHtml(payment.recordedBy)}</div>
    <div>${escapeHtml(settings.receiptFooterMessage || 'Thank you!')}</div>
    <div style="margin-top:3px;">Harsh Apex Digital Solutions</div>
  </div>
</body></html>`;
}

/**
 * Thermal Daily Sales Summary Report.
 */
export function renderThermalDailySummaryHtml(
  data: ThermalDailySummaryData,
  paperSize: PaperSize
): string {
  const { settings } = data;
  const is58 = paperSize === '58mm';
  const pageWidthMm = is58 ? 58 : 80;
  const contentWidthMm = is58 ? 48 : 72;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>Daily Summary</title>
<style>
  @page { size: ${pageWidthMm}mm auto; margin: 0; }
  body { box-sizing: border-box; margin: 0; padding: 3mm ${is58 ? '2mm' : '4mm'}; width: ${contentWidthMm}mm; font-family: 'Inter','Noto Sans Sinhala',Arial,sans-serif; font-size: ${is58 ? 10 : 11}px; color: #000; }
  .center { text-align: center; } .bold { font-weight: 700; }
  .div { border-top: 1px dashed #000; margin: 5px 0; }
  .row { display: flex; justify-content: space-between; margin: 2px 0; }
  .big { font-size: ${is58 ? 12.5 : 14}px; font-weight: 800; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 3px 0; margin: 4px 0; }
</style></head><body>
  <div class="center">
    <div class="bold" style="font-size:${is58 ? 14 : 16}px;">${escapeHtml(settings.businessName)}</div>
    <div class="bold">DAILY SALES SUMMARY</div>
    <div>${escapeHtml(data.dateLabel)}</div>
  </div>
  <div class="div"></div>
  <div class="row"><span>Total Bills:</span><span class="bold">${data.totalBills}</span></div>
  <div class="row big"><span>TOTAL SALES:</span><span>${formatLkr(data.totalSalesCents)}</span></div>
  <div class="row"><span>Total Discounts:</span><span>${formatLkr(data.totalDiscountsCents)}</span></div>
  <div class="div"></div>
  <div class="row"><span>Cash Sales:</span><span>${formatLkr(data.cashSalesCents)}</span></div>
  <div class="row"><span>Card Sales:</span><span>${formatLkr(data.cardSalesCents)}</span></div>
  <div class="row"><span>Bank Transfers:</span><span>${formatLkr(data.bankSalesCents)}</span></div>
  <div class="row"><span>Credit Issued:</span><span>${formatLkr(data.creditIssuedCents)}</span></div>
  <div class="row bold"><span>Credit Repayments:</span><span>${formatLkr(data.creditCollectedCents)}</span></div>
  <div class="div"></div>
  <div class="row"><span>Refunds:</span><span>${formatLkr(data.refundsCents)}</span></div>
  <div class="row"><span>Expenses:</span><span>${formatLkr(data.expensesCents)}</span></div>
  <div class="div"></div>
  <div class="center" style="font-size:9px;">Printed by ${escapeHtml(data.printedBy)} · ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}</div>
</body></html>`;
}
