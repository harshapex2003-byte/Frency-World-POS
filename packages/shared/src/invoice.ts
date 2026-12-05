import { formatLkr } from './currency.js';
import { t } from './i18n.js';
import type { CreditPaymentReceiptData, DocumentRenderData } from './types.js';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderA4InvoiceHtml(data: DocumentRenderData): string {
  const { settings, sale, language = 'en' } = data;
  const invNumber = sale.invoiceNumber || sale.billNumber;
  const issuedDate = new Date(sale.createdAt).toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const statusLabel =
    sale.paymentStatus === 'PAID'
      ? t(language, 'paid')
      : sale.paymentStatus === 'PARTIALLY_PAID'
      ? t(language, 'partiallyPaid')
      : t(language, 'unpaid');

  const statusColor =
    sale.paymentStatus === 'PAID'
      ? '#16A34A'
      : sale.paymentStatus === 'PARTIALLY_PAID'
      ? '#D97706'
      : '#DC2626';

  const rowsHtml = sale.items
    .map((item, idx) => {
      const desc = language === 'si' && item.nameSi ? `${item.name} / ${item.nameSi}` : item.name;
      return `
        <tr>
          <td class="num">${idx + 1}</td>
          <td>
            <div class="desc-title">${esc(desc)}</div>
            <div class="desc-sku">SKU: ${esc(item.sku || '-')}</div>
          </td>
          <td class="num">${item.qty}</td>
          <td class="num">${formatLkr(item.unitPriceCents, false)}</td>
          <td class="num">${formatLkr(item.originalAmountCents, false)}</td>
          <td class="num">${item.discountCents > 0 ? '-' + formatLkr(item.discountCents, false) : '-'}</td>
          <td class="num bold">${formatLkr(item.finalAmountCents, false)}</td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${language}">
<head>
<meta charset="utf-8" />
<title>Invoice ${esc(invNumber)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm 14mm 16mm 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: 'Inter', 'Noto Sans Sinhala', 'Segoe UI', Arial, sans-serif;
    font-size: 11px;
    line-height: 1.45;
    color: #0F172A;
    background: #FFFFFF;
  }
  .top-accent { height: 6px; background: linear-gradient(90deg, #172554 0%, #172554 70%, #DB2777 100%); margin-bottom: 16px; border-radius: 3px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 1px solid #CBD5E1; padding-bottom: 14px; }
  .brand { display: flex; gap: 14px; align-items: center; }
  .brand img { max-width: 72px; max-height: 72px; object-fit: contain; }
  .biz-title { font-size: 20px; font-weight: 800; color: #172554; margin: 0; }
  .biz-sub { font-size: 11px; color: #475569; margin-top: 2px; }
  .biz-contact { font-size: 10.5px; color: #334155; margin-top: 4px; }
  .inv-box { text-align: right; min-width: 210px; }
  .inv-label { font-size: 22px; font-weight: 800; color: #172554; letter-spacing: 1px; }
  .status-pill {
    display: inline-block;
    margin-top: 4px;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    color: #fff;
    background: ${statusColor};
  }
  .inv-meta { margin-top: 8px; font-size: 10.5px; color: #334155; }
  .parties { display: flex; justify-content: space-between; margin: 14px 0; gap: 16px; }
  .card {
    flex: 1;
    background: #F8FAFC;
    border: 1px solid #E2E8F0;
    border-radius: 6px;
    padding: 10px 12px;
  }
  .card-title { font-size: 9.5px; font-weight: 700; text-transform: uppercase; color: #DB2777; letter-spacing: 0.6px; margin-bottom: 4px; }
  table.items { width: 100%; border-collapse: collapse; margin-top: 8px; }
  table.items thead { display: table-header-group; }
  table.items th {
    background: #172554;
    color: #fff;
    font-weight: 600;
    font-size: 10px;
    text-align: left;
    padding: 8px 7px;
  }
  table.items th.num, table.items td.num { text-align: right; }
  table.items td {
    padding: 8px 7px;
    border-bottom: 1px solid #E2E8F0;
    vertical-align: top;
  }
  table.items tr { break-inside: avoid; page-break-inside: avoid; }
  .desc-title { font-weight: 600; color: #0F172A; }
  .desc-sku { font-size: 9.5px; color: #64748B; }
  .bold { font-weight: 700; }
  .bottom-grid { display: flex; justify-content: space-between; gap: 20px; margin-top: 16px; break-inside: avoid; }
  .notes-col { flex: 1; }
  .summary-col { width: 280px; background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 6px; padding: 10px 12px; }
  .sum-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: 11px; }
  .grand-row {
    display: flex;
    justify-content: space-between;
    border-top: 2px solid #172554;
    border-bottom: 2px solid #172554;
    margin: 6px 0;
    padding: 6px 0;
    font-size: 14px;
    font-weight: 800;
    color: #172554;
  }
  .signatures { display: flex; justify-content: space-between; margin-top: 28px; break-inside: avoid; }
  .sig-box { width: 190px; text-align: center; border-top: 1px solid #94A3B8; padding-top: 4px; font-size: 10px; color: #475569; }
  .footer { margin-top: 18px; border-top: 1px solid #E2E8F0; padding-top: 8px; display: flex; justify-content: space-between; font-size: 9.5px; color: #64748B; }
</style>
</head>
<body>
  <div class="top-accent"></div>
  <div class="header">
    <div class="brand">
      ${settings.logoDataUrl ? `<img src="${settings.logoDataUrl}" alt="Frency World Logo"/>` : ''}
      <div>
        <h1 class="biz-title">${esc(settings.businessName)}</h1>
        <div class="biz-sub">${esc(settings.businessCategory)}</div>
        <div class="biz-contact">
          ${settings.address ? `${esc(settings.address)}<br/>` : ''}
          Tel: ${esc(settings.phone)} ${settings.whatsapp ? `| WhatsApp: ${esc(settings.whatsapp)}` : ''}
          ${settings.taxEnabled && settings.taxRegNumber ? `<br/>${esc(settings.taxLabel)}: ${esc(settings.taxRegNumber)}` : ''}
        </div>
      </div>
    </div>
    <div class="inv-box">
      <div class="inv-label">${esc(t(language, 'invoiceTitle'))}</div>
      <div class="status-pill">${esc(statusLabel)}</div>
      <div class="inv-meta">
        <div><strong>Invoice No:</strong> ${esc(invNumber)}</div>
        <div><strong>POS Bill No:</strong> ${esc(sale.billNumber)}</div>
        <div><strong>Date:</strong> ${esc(issuedDate)}</div>
        ${sale.outstandingCents > 0 && sale.dueDate ? `<div><strong>Due Date:</strong> ${esc(sale.dueDate)}</div>` : ''}
      </div>
    </div>
  </div>

  <div class="parties">
    <div class="card">
      <div class="card-title">Billed To</div>
      <div class="bold">${esc(sale.customerName || t(language, 'walkInCustomer'))}</div>
      ${sale.customerPhone ? `<div>Tel: ${esc(sale.customerPhone)}</div>` : ''}
      ${sale.customerAddress ? `<div>${esc(sale.customerAddress)}</div>` : ''}
    </div>
    <div class="card">
      <div class="card-title">Transaction Details</div>
      <div><strong>Cashier:</strong> ${esc(sale.cashierName)}</div>
      <div><strong>Counter:</strong> ${esc(sale.counterNumber)}</div>
      <div><strong>Payment Method:</strong> ${esc(sale.paymentMethod)}</div>
    </div>
  </div>

  <table class="items">
    <thead>
      <tr>
        <th class="num" style="width:36px;">#</th>
        <th>Product / Service Description</th>
        <th class="num" style="width:55px;">Qty</th>
        <th class="num" style="width:85px;">Unit (LKR)</th>
        <th class="num" style="width:90px;">Original</th>
        <th class="num" style="width:85px;">Discount</th>
        <th class="num" style="width:95px;">Amount (LKR)</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="bottom-grid">
    <div class="notes-col">
      ${
        settings.invoiceTermsText
          ? `<div class="card">
              <div class="card-title">Terms & Conditions</div>
              <div style="font-size:10px;color:#334155;">${esc(settings.invoiceTermsText)}</div>
            </div>`
          : ''
      }
      ${sale.notes ? `<div style="margin-top:8px;font-size:10px;"><strong>Notes:</strong> ${esc(sale.notes)}</div>` : ''}
    </div>

    <div class="summary-col">
      <div class="sum-row"><span>Subtotal</span><span>${formatLkr(sale.subtotalCents)}</span></div>
      ${sale.itemDiscountCents > 0 ? `<div class="sum-row"><span>Item Discounts</span><span>-${formatLkr(sale.itemDiscountCents)}</span></div>` : ''}
      ${sale.billDiscountCents > 0 ? `<div class="sum-row"><span>Invoice Discount</span><span>-${formatLkr(sale.billDiscountCents)}</span></div>` : ''}
      ${sale.totalDiscountCents > 0 ? `<div class="sum-row bold" style="color:#DB2777;"><span>Total Savings</span><span>${formatLkr(sale.totalDiscountCents)}</span></div>` : ''}
      ${sale.taxAmountCents > 0 ? `<div class="sum-row"><span>${esc(settings.taxLabel)}</span><span>${formatLkr(sale.taxAmountCents)}</span></div>` : ''}
      <div class="grand-row"><span>Grand Total</span><span>${formatLkr(sale.grandTotalCents)}</span></div>
      <div class="sum-row"><span>Amount Paid</span><span>${formatLkr(sale.paidAmountCents)}</span></div>
      <div class="sum-row bold" style="color:${sale.outstandingCents > 0 ? '#DC2626' : '#16A34A'};">
        <span>Outstanding Balance</span><span>${formatLkr(sale.outstandingCents)}</span>
      </div>
    </div>
  </div>

  <div class="signatures">
    <div class="sig-box">Customer Signature</div>
    <div class="sig-box">
      ${settings.businessStampDataUrl ? `<img src="${settings.businessStampDataUrl}" alt="Stamp" style="max-height:46px;margin:0 auto 4px;display:block;"/>` : ''}
      ${settings.authorizedSignatureDataUrl ? `<img src="${settings.authorizedSignatureDataUrl}" alt="Signature" style="max-height:36px;margin:0 auto 4px;display:block;"/>` : ''}
      Authorized Signature &amp; Stamp
    </div>
  </div>

  <div class="footer">
    <span>${esc(settings.receiptFooterMessage || t(language, 'thankYou'))}</span>
    <span>Software by Harsh Apex Digital Solutions · harshapex.com.lk</span>
  </div>
</body>
</html>`;
}

export function renderCustomerPaymentA4Html(data: CreditPaymentReceiptData): string {
  const { settings, payment } = data;
  const issuedDate = new Date(payment.createdAt).toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Payment Receipt ${esc(payment.receiptNumber)}</title>
<style>
  @page { size: A4 portrait; margin: 16mm; }
  body { font-family: 'Inter', 'Noto Sans Sinhala', Arial, sans-serif; color: #0F172A; font-size: 12px; }
  .bar { height: 6px; background: linear-gradient(90deg, #172554 70%, #DB2777 100%); border-radius: 3px; margin-bottom: 18px; }
  .head { display: flex; justify-content: space-between; border-bottom: 1px solid #CBD5E1; padding-bottom: 14px; }
  .title { font-size: 20px; font-weight: 800; color: #172554; }
  .box { background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 14px; margin-top: 16px; }
  .row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #E2E8F0; }
  .total { font-size: 16px; font-weight: 800; color: #16A34A; }
  .footer { margin-top: 32px; font-size: 10px; color: #64748B; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <div class="bar"></div>
  <div class="head">
    <div>
      <div class="title">${esc(settings.businessName)}</div>
      <div>${settings.address ? esc(settings.address) : ''}</div>
      <div>Tel: ${esc(settings.phone)}</div>
    </div>
    <div style="text-align:right;">
      <div class="title" style="color:#DB2777;">PAYMENT RECEIPT</div>
      <div><strong>Receipt No:</strong> ${esc(payment.receiptNumber)}</div>
      <div><strong>Date:</strong> ${esc(issuedDate)}</div>
    </div>
  </div>
  <div class="box">
    <div class="row"><span>Customer Name</span><strong>${esc(payment.customerName)}</strong></div>
    <div class="row"><span>Phone</span><strong>${esc(payment.customerPhone || '-')}</strong></div>
    ${payment.billNumber ? `<div class="row"><span>Allocated To Bill</span><strong>${esc(payment.billNumber)}</strong></div>` : ''}
    <div class="row"><span>Payment Method</span><strong>${esc(payment.method)}</strong></div>
    ${payment.reference ? `<div class="row"><span>Reference</span><strong>${esc(payment.reference)}</strong></div>` : ''}
    <div class="row"><span>Previous Credit Balance</span><strong>${formatLkr(payment.previousBalanceCents)}</strong></div>
    <div class="row total"><span>Amount Paid</span><span>${formatLkr(payment.amountCents)}</span></div>
    <div class="row" style="border-bottom:none;"><span>Remaining Credit Balance</span><strong style="color:${payment.newBalanceCents > 0 ? '#DC2626' : '#16A34A'};">${formatLkr(payment.newBalanceCents)}</strong></div>
  </div>
  <div class="footer">
    <span>Received By: ${esc(payment.recordedBy)}</span>
    <span>Harsh Apex Digital Solutions · harshapex.com.lk</span>
  </div>
</body>
</html>`;
}
