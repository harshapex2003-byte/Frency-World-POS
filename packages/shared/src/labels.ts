import { formatLkr } from './currency.js';
import { generateOfflineBarcodeSvg } from './receipt.js';

export interface BarcodeLabelItem {
  name: string;
  sku: string;
  barcode: string;
  retailPriceCents: number;
  copies: number;
}

export function renderBarcodeLabelsHtml(
  items: BarcodeLabelItem[],
  widthMm = 50,
  heightMm = 25,
  businessName = 'Frency World'
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const labels: string[] = [];
  for (const item of items) {
    const copies = Math.max(1, Math.min(200, Math.round(item.copies || 1)));
    const code = item.barcode || item.sku;
    const svg = generateOfflineBarcodeSvg(code, Math.round(widthMm * 2.6), Math.round(heightMm * 0.9));
    for (let i = 0; i < copies; i++) {
      labels.push(`
        <div class="label">
          <div class="biz">${esc(businessName)}</div>
          <div class="pname">${esc(item.name)}</div>
          <div class="svg-wrap">${svg}</div>
          <div class="meta">
            <span>${esc(code)}</span>
            <span class="price">${esc(formatLkr(item.retailPriceCents))}</span>
          </div>
        </div>
      `);
    }
  }

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<title>Barcode Labels</title>
<style>
  @page { size: A4 portrait; margin: 8mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Inter', 'Noto Sans Sinhala', Arial, sans-serif; }
  .grid { display: flex; flex-wrap: wrap; gap: 3mm; }
  .label {
    width: ${widthMm}mm;
    height: ${heightMm}mm;
    border: 0.5pt dashed #cbd5e1;
    padding: 1.5mm 2mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    break-inside: avoid;
    overflow: hidden;
  }
  .biz { font-size: 6.5pt; font-weight: 700; color: #172554; text-align: center; line-height: 1; }
  .pname { font-size: 7.5pt; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: center; }
  .svg-wrap { display: flex; justify-content: center; align-items: center; }
  .meta { display: flex; justify-content: space-between; font-size: 7pt; font-weight: 600; }
  .price { font-weight: 800; color: #000; }
</style>
</head>
<body>
  <div class="grid">${labels.join('')}</div>
</body>
</html>`;
}
