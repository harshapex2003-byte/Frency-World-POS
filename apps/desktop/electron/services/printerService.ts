import { BrowserWindow, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  buildEscPosReceiptBytes,
  renderA4InvoiceHtml,
  renderBarcodeLabelsHtml,
  renderCustomerPaymentA4Html,
  renderCustomerPaymentThermalHtml,
  renderThermalDailySummaryHtml,
  renderThermalReceiptHtml,
  type BarcodeLabelItem,
  type CreditPaymentReceiptData,
  type DocumentRenderData,
  type PaperSize,
  type ThermalDailySummaryData,
  type UserSummary,
} from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

export class PrinterService {
  constructor(
    private readonly db: LocalDatabase,
    private readonly pdfOutputDir: string
  ) {
    fs.mkdirSync(this.pdfOutputDir, { recursive: true });
  }

  async listWindowsPrinters(parentWindow: BrowserWindow): Promise<Array<{ name: string; displayName: string; isDefault: boolean }>> {
    const printers = await parentWindow.webContents.getPrintersAsync();
    return printers.map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      isDefault: Boolean((p as unknown as { isDefault?: boolean }).isDefault),
    }));
  }

  private async verifyConfiguredPrinterAvailable(
    printerName: string | undefined,
    silent: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    const clean = (printerName || '').trim();
    if (!clean) {
      if (silent) {
        return {
          ok: false,
          error: 'No thermal printer selected. Please select your thermal printer in Hardware Settings.',
        };
      }
      return { ok: true };
    }
    if (clean.startsWith('tcp://')) {
      return { ok: true };
    }
    const probeWin = new BrowserWindow({ show: false });
    try {
      const list = await probeWin.webContents.getPrintersAsync();
      const match = list.find((p) => p.name === clean);
      if (!match) {
        return {
          ok: false,
          error: `Configured printer "${clean}" is offline or not installed in Windows. Never routing silently to an unrelated printer.`,
        };
      }
      return { ok: true };
    } finally {
      if (!probeWin.isDestroyed()) probeWin.close();
    }
  }

  async printThermalReceipt(
    actor: UserSummary,
    data: DocumentRenderData,
    options: {
      paperSize: PaperSize;
      printerName?: string;
      copies?: number;
      silent?: boolean;
      openCashDrawer?: boolean;
      autoCut?: boolean;
    }
  ): Promise<{ success: boolean; error?: string }> {
    const html = renderThermalReceiptHtml(data, options.paperSize);
    const copies = Math.max(1, options.copies ?? 1);
    const docType = options.paperSize === '58mm' ? 'THERMAL_58' : 'THERMAL_80';
    const silent = options.silent ?? true;

    const avail = await this.verifyConfiguredPrinterAvailable(options.printerName, silent);
    if (!avail.ok) {
      this.logPrint(data.sale.id, docType, options.printerName || 'Unconfigured', copies, Boolean(data.isReprint), 'FAILED', avail.error || 'Unavailable', actor.fullName);
      return { success: false, error: avail.error };
    }

    try {
      if (options.printerName?.startsWith('tcp://')) {
        const bytes = buildEscPosReceiptBytes(data, options.paperSize, {
          openDrawer: options.openCashDrawer,
          autoCut: options.autoCut ?? true,
        });
        await this.sendRawTcpEscPos(options.printerName, bytes);
      } else {
        await this.printHtmlInHiddenWindow(html, {
          printerName: options.printerName || undefined,
          silent,
          copies,
          pageSize: options.paperSize === '58mm' ? { width: 58000, height: 297000 } : { width: 80000, height: 297000 },
        });
      }

      this.logPrint(data.sale.id, docType, options.printerName || 'Dialog', copies, Boolean(data.isReprint), 'SUCCESS', null, actor.fullName);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logPrint(data.sale.id, docType, options.printerName || 'Dialog', copies, Boolean(data.isReprint), 'FAILED', msg, actor.fullName);
      return { success: false, error: msg };
    }
  }

  async printThermalHtmlDirect(
    html: string,
    paperSize: PaperSize,
    printerName?: string,
    silent = true
  ): Promise<{ success: boolean; error?: string }> {
    const avail = await this.verifyConfiguredPrinterAvailable(printerName, silent);
    if (!avail.ok) return { success: false, error: avail.error };
    try {
      await this.printHtmlInHiddenWindow(html, {
        printerName: printerName || undefined,
        silent,
        copies: 1,
        pageSize: paperSize === '58mm' ? { width: 58000, height: 297000 } : { width: 80000, height: 297000 },
      });
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async printCustomerPaymentThermal(
    data: CreditPaymentReceiptData,
    paperSize: PaperSize,
    printerName?: string,
    silent = true
  ): Promise<{ success: boolean; error?: string }> {
    const html = renderCustomerPaymentThermalHtml(data, paperSize);
    return this.printThermalHtmlDirect(html, paperSize, printerName, silent);
  }

  async generateCustomerPaymentPdf(
    data: CreditPaymentReceiptData,
    saveToPath?: string
  ): Promise<{ pdfPath: string; base64: string }> {
    const html = renderCustomerPaymentA4Html(data);
    const num = data.payment.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
    const outPath = saveToPath || path.join(this.pdfOutputDir, `${num}.pdf`);
    const pdfBuffer = await this.renderHtmlToPdfBuffer(html, { pageSize: 'A4', printBackground: true });
    fs.writeFileSync(outPath, pdfBuffer);
    return { pdfPath: outPath, base64: pdfBuffer.toString('base64') };
  }

  async printThermalDailySummary(
    data: ThermalDailySummaryData,
    paperSize: PaperSize,
    printerName?: string,
    silent = true
  ): Promise<{ success: boolean; error?: string }> {
    const html = renderThermalDailySummaryHtml(data, paperSize);
    return this.printThermalHtmlDirect(html, paperSize, printerName, silent);
  }

  async generateA4InvoicePdf(
    actor: UserSummary,
    data: DocumentRenderData,
    saveToPath?: string
  ): Promise<{ pdfPath: string; base64: string }> {
    const html = renderA4InvoiceHtml(data);
    const invNum = (data.sale.invoiceNumber || data.sale.billNumber).replace(/[^a-zA-Z0-9_-]/g, '_');
    const outPath = saveToPath || path.join(this.pdfOutputDir, `${invNum}.pdf`);

    const pdfBuffer = await this.renderHtmlToPdfBuffer(html, { pageSize: 'A4', printBackground: true });
    fs.writeFileSync(outPath, pdfBuffer);

    this.db.prepare('UPDATE invoice_references SET pdf_path = ? WHERE sale_id = ?').run(outPath, data.sale.id);
    this.logPrint(data.sale.id, 'A4_INVOICE', 'PDF Export', 1, Boolean(data.isReprint), 'SUCCESS', null, actor.fullName);

    return { pdfPath: outPath, base64: pdfBuffer.toString('base64') };
  }

  async printA4Invoice(actor: UserSummary, data: DocumentRenderData, printerName?: string): Promise<{ success: boolean; error?: string }> {
    const html = renderA4InvoiceHtml(data);
    try {
      await this.printHtmlInHiddenWindow(html, {
        printerName: printerName || undefined,
        silent: Boolean(printerName),
        copies: 1,
        pageSize: 'A4',
      });
      this.logPrint(data.sale.id, 'A4_INVOICE', printerName || 'Default A4', 1, Boolean(data.isReprint), 'SUCCESS', null, actor.fullName);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logPrint(data.sale.id, 'A4_INVOICE', printerName || 'Default A4', 1, Boolean(data.isReprint), 'FAILED', msg, actor.fullName);
      return { success: false, error: msg };
    }
  }

  async generateBarcodeLabelsPdf(
    items: BarcodeLabelItem[],
    widthMm: number,
    heightMm: number,
    businessName: string,
    saveToPath?: string
  ): Promise<{ pdfPath: string; base64: string }> {
    const html = renderBarcodeLabelsHtml(items, widthMm, heightMm, businessName);
    const outPath = saveToPath || path.join(this.pdfOutputDir, `labels-${Date.now()}.pdf`);
    const pdfBuffer = await this.renderHtmlToPdfBuffer(html, { pageSize: 'A4', printBackground: true });
    fs.writeFileSync(outPath, pdfBuffer);
    return { pdfPath: outPath, base64: pdfBuffer.toString('base64') };
  }

  async openFileInOs(filePath: string): Promise<void> {
    await shell.openPath(filePath);
  }

  async openCashDrawerTcp(tcpUri: string): Promise<void> {
    const kick = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);
    await this.sendRawTcpEscPos(tcpUri, kick);
  }

  private async printHtmlInHiddenWindow(
    html: string,
    opts: {
      printerName?: string;
      silent: boolean;
      copies: number;
      pageSize: 'A4' | { width: number; height: number };
    }
  ): Promise<void> {
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    try {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await new Promise<void>((resolve, reject) => {
        win.webContents.print(
          {
            silent: opts.silent,
            printBackground: true,
            deviceName: opts.printerName,
            copies: opts.copies,
            pageSize: opts.pageSize,
          },
          (success, failureReason) => {
            if (success) resolve();
            else reject(new Error(failureReason || 'Print cancelled or failed.'));
          }
        );
      });
    } finally {
      if (!win.isDestroyed()) win.close();
    }
  }

  private async renderHtmlToPdfBuffer(
    html: string,
    opts: { pageSize: 'A4'; printBackground: boolean }
  ): Promise<Buffer> {
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    try {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      return await win.webContents.printToPDF({
        pageSize: opts.pageSize,
        printBackground: opts.printBackground,
      });
    } finally {
      if (!win.isDestroyed()) win.close();
    }
  }

  private sendRawTcpEscPos(tcpUri: string, bytes: Uint8Array): Promise<void> {
    const clean = tcpUri.replace('tcp://', '');
    const [host, portStr] = clean.split(':');
    const port = Number(portStr || 9100);
    if (!host) return Promise.reject(new Error('Invalid TCP printer URI'));
    return new Promise((resolve, reject) => {
      const sock = new net.Socket();
      sock.setTimeout(5000);
      sock.connect(port, host, () => {
        sock.write(bytes, (err) => {
          sock.end();
          if (err) reject(err);
          else resolve();
        });
      });
      sock.on('error', (err) => reject(err));
      sock.on('timeout', () => {
        sock.destroy();
        reject(new Error('Printer TCP timeout'));
      });
    });
  }

  private logPrint(
    saleId: string,
    docType: 'THERMAL_58' | 'THERMAL_80' | 'A4_INVOICE' | 'BARCODE_LABEL',
    printerName: string,
    copies: number,
    isReprint: boolean,
    status: string,
    errorMsg: string | null,
    printedBy: string
  ): void {
    this.db
      .prepare(
        `INSERT INTO print_history (id, sale_id, doc_type, printer_name, copies, is_reprint, status, error_message, printed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), saleId, docType, printerName, copies, isReprint ? 1 : 0, status, errorMsg, printedBy, new Date().toISOString());
  }
}
