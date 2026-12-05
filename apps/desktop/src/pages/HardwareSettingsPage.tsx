import React, { useEffect, useState } from 'react';
import { formatLkr, renderThermalReceiptHtml, type BusinessSettings, type PaperSize } from '@frency/shared';
import { Barcode, Eye, Printer, RefreshCw, Wrench } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal } from '../components/UiPrimitives';

export const HardwareSettingsPage: React.FC = () => {
  const { session, settings, refreshSettings, notify } = useApp();
  const token = session?.token ?? '';

  const [printers, setPrinters] = useState<Array<{ name: string; displayName: string; isDefault: boolean }>>([]);
  const [form, setForm] = useState<Partial<BusinessSettings>>({});
  const [scannerTest, setScannerTest] = useState('');
  const [drawerTcp, setDrawerTcp] = useState('tcp://192.168.1.50:9100');
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  const scanPrinters = async () => {
    if (!token) return;
    const list = await window.frencyApi.hardware.listPrinters(token);
    setPrinters(list);
  };

  useEffect(() => {
    void scanPrinters();
  }, [token]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await window.frencyApi.settings.update(token, form);
    await refreshSettings();
    notify('success', 'Hardware & printer settings saved persistently.');
  };

  const handleImageUpload = (field: 'businessStampDataUrl' | 'authorizedSignatureDataUrl') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm((prev) => ({ ...prev, [field]: String(reader.result) }));
    reader.readAsDataURL(file);
  };

  const sampleThermalHtml = settings
    ? renderThermalReceiptHtml(
        {
          settings: { ...settings, ...form } as BusinessSettings,
          sale: {
            id: 'preview',
            billNumber: 'PREVIEW-001',
            invoiceNumber: null,
            status: 'COMPLETED',
            paymentStatus: 'PARTIALLY_PAID',
            paymentMethod: 'SPLIT',
            counterNumber: settings.counterNumber,
            cashierId: session?.user.id || 'u1',
            cashierName: session?.user.fullName || 'Cashier',
            shiftId: null,
            customerId: null,
            customerName: 'Sample Customer',
            customerPhone: '0770000000',
            customerAddress: null,
            subtotalCents: 500000,
            itemDiscountCents: 25000,
            billDiscountCents: 25000,
            totalDiscountCents: 50000,
            taxAmountCents: 0,
            grandTotalCents: 450000,
            paidAmountCents: 300000,
            outstandingCents: 150000,
            cashReceivedCents: 300000,
            changeGivenCents: 0,
            totalCostCents: 0,
            grossProfitCents: 0,
            dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
            notes: null,
            createdAt: new Date().toISOString(),
            items: [
              {
                id: '1',
                saleId: 'preview',
                itemType: 'PRODUCT',
                productId: null,
                serviceId: null,
                sku: 'ATL-120',
                barcode: '479000100001',
                name: 'Atlas CR Book 120P (Sample)',
                nameSi: 'ඇට්ලස් CR පොත',
                qty: 5,
                unitPriceCents: 100000,
                costPriceCents: 0,
                originalAmountCents: 500000,
                discountType: 'FIXED',
                discountValue: 25000,
                discountCents: 25000,
                finalAmountCents: 475000,
              },
            ],
            payments: [{ id: 'p1', saleId: 'preview', method: 'CASH', amountCents: 300000, reference: null, createdAt: new Date().toISOString() }],
          },
          language: settings.defaultLanguage,
        },
        (form.defaultPaperSize || '80mm') as PaperSize
      )
    : '';

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Hardware &amp; Direct Thermal Printer Settings</h1>
          <p className="text-xs text-slate-500">Dedicated receipt, A4 invoice, and barcode label printer configuration</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setPreviewOpen(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold">
            <Eye className="h-3.5 w-3.5" /> Receipt Preview
          </button>
          <button type="button" onClick={() => void scanPrinters()} className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-2 text-xs font-bold text-white">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Windows Printers ({printers.length})
          </button>
        </div>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="rounded-xl bg-white border border-slate-200 p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="font-semibold text-slate-600">Dedicated Thermal Receipt Printer</label>
            <select value={form.defaultReceiptPrinter || ''} onChange={(e) => setForm({ ...form, defaultReceiptPrinter: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
              <option value="">-- Select Thermal Printer --</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>{p.displayName} {p.isDefault ? '(Windows Default)' : ''}</option>
              ))}
            </select>
            <input
              placeholder="Or Network ESC/POS URI (e.g. tcp://192.168.1.50:9100)"
              value={form.defaultReceiptPrinter || ''}
              onChange={(e) => setForm({ ...form, defaultReceiptPrinter: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 mt-1.5 font-mono"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-600">Thermal Paper Size</label>
            <div className="flex gap-2 mt-1">
              {(['58mm', '80mm'] as PaperSize[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setForm({ ...form, defaultPaperSize: sz })}
                  className={`flex-1 py-2 rounded-lg font-bold border ${form.defaultPaperSize === sz ? 'bg-[#172554] text-white border-[#172554]' : 'bg-white border-slate-300'}`}
                >
                  {sz} Thermal Paper
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-600">Separate A4 Invoice Printer</label>
            <select value={form.defaultA4Printer || ''} onChange={(e) => setForm({ ...form, defaultA4Printer: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
              <option value="">Windows Print Dialog / Default</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>{p.displayName}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-semibold text-slate-600">Barcode Label Printer</label>
            <select value={form.defaultLabelPrinter || ''} onChange={(e) => setForm({ ...form, defaultLabelPrinter: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
              <option value="">Windows Print Dialog / PDF</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>{p.displayName}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="font-semibold text-slate-600">Label W (mm)</label>
              <input type="number" value={form.labelWidthMm ?? 50} onChange={(e) => setForm({ ...form, labelWidthMm: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 mt-1" />
            </div>
            <div>
              <label className="font-semibold text-slate-600">Label H (mm)</label>
              <input type="number" value={form.labelHeightMm ?? 25} onChange={(e) => setForm({ ...form, labelHeightMm: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 mt-1" />
            </div>
            <div>
              <label className="font-semibold text-slate-600">Receipt Copies</label>
              <input type="number" min="1" max="5" value={form.receiptCopies ?? 1} onChange={(e) => setForm({ ...form, receiptCopies: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 mt-1" />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-600">Receipt Footer Message</label>
            <input value={form.receiptFooterMessage || ''} onChange={(e) => setForm({ ...form, receiptFooterMessage: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>

          <div>
            <label className="font-semibold text-slate-600">A4 Invoice Stamp Image (Optional)</label>
            <input type="file" accept="image/*" onChange={handleImageUpload('businessStampDataUrl')} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Authorized Signature Image (Optional)</label>
            <input type="file" accept="image/*" onChange={handleImageUpload('authorizedSignatureDataUrl')} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 mt-1" />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-2 border-t border-slate-100">
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={Boolean(form.autoPrintReceipt)} onChange={(e) => setForm({ ...form, autoPrintReceipt: e.target.checked })} />
            Automatic Receipt Printing after Sale
          </label>
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={form.silentPrintReceipt !== false} onChange={(e) => setForm({ ...form, silentPrintReceipt: e.target.checked })} />
            Silent Direct Printing (No Dialog)
          </label>
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={form.printReceiptLogo !== false} onChange={(e) => setForm({ ...form, printReceiptLogo: e.target.checked })} />
            Print Logo on Thermal Receipt
          </label>
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={form.autoCutReceipt !== false} onChange={(e) => setForm({ ...form, autoCutReceipt: e.target.checked })} />
            Auto Paper Cut (ESC/POS)
          </label>
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={Boolean(form.openCashDrawerOnCash)} onChange={(e) => setForm({ ...form, openCashDrawerOnCash: e.target.checked })} />
            Open Cash Drawer on Cash Sale
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="submit" className="rounded-lg bg-[#DB2777] px-5 py-2.5 font-bold text-white">Save Hardware Settings</button>
          <button
            type="button"
            onClick={async () => {
              const res = await window.frencyApi.hardware.printTestThermal(token, (form.defaultPaperSize || '80mm') as PaperSize);
              if (res.success) notify('success', 'Test thermal receipt submitted to configured printer.');
              else notify('error', res.error || 'Thermal printer test failed.');
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-4 py-2.5 font-bold text-white"
          >
            <Printer className="h-4 w-4" /> Test Thermal Receipt
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await window.frencyApi.hardware.generateLabelsPdf(
                token,
                [{ name: 'Test Label', sku: 'TEST-01', barcode: '200000000001', retailPriceCents: 25000, copies: 2 }],
                false
              );
              if (res) await window.frencyApi.hardware.openFile(token, res.pdfPath);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 font-bold text-slate-700"
          >
            <Barcode className="h-4 w-4" /> Test Barcode Label
          </button>
        </div>
      </form>

      {/* Diagnostic & Test Tools */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
          <h2 className="font-bold text-[#172554] flex items-center gap-1.5"><Barcode className="h-4 w-4 text-[#DB2777]" /> USB / Bluetooth Barcode Scanner Test</h2>
          <input
            value={scannerTest}
            onChange={(e) => setScannerTest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                notify('success', `Scanner OK! Read barcode: ${scannerTest}`);
              }
            }}
            placeholder="Focus here and scan any EAN-13 / Code 128 barcode..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
          <h2 className="font-bold text-[#172554] flex items-center gap-1.5"><Wrench className="h-4 w-4 text-[#DB2777]" /> Printer Troubleshooting &amp; Cash Drawer</h2>
          <div className="flex gap-2">
            <input value={drawerTcp} onChange={(e) => setDrawerTcp(e.target.value)} className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            <button
              type="button"
              onClick={async () => {
                try {
                  await window.frencyApi.hardware.testCashDrawer(token, drawerTcp);
                  notify('success', 'Cash drawer pulse sent.');
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Drawer test failed');
                }
              }}
              className="rounded-lg bg-[#172554] px-3 py-2 font-bold text-white"
            >
              Test Drawer
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Note: If your configured thermal printer is unplugged or powered off, POS sales still save safely in SQLite and allow retrying the receipt print without duplicating the sale.
          </p>
        </div>
      </div>

      <Modal open={previewOpen} title={`Thermal Preview (${form.defaultPaperSize || '80mm'} — Sample Cash + Credit)`} onClose={() => setPreviewOpen(false)} maxWidthClass="max-w-lg">
        <div className="flex justify-center bg-slate-100 p-4 rounded-lg overflow-auto max-h-[65vh]">
          <iframe
            title="Thermal Sample Preview"
            srcDoc={sampleThermalHtml}
            className="bg-white shadow border border-slate-300"
            style={{ width: form.defaultPaperSize === '58mm' ? '245px' : '335px', height: '480px' }}
          />
        </div>
      </Modal>
    </div>
  );
};
