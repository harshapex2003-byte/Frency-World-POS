'use client';

import React, { useState } from 'react';
import { formatLkr, renderThermalReceiptHtml, toCents, type BusinessSettings, type PaperSize } from '@frency/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Eye, PackageCheck, Plus, Printer, Upload } from 'lucide-react';
import { toDocSettings, type WebProductRow, type WebServiceRow, type WebSettingsRow } from '@/lib/webTypes';

interface ServicesSectionProps {
  supabase: SupabaseClient;
  services: WebServiceRow[];
  products: WebProductRow[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onStatus: (msg: string) => void;
}

export const ServicesModule: React.FC<ServicesSectionProps> = ({
  supabase,
  services,
  products,
  canManage,
  onRefresh,
  onStatus,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{
    id?: string;
    name: string;
    name_si: string;
    code: string;
    category: string;
    pricing_unit: WebServiceRow['pricing_unit'];
    priceStr: string;
    costStr: string;
    material_product_id: string;
    material_qty_per_unit: string;
    is_active: boolean;
    version: number;
  }>({
    name: '',
    name_si: '',
    code: '',
    category: 'Printing',
    pricing_unit: 'PAGE',
    priceStr: '50',
    costStr: '10',
    material_product_id: '',
    material_qty_per_unit: '0',
    is_active: true,
    version: 1,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const id = form.id || `srv-${crypto.randomUUID()}`;
      const nextVer = form.id ? (form.version || 1) + 1 : 1;
      const now = new Date().toISOString();
      const { error } = await supabase.from('services_sync').upsert({
        id,
        name: form.name.trim(),
        name_si: form.name_si.trim(),
        code: form.code.trim(),
        category: form.category.trim() || 'Printing',
        pricing_unit: form.pricing_unit,
        default_price_cents: toCents(form.priceStr),
        cost_estimate_cents: toCents(form.costStr),
        material_product_id: form.material_product_id || null,
        material_qty_per_unit: Number(form.material_qty_per_unit || 0),
        is_active: form.is_active,
        version: nextVer,
        updated_at: now,
      });
      if (error) {
        if (error.message.includes('PGRST205') || error.code === '42P01') {
          throw new Error('Please run supabase/migrations/007_v11_unified_erp_sync.sql in Supabase SQL Editor first to sync Printing Services.');
        }
        throw error;
      }
      setModalOpen(false);
      onStatus(`Service "${form.name}" saved & syncing to Shop POS.`);
      await onRefresh();
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Failed to save service');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-4 rounded-xl border border-slate-200">
        <div>
          <h2 className="text-base font-extrabold text-[#172554] flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-[#DB2777]" /> Printing &amp; Graphic Design Services
          </h2>
          <p className="text-slate-500">Manage printing, laminating, binding, mug printing, and material consumption rules</p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => {
              setForm({
                name: '',
                name_si: '',
                code: `SRV-${Date.now().toString().slice(-4)}`,
                category: 'Printing',
                pricing_unit: 'PAGE',
                priceStr: '50',
                costStr: '10',
                material_product_id: '',
                material_qty_per_unit: '0',
                is_active: true,
                version: 1,
              });
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3.5 py-2 font-bold text-white"
          >
            <Plus className="h-4 w-4" /> Add Service
          </button>
        )}
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
            <tr>
              <th className="p-3">Service Name</th>
              <th className="p-3">Code</th>
              <th className="p-3">Category</th>
              <th className="p-3">Unit</th>
              <th className="p-3 text-right">Price</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {services.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-400">
                  No synced printing services yet (create online or sign into Shop PC after migration 007).
                </td>
              </tr>
            ) : (
              services.map((s) => (
                <tr key={s.id} className={!s.is_active ? 'opacity-50' : ''}>
                  <td className="p-3">
                    <div className="font-bold text-[#172554]">{s.name}</div>
                    {s.name_si && <div className="text-[11px] text-slate-500">{s.name_si}</div>}
                  </td>
                  <td className="p-3 font-mono">{s.code}</td>
                  <td className="p-3">{s.category}</td>
                  <td className="p-3">{s.pricing_unit}</td>
                  <td className="p-3 text-right font-bold tabular-nums">{formatLkr(s.default_price_cents)}</td>
                  <td className="p-3 text-right">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm({
                            id: s.id,
                            name: s.name,
                            name_si: s.name_si || '',
                            code: s.code,
                            category: s.category,
                            pricing_unit: s.pricing_unit,
                            priceStr: String(s.default_price_cents / 100),
                            costStr: String(s.cost_estimate_cents / 100),
                            material_product_id: s.material_product_id || '',
                            material_qty_per_unit: String(s.material_qty_per_unit || 0),
                            is_active: s.is_active,
                            version: s.version || 1,
                          });
                          setModalOpen(true);
                        }}
                        className="rounded border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-50"
                      >
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
          <form onSubmit={(e) => void handleSave(e)} className="w-full max-w-lg rounded-2xl bg-white p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-extrabold text-[#172554]">{form.id ? 'Edit Printing Service' : 'Create Printing Service'}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="font-semibold">Service Name (EN)</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              <div><label className="font-semibold">Sinhala Name</label><input value={form.name_si} onChange={(e) => setForm({ ...form, name_si: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              <div><label className="font-semibold">Code</label><input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              <div>
                <label className="font-semibold">Pricing Unit</label>
                <select value={form.pricing_unit} onChange={(e) => setForm({ ...form, pricing_unit: e.target.value as WebServiceRow['pricing_unit'] })} className="w-full rounded-lg border px-2.5 py-2 mt-1">
                  {(['PAGE', 'SHEET', 'ITEM', 'SIZE', 'CUSTOM'] as const).map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <div><label className="font-semibold">Default Price (LKR)</label><input required type="number" step="0.01" value={form.priceStr} onChange={(e) => setForm({ ...form, priceStr: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              <div><label className="font-semibold">Estimated Cost (LKR)</label><input type="number" step="0.01" value={form.costStr} onChange={(e) => setForm({ ...form, costStr: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              <div>
                <label className="font-semibold">Linked Material (Optional)</label>
                <select value={form.material_product_id} onChange={(e) => setForm({ ...form, material_product_id: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1">
                  <option value="">-- No Material Deduction --</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock_qty})</option>)}
                </select>
              </div>
              <div><label className="font-semibold">Material Qty / Unit</label><input type="number" step="0.01" value={form.material_qty_per_unit} onChange={(e) => setForm({ ...form, material_qty_per_unit: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border px-4 py-2 font-semibold">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#DB2777] px-4 py-2 font-bold text-white">{busy ? 'Saving...' : 'Save Service'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

interface PrinterSettingsProps {
  supabase: SupabaseClient;
  settings: WebSettingsRow | null;
  onRefresh: () => Promise<void>;
  onStatus: (msg: string) => void;
}

export const PrinterSettingsModule: React.FC<PrinterSettingsProps> = ({
  supabase,
  settings,
  onRefresh,
  onStatus,
}) => {
  const [draft, setDraft] = useState<Partial<WebSettingsRow> | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const effective = draft ?? settings;

  const handleImageUpload = (field: 'business_stamp_data_url' | 'authorized_signature_data_url') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !effective) return;
    const reader = new FileReader();
    reader.onload = () => setDraft({ ...effective, [field]: String(reader.result) });
    reader.readAsDataURL(file);
  };

  if (!effective) {
    return <div className="rounded-xl bg-white p-6 border border-slate-200 text-xs text-slate-500">Sync settings from Shop PC first to edit remote hardware &amp; printer preferences.</div>;
  }

  const savePrinterSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      ...effective,
      id: 'default',
      version: (effective.version || 1) + 1,
      updated_at: new Date().toISOString(),
    };
    let { error } = await supabase.from('business_settings_sync').upsert(payload);
    if (error && (error.message.includes('PGRST204') || error.code === 'PGRST204')) {
      for (const k of [
        'counter_number', 'default_receipt_printer', 'default_a4_printer', 'default_label_printer',
        'open_cash_drawer_on_cash', 'auto_cut_receipt', 'backup_retention_daily', 'backup_retention_weekly',
        'backup_retention_monthly', 'storage_warning_threshold_percent',
      ]) {
        delete payload[k];
      }
      ({ error } = await supabase.from('business_settings_sync').upsert(payload));
    }
    if (error) {
      onStatus(error.message);
      return;
    }
    setDraft(null);
    onStatus('Printer & Receipt Settings pushed to cloud and syncing to Shop PC.');
    await onRefresh();
  };

  const docSet = toDocSettings(effective as WebSettingsRow) as BusinessSettings;
  const sampleHtml = renderThermalReceiptHtml(
    {
      settings: docSet,
      sale: {
        id: 'preview', billNumber: 'PREVIEW-001', invoiceNumber: null, status: 'COMPLETED',
        paymentStatus: 'PARTIALLY_PAID', paymentMethod: 'SPLIT', counterNumber: effective.counter_number || 'Counter 1',
        cashierId: 'web', cashierName: 'Cashier', shiftId: null, customerId: null, customerName: 'Sample Customer',
        customerPhone: '0770000000', customerAddress: null, subtotalCents: 500000, itemDiscountCents: 25000,
        billDiscountCents: 25000, totalDiscountCents: 50000, taxAmountCents: 0, grandTotalCents: 450000,
        paidAmountCents: 300000, outstandingCents: 150000, cashReceivedCents: 300000, changeGivenCents: 0,
        totalCostCents: 0, grossProfitCents: 0, dueDate: null, notes: null, createdAt: new Date().toISOString(),
        items: [{
          id: '1', saleId: 'preview', itemType: 'PRODUCT', productId: null, serviceId: null,
          sku: 'ATL-120', barcode: '479000100001', name: 'Atlas CR Book 120P (Sample)', nameSi: 'ඇට්ලස් CR පොත',
          qty: 5, unitPriceCents: 100000, costPriceCents: 0, originalAmountCents: 500000,
          discountType: 'FIXED', discountValue: 25000, discountCents: 25000, finalAmountCents: 475000,
        }],
        payments: [{ id: 'p1', saleId: 'preview', method: 'CASH', amountCents: 300000, reference: null, createdAt: new Date().toISOString() }],
      },
      language: 'en',
    },
    (effective.default_paper_size || '80mm') as PaperSize
  );

  return (
    <div className="space-y-4 text-xs max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-extrabold text-[#172554] flex items-center gap-2"><Printer className="h-5 w-5 text-[#DB2777]" /> Hardware &amp; Direct Thermal Printer Settings</h2>
          <p className="text-slate-500">Remote printer routing, ESC/POS drawer kick, stamp/signature &amp; receipt layout templates synced to Shop PC</p>
        </div>
        <button type="button" onClick={() => setPreviewOpen(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-bold text-[#172554]">
          <Eye className="h-3.5 w-3.5" /> Thermal Receipt Preview
        </button>
      </div>

      <form onSubmit={(e) => void savePrinterSettings(e)} className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-slate-600">Dedicated Thermal Receipt Printer (Windows Name or tcp://IP:9100)</label>
            <input value={effective.default_receipt_printer || ''} onChange={(e) => setDraft({ ...effective, default_receipt_printer: e.target.value })} placeholder="e.g. POS-80C or tcp://192.168.1.50:9100" className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1 font-mono" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Default A4 Invoice Printer</label>
            <input value={effective.default_a4_printer || ''} onChange={(e) => setDraft({ ...effective, default_a4_printer: e.target.value })} placeholder="e.g. EPSON L3210 Series" className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Default Barcode Label Printer</label>
            <input value={effective.default_label_printer || ''} onChange={(e) => setDraft({ ...effective, default_label_printer: e.target.value })} placeholder="Optional Windows label printer" className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Thermal Paper Width &amp; Copies</label>
            <div className="grid grid-cols-2 gap-2 mt-1">
              <select value={effective.default_paper_size || '80mm'} onChange={(e) => setDraft({ ...effective, default_paper_size: e.target.value as '58mm' | '80mm' })} className="rounded-lg border px-2.5 py-2">
                <option value="80mm">80mm Thermal</option>
                <option value="58mm">58mm Thermal</option>
              </select>
              <input type="number" min={1} max={5} value={effective.receipt_copies ?? 1} onChange={(e) => setDraft({ ...effective, receipt_copies: Number(e.target.value || 1) })} className="rounded-lg border px-2.5 py-2" />
            </div>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Business Stamp (A4 Invoices)</label>
            <label className="mt-1 flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 cursor-pointer hover:bg-slate-50">
              <Upload className="h-4 w-4 text-[#DB2777]" />
              <span>{effective.business_stamp_data_url ? 'Stamp Uploaded (Replace)' : 'Upload Stamp Image'}</span>
              <input type="file" accept="image/*" onChange={handleImageUpload('business_stamp_data_url')} className="hidden" />
            </label>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Authorized Signature (A4 Invoices)</label>
            <label className="mt-1 flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 cursor-pointer hover:bg-slate-50">
              <Upload className="h-4 w-4 text-[#DB2777]" />
              <span>{effective.authorized_signature_data_url ? 'Signature Uploaded (Replace)' : 'Upload Signature Image'}</span>
              <input type="file" accept="image/*" onChange={handleImageUpload('authorized_signature_data_url')} className="hidden" />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap gap-4 pt-2 border-t border-slate-100">
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={Boolean(effective.auto_print_receipt)} onChange={(e) => setDraft({ ...effective, auto_print_receipt: e.target.checked })} /> Auto-Print Receipt on Complete Sale</label>
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={effective.silent_print_receipt !== false} onChange={(e) => setDraft({ ...effective, silent_print_receipt: e.target.checked })} /> Direct Silent Printing</label>
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={effective.print_receipt_logo !== false} onChange={(e) => setDraft({ ...effective, print_receipt_logo: e.target.checked })} /> Show Shop Logo on Thermal Receipt</label>
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={effective.auto_cut_receipt !== false} onChange={(e) => setDraft({ ...effective, auto_cut_receipt: e.target.checked })} /> ESC/POS Auto-Cut</label>
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={Boolean(effective.open_cash_drawer_on_cash)} onChange={(e) => setDraft({ ...effective, open_cash_drawer_on_cash: e.target.checked })} /> Kick Cash Drawer on Cash Sales</label>
        </div>

        <button type="submit" className="rounded-lg bg-[#DB2777] px-5 py-2.5 font-bold text-white">Save &amp; Sync Hardware Settings</button>
      </form>

      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
          <div className="w-full max-w-md rounded-2xl bg-white p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-2">
              <strong className="text-sm text-[#172554]">Thermal Receipt Preview ({effective.default_paper_size || '80mm'})</strong>
              <button type="button" onClick={() => setPreviewOpen(false)} className="rounded border px-2.5 py-1 font-bold">Close</button>
            </div>
            <iframe title="Thermal Preview" srcDoc={sampleHtml} className="w-full h-[65vh] border rounded-lg bg-white" />
          </div>
        </div>
      )}
    </div>
  );
};
