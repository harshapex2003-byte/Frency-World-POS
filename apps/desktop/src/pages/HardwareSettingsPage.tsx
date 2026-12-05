import React, { useEffect, useState } from 'react';
import type { BusinessSettings, PaperSize } from '@frency/shared';
import { Barcode, Printer, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const HardwareSettingsPage: React.FC = () => {
  const { session, settings, refreshSettings, notify } = useApp();
  const token = session?.token ?? '';

  const [printers, setPrinters] = useState<Array<{ name: string; displayName: string; isDefault: boolean }>>([]);
  const [form, setForm] = useState<Partial<BusinessSettings>>({});
  const [scannerTest, setScannerTest] = useState('');
  const [drawerTcp, setDrawerTcp] = useState('tcp://192.168.1.50:9100');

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
    notify('success', 'Hardware & printer settings saved.');
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Hardware &amp; Printer Settings</h1>
          <p className="text-xs text-slate-500">Configure 58mm/80mm thermal printers, A4 printers, barcode scanners, and cash drawers</p>
        </div>
        <button type="button" onClick={() => void scanPrinters()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Windows Printers
        </button>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="rounded-xl bg-white border border-slate-200 p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="font-semibold text-slate-600">Default Thermal Receipt Printer</label>
            <select value={form.defaultReceiptPrinter || ''} onChange={(e) => setForm({ ...form, defaultReceiptPrinter: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
              <option value="">Windows Print Dialog / Default</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>{p.displayName}</option>
              ))}
            </select>
            <input
              placeholder="Or Network ESC/POS URI (e.g. tcp://192.168.1.50:9100)"
              value={form.defaultReceiptPrinter || ''}
              onChange={(e) => setForm({ ...form, defaultReceiptPrinter: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 mt-1.5"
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
            <label className="font-semibold text-slate-600">Default A4 Invoice Printer</label>
            <select value={form.defaultA4Printer || ''} onChange={(e) => setForm({ ...form, defaultA4Printer: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
              <option value="">Windows Print Dialog / Default</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>{p.displayName}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold text-slate-600">Label Width (mm)</label>
              <input type="number" value={form.labelWidthMm ?? 50} onChange={(e) => setForm({ ...form, labelWidthMm: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
            </div>
            <div>
              <label className="font-semibold text-slate-600">Label Height (mm)</label>
              <input type="number" value={form.labelHeightMm ?? 25} onChange={(e) => setForm({ ...form, labelHeightMm: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-2">
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={Boolean(form.autoPrintReceipt)} onChange={(e) => setForm({ ...form, autoPrintReceipt: e.target.checked })} />
            Auto-Print Thermal Receipt after Sale
          </label>
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={Boolean(form.openCashDrawerOnCash)} onChange={(e) => setForm({ ...form, openCashDrawerOnCash: e.target.checked })} />
            Open Cash Drawer on Cash Sale (ESC/POS)
          </label>
        </div>

        <button type="submit" className="rounded-lg bg-[#DB2777] px-5 py-2.5 font-bold text-white">Save Hardware Settings</button>
      </form>

      {/* Diagnostic & Test Tools */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
          <h2 className="font-bold text-[#172554] flex items-center gap-1.5"><Barcode className="h-4 w-4 text-[#DB2777]" /> USB / Bluetooth Barcode Scanner Test</h2>
          <p className="text-slate-500">Click below and scan any barcode (EAN-13, Code 128, UPC) to verify HID keyboard input:</p>
          <input
            value={scannerTest}
            onChange={(e) => setScannerTest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                notify('success', `Scanner OK! Read barcode: ${scannerTest}`);
              }
            }}
            placeholder="Focus here and scan..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
          <h2 className="font-bold text-[#172554] flex items-center gap-1.5"><Printer className="h-4 w-4 text-[#DB2777]" /> Cash Drawer &amp; ESC/POS Kick Test</h2>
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
              Test Kick
            </button>
          </div>
          <p className="text-[11px] text-slate-400">For USB/Bluetooth printers, set your thermal printer as a Windows Printer and test via Sales History reprint.</p>
        </div>
      </div>
    </div>
  );
};
