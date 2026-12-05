import React, { useCallback, useEffect, useState } from 'react';
import { formatLkr, toCents, type Product, type ServiceItem } from '@frency/shared';
import { Plus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal } from '../components/UiPrimitives';

export const ServicesPage: React.FC = () => {
  const { session, notify } = useApp();
  const token = session?.token ?? '';
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<{
    id?: string;
    name: string;
    nameSi: string;
    code: string;
    category: string;
    pricingUnit: ServiceItem['pricingUnit'];
    priceStr: string;
    costStr: string;
    materialProductId: string;
    materialQtyPerUnit: string;
  }>({
    name: '',
    nameSi: '',
    code: '',
    category: 'Printing',
    pricingUnit: 'PAGE',
    priceStr: '0',
    costStr: '0',
    materialProductId: '',
    materialQtyPerUnit: '0',
  });

  const load = useCallback(async () => {
    if (!token) return;
    const [srvs, prods] = await Promise.all([
      window.frencyApi.inventory.listServices(token),
      window.frencyApi.inventory.listProducts(token),
    ]);
    setServices(srvs);
    setProducts(prods);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await window.frencyApi.inventory.upsertService(token, {
      id: form.id,
      name: form.name,
      nameSi: form.nameSi,
      code: form.code,
      category: form.category,
      pricingUnit: form.pricingUnit,
      defaultPriceCents: toCents(form.priceStr),
      costEstimateCents: toCents(form.costStr),
      materialProductId: form.materialProductId || null,
      materialQtyPerUnit: Number(form.materialQtyPerUnit || 0),
      isActive: true,
    });
    setModalOpen(false);
    await load();
    notify('success', 'Service saved.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Printing &amp; Graphic Design Services</h1>
          <p className="text-xs text-slate-500">Manage printing, laminating, binding, mug printing, and optional material tracking</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm({
              name: '',
              nameSi: '',
              code: `SRV-${Date.now().toString().slice(-4)}`,
              category: 'Printing',
              pricingUnit: 'PAGE',
              priceStr: '50',
              costStr: '10',
              materialProductId: '',
              materialQtyPerUnit: '0',
            });
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-bold text-white"
        >
          <Plus className="h-4 w-4" /> Add Service
        </button>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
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
            {services.map((s) => (
              <tr key={s.id}>
                <td className="p-3">
                  <div className="font-bold text-slate-900">{s.name}</div>
                  {s.nameSi && <div className="text-[11px] text-slate-500">{s.nameSi}</div>}
                </td>
                <td className="p-3 font-mono">{s.code}</td>
                <td className="p-3">{s.category}</td>
                <td className="p-3">{s.pricingUnit}</td>
                <td className="p-3 text-right font-bold tabular-nums">{formatLkr(s.defaultPriceCents)}</td>
                <td className="p-3 text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setForm({
                        id: s.id,
                        name: s.name,
                        nameSi: s.nameSi,
                        code: s.code,
                        category: s.category,
                        pricingUnit: s.pricingUnit,
                        priceStr: (s.defaultPriceCents / 100).toFixed(2),
                        costStr: (s.costEstimateCents / 100).toFixed(2),
                        materialProductId: s.materialProductId || '',
                        materialQtyPerUnit: String(s.materialQtyPerUnit || 0),
                      });
                      setModalOpen(true);
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1 font-semibold"
                  >
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={modalOpen} title={form.id ? 'Edit Service' : 'New Service'} onClose={() => setModalOpen(false)}>
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3 text-xs">
          <input required placeholder="Service Name (English)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <input placeholder="Service Name (Sinhala)" value={form.nameSi} onChange={(e) => setForm({ ...form, nameSi: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
            <select value={form.pricingUnit} onChange={(e) => setForm({ ...form, pricingUnit: e.target.value as ServiceItem['pricingUnit'] })} className="rounded-lg border border-slate-300 px-3 py-2">
              {['PAGE', 'SHEET', 'ITEM', 'SIZE', 'CUSTOM'].map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold text-slate-600">Selling Price (LKR)</label>
              <input required type="number" step="0.01" value={form.priceStr} onChange={(e) => setForm({ ...form, priceStr: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
            </div>
            <div>
              <label className="font-semibold text-slate-600">Est. Cost (LKR)</label>
              <input type="number" step="0.01" value={form.costStr} onChange={(e) => setForm({ ...form, costStr: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
            </div>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Linked Material Stock (Optional)</label>
            <select value={form.materialProductId} onChange={(e) => setForm({ ...form, materialProductId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
              <option value="">None</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.stockQty} left)</option>
              ))}
            </select>
          </div>
          <button type="submit" className="w-full rounded-lg bg-[#DB2777] py-2.5 font-bold text-white">Save Service</button>
        </form>
      </Modal>
    </div>
  );
};
