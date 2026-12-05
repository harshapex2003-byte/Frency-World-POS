import React, { useCallback, useEffect, useState } from 'react';
import { formatLkr, generateOfflineBarcodeSvg, toCents, type Category, type Product } from '@frency/shared';
import { Barcode, Download, FolderTree, PackagePlus, Plus, Printer, Search, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal } from '../components/UiPrimitives';

export const InventoryPage: React.FC = () => {
  const { session, settings, syncRevision, notify, can } = useApp();
  const token = session?.token ?? '';
  const canSeeCost = session?.user.role === 'SUPER_ADMIN' || session?.user.role === 'SUPERVISOR';

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catForm, setCatForm] = useState<{
    id?: string;
    name: string;
    nameSi: string;
    parentId: string;
    color: string;
    icon: string;
    displayOrder: number;
    isActive: boolean;
  }>({ name: '', nameSi: '', parentId: '', color: '#172554', icon: 'Tag', displayOrder: 0, isActive: true });
  const [reassignFromId, setReassignFromId] = useState('');
  const [reassignToId, setReassignToId] = useState('');

  const [editing, setEditing] = useState<Partial<Product> & { purchaseStr?: string; retailStr?: string }>({});
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustForm, setAdjustForm] = useState<{
    movementType: 'PURCHASE' | 'ADJUSTMENT_ADD' | 'ADJUSTMENT_SUB' | 'DAMAGED' | 'MISSING';
    qty: string;
    reason: string;
  }>({ movementType: 'PURCHASE', qty: '1', reason: '' });

  const [labelSelection, setLabelSelection] = useState<Record<string, number>>({});

  const loadData = useCallback(async () => {
    if (!token) return;
    const [prods, cats] = await Promise.all([
      window.frencyApi.inventory.listProducts(token, { search, onlyLowStock: onlyLow }),
      window.frencyApi.inventory.listCategories(token, true),
    ]);
    setProducts(prods);
    setCategories(cats);
  }, [token, search, onlyLow]);

  useEffect(() => {
    void loadData();
  }, [loadData, syncRevision]);

  const openNewProduct = async () => {
    const autoBarcode = await window.frencyApi.inventory.generateBarcode(token);
    setEditing({
      name: '',
      nameSi: '',
      sku: `FW-${Date.now().toString().slice(-6)}`,
      barcode: autoBarcode,
      categoryId: categories[0]?.id ?? null,
      purchaseStr: '0',
      retailStr: '0',
      stockQty: 0,
      minStockLevel: 5,
      unitOfMeasure: 'pcs',
      size: '',
      colour: '',
      isFrequentlySold: false,
      isActive: true,
    });
    setProductModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditing({
      ...p,
      purchaseStr: (p.purchasePriceCents / 100).toFixed(2),
      retailStr: (p.retailPriceCents / 100).toFixed(2),
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await window.frencyApi.inventory.upsertProduct(token, {
        id: editing.id,
        name: editing.name || '',
        nameSi: editing.nameSi || '',
        sku: editing.sku || '',
        barcode: editing.barcode || '',
        categoryId: editing.categoryId ?? null,
        brandId: editing.brandId ?? null,
        supplierId: editing.supplierId ?? null,
        purchasePriceCents: toCents(editing.purchaseStr || '0'),
        retailPriceCents: toCents(editing.retailStr || '0'),
        wholesalePriceCents: null,
        stockQty: Number(editing.stockQty || 0),
        minStockLevel: Number(editing.minStockLevel || 5),
        unitOfMeasure: editing.unitOfMeasure || 'pcs',
        size: editing.size || '',
        colour: editing.colour || '',
        variantGroup: editing.variantGroup || '',
        imageDataUrl: editing.imageDataUrl ?? null,
        thumbnailDataUrl: editing.thumbnailDataUrl ?? null,
        thumbnailHash: editing.thumbnailHash ?? null,
        thumbnailUrl: editing.thumbnailUrl ?? null,
        isFrequentlySold: Boolean(editing.isFrequentlySold),
        isActive: editing.isActive !== false,
      });
      setProductModalOpen(false);
      await loadData();
      notify('success', 'Product saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save product');
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    try {
      await window.frencyApi.inventory.adjustStock(token, {
        productId: adjustTarget.id,
        movementType: adjustForm.movementType,
        qty: Number(adjustForm.qty || 0),
        reason: adjustForm.reason || adjustForm.movementType,
      });
      setAdjustModalOpen(false);
      await loadData();
      notify('success', 'Stock updated and recorded in audit trail.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Stock adjustment failed');
    }
  };

  const handlePrintLabels = async () => {
    const items = Object.entries(labelSelection)
      .filter(([, copies]) => copies > 0)
      .map(([id, copies]) => {
        const p = products.find((x) => x.id === id)!;
        return { name: p.name, sku: p.sku, barcode: p.barcode || p.sku, retailPriceCents: p.retailPriceCents, copies };
      })
      .filter((x) => x.name);
    if (items.length === 0) {
      notify('warning', 'Select at least one product label count.');
      return;
    }
    const res = await window.frencyApi.hardware.generateLabelsPdf(token, items, false);
    if (res) {
      await window.frencyApi.hardware.openFile(token, res.pdfPath);
      notify('success', `Barcode labels PDF created: ${res.pdfPath}`);
      setLabelModalOpen(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Inventory &amp; Barcode Labels</h1>
          <p className="text-xs text-slate-500">Products, stock movements, CSV/Excel import, and offline barcode labels</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('inventory.manage') && (
            <>
              <button
                type="button"
                onClick={() => setCatModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-[#172554]"
              >
                <FolderTree className="h-3.5 w-3.5 text-[#DB2777]" /> Categories ({categories.filter((c) => !c.isArchived).length})
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await window.frencyApi.inventory.importProductsFile(token);
                  if (res.imported > 0) {
                    await loadData();
                    notify('success', `Imported ${res.imported} products.`);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"
              >
                <Upload className="h-3.5 w-3.5" /> Import CSV/Excel
              </button>
            </>
          )}
          <button
            type="button"
            onClick={async () => {
              const p = await window.frencyApi.inventory.exportProductsFile(token, 'xlsx');
              if (p) notify('success', `Exported to ${p}`);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"
          >
            <Download className="h-3.5 w-3.5" /> Export Excel
          </button>
          {can('inventory.labels') && (
            <button
              type="button"
              onClick={() => setLabelModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-2 text-xs font-bold text-white"
            >
              <Barcode className="h-3.5 w-3.5" /> Print Barcode Labels
            </button>
          )}
          {can('inventory.manage') && (
            <button
              type="button"
              onClick={() => void openNewProduct()}
              className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-bold text-white"
            >
              <Plus className="h-4 w-4" /> Add Product
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 bg-white p-3 rounded-xl border border-slate-200">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, Sinhala name, SKU, or scan barcode..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
          Low / Out-of-Stock Only
        </label>
      </div>

      {/* Products Table */}
      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
            <tr>
              <th className="p-3">Product</th>
              <th className="p-3">SKU / Barcode</th>
              <th className="p-3">Category</th>
              {canSeeCost && <th className="p-3 text-right">Purchase</th>}
              <th className="p-3 text-right">Retail</th>
              <th className="p-3 text-right">Stock</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {products.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className="p-3">
                  <div className="font-bold text-slate-900">{p.name}</div>
                  {p.nameSi && <div className="text-[11px] text-slate-500">{p.nameSi}</div>}
                </td>
                <td className="p-3">
                  <div className="font-semibold text-[#172554]">{p.sku}</div>
                  <div className="text-[11px] text-slate-500 font-mono">{p.barcode}</div>
                </td>
                <td className="p-3">{p.categoryName || '-'}</td>
                {canSeeCost && <td className="p-3 text-right tabular-nums">{formatLkr(p.purchasePriceCents)}</td>}
                <td className="p-3 text-right font-bold tabular-nums">{formatLkr(p.retailPriceCents)}</td>
                <td className="p-3 text-right">
                  <span
                    className={`rounded-full px-2 py-0.5 font-bold ${
                      p.stockQty <= 0
                        ? 'bg-red-100 text-[#DC2626]'
                        : p.stockQty <= p.minStockLevel
                        ? 'bg-amber-100 text-[#D97706]'
                        : 'bg-emerald-100 text-[#16A34A]'
                    }`}
                  >
                    {p.stockQty} {p.unitOfMeasure}
                  </span>
                </td>
                <td className="p-3 text-right space-x-2">
                  {can('inventory.adjust') && (
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustTarget(p);
                        setAdjustForm({ movementType: 'PURCHASE', qty: '1', reason: '' });
                        setAdjustModalOpen(true);
                      }}
                      className="rounded border border-slate-300 px-2 py-1 font-semibold text-[#172554] hover:bg-slate-100"
                    >
                      <PackagePlus className="h-3 w-3 inline mr-1" />
                      Stock
                    </button>
                  )}
                  {can('inventory.manage') && (
                    <button
                      type="button"
                      onClick={() => openEditProduct(p)}
                      className="rounded border border-slate-300 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add/Edit Product Modal */}
      <Modal open={productModalOpen} title={editing.id ? 'Edit Product' : 'Add Product'} onClose={() => setProductModalOpen(false)} maxWidthClass="max-w-2xl">
        <form onSubmit={(e) => void handleSaveProduct(e)} className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="font-semibold text-slate-600">Product Name (English)*</label>
            <input required value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Sinhala Name (සිංහල නම)</label>
            <input value={editing.nameSi || ''} onChange={(e) => setEditing({ ...editing, nameSi: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">SKU*</label>
            <input required value={editing.sku || ''} onChange={(e) => setEditing({ ...editing, sku: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Barcode</label>
            <div className="flex gap-1 mt-1">
              <input value={editing.barcode || ''} onChange={(e) => setEditing({ ...editing, barcode: e.target.value })} className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              <button
                type="button"
                onClick={async () => {
                  const code = await window.frencyApi.inventory.generateBarcode(token);
                  setEditing({ ...editing, barcode: code });
                }}
                className="rounded-lg bg-slate-100 px-2.5 font-bold text-[#172554]"
              >
                Auto
              </button>
            </div>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Category</label>
            <select value={editing.categoryId || ''} onChange={(e) => setEditing({ ...editing, categoryId: e.target.value || null })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Unit</label>
            <input value={editing.unitOfMeasure || 'pcs'} onChange={(e) => setEditing({ ...editing, unitOfMeasure: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Purchase Cost (LKR)</label>
            <input type="number" step="0.01" value={editing.purchaseStr || '0'} onChange={(e) => setEditing({ ...editing, purchaseStr: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Retail Price (LKR)*</label>
            <input required type="number" step="0.01" value={editing.retailStr || '0'} onChange={(e) => setEditing({ ...editing, retailStr: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Current Stock</label>
            <input type="number" step="any" value={editing.stockQty ?? 0} onChange={(e) => setEditing({ ...editing, stockQty: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Minimum Stock Alert Level</label>
            <input type="number" step="any" value={editing.minStockLevel ?? 5} onChange={(e) => setEditing({ ...editing, minStockLevel: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Size / Colour</label>
            <div className="flex gap-2 mt-1">
              <input placeholder="Size" value={editing.size || ''} onChange={(e) => setEditing({ ...editing, size: e.target.value })} className="w-1/2 rounded-lg border border-slate-300 px-2 py-2" />
              <input placeholder="Colour" value={editing.colour || ''} onChange={(e) => setEditing({ ...editing, colour: e.target.value })} className="w-1/2 rounded-lg border border-slate-300 px-2 py-2" />
            </div>
          </div>
          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" checked={Boolean(editing.isFrequentlySold)} onChange={(e) => setEditing({ ...editing, isFrequentlySold: e.target.checked })} />
              Pin to Frequently Sold POS Tab
            </label>
          </div>
          <div className="md:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-700">Product Image (Hi-Res Local + Compressed WebP Cloud Thumbnail)</div>
              <div className="text-[11px] text-slate-500">
                Original stored locally; ~30-95 KB deduplicated WebP synced only if needed for Web Admin.
              </div>
            </div>
            <label className="cursor-pointer rounded-lg bg-[#172554] px-3 py-1.5 font-bold text-white">
              {editing.thumbnailDataUrl || editing.imageDataUrl ? 'Replace Image' : 'Upload Product Photo'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const origUrl = await new Promise<string>((res) => {
                    const r = new FileReader();
                    r.onload = () => res(String(r.result || ''));
                    r.readAsDataURL(file);
                  });
                  const img = await new Promise<HTMLImageElement>((res, rej) => {
                    const i = new Image();
                    i.onload = () => res(i);
                    i.onerror = rej;
                    i.src = origUrl;
                  });
                  const scale = Math.min(1, 480 / Math.max(img.width, img.height));
                  const canvas = document.createElement('canvas');
                  canvas.width = Math.max(1, Math.round(img.width * scale));
                  canvas.height = Math.max(1, Math.round(img.height * scale));
                  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
                  let thumbUrl = canvas.toDataURL('image/webp', 0.78);
                  if (thumbUrl.length > 130_000) thumbUrl = canvas.toDataURL('image/webp', 0.55);
                  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(thumbUrl));
                  const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
                  setEditing((prev) => ({ ...prev, imageDataUrl: origUrl, thumbnailDataUrl: thumbUrl, thumbnailHash: hash }));
                }}
              />
            </label>
          </div>
          {editing.barcode && (
            <div className="md:col-span-2 bg-slate-50 p-3 rounded-lg flex items-center justify-between border border-slate-200">
              <span className="font-semibold text-slate-600">Offline Barcode Preview:</span>
              <div dangerouslySetInnerHTML={{ __html: generateOfflineBarcodeSvg(editing.barcode, 180, 32) }} />
            </div>
          )}
          <div className="md:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setProductModalOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#DB2777] px-5 py-2 font-bold text-white">Save Product</button>
          </div>
        </form>
      </Modal>

      {/* Stock Adjustment Modal */}
      <Modal open={adjustModalOpen} title={`Stock Adjustment — ${adjustTarget?.name || ''}`} onClose={() => setAdjustModalOpen(false)}>
        <form onSubmit={(e) => void handleSaveAdjustment(e)} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold text-slate-600">Movement Type</label>
            <select
              value={adjustForm.movementType}
              onChange={(e) => setAdjustForm({ ...adjustForm, movementType: e.target.value as typeof adjustForm.movementType })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1"
            >
              <option value="PURCHASE">Stock Receiving (+)</option>
              <option value="ADJUSTMENT_ADD">Manual Addition (+)</option>
              <option value="ADJUSTMENT_SUB">Manual Deduction (-)</option>
              <option value="DAMAGED">Damaged Stock (-)</option>
              <option value="MISSING">Missing Stock (-)</option>
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Quantity</label>
            <input required type="number" min="0.01" step="any" value={adjustForm.qty} onChange={(e) => setAdjustForm({ ...adjustForm, qty: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Reason / Note</label>
            <input required value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} placeholder="Invoice ref or damage note" className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <button type="submit" className="w-full rounded-lg bg-[#172554] py-2.5 font-bold text-white">Apply Stock Movement</button>
        </form>
      </Modal>

      {/* Barcode Label Generator Modal */}
      <Modal open={labelModalOpen} title={`Batch Barcode Label Printing (${settings?.labelWidthMm}x${settings?.labelHeightMm}mm)`} onClose={() => setLabelModalOpen(false)} maxWidthClass="max-w-2xl">
        <div className="space-y-3 text-xs">
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {products.map((p) => (
              <div key={p.id} className="p-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-800">{p.name}</div>
                  <div className="text-[11px] text-slate-500">{p.barcode || p.sku} · {formatLkr(p.retailPriceCents)}</div>
                </div>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={labelSelection[p.id] || ''}
                  onChange={(e) => setLabelSelection({ ...labelSelection, [p.id]: Number(e.target.value) })}
                  className="w-20 rounded border border-slate-300 px-2 py-1 text-center font-bold"
                />
              </div>
            ))}
          </div>
          <button type="button" onClick={() => void handlePrintLabels()} className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#DB2777] py-2.5 font-bold text-white">
            <Printer className="h-4 w-4" /> Generate &amp; Open Barcode Labels PDF
          </button>
        </div>
      </Modal>

      {/* Dynamic Category Management Modal */}
      <Modal open={catModalOpen} title="Dynamic Category Management" onClose={() => setCatModalOpen(false)} maxWidthClass="max-w-4xl">
        <div className="space-y-4 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await window.frencyApi.inventory.upsertCategory(token, {
                  id: catForm.id,
                  name: catForm.name,
                  nameSi: catForm.nameSi,
                  parentId: catForm.parentId || null,
                  color: catForm.color,
                  icon: catForm.icon,
                  displayOrder: catForm.displayOrder,
                  isActive: catForm.isActive,
                });
                setCatForm({ name: '', nameSi: '', parentId: '', color: '#172554', icon: 'Tag', displayOrder: 0, isActive: true });
                await loadData();
                notify('success', 'Category saved & queued for cloud sync.');
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'Category error');
              }
            }}
            className="grid grid-cols-1 md:grid-cols-6 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200 items-end"
          >
            <div className="md:col-span-2">
              <label className="font-semibold text-slate-600">Name (EN)*</label>
              <input required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 mt-1" />
            </div>
            <div>
              <label className="font-semibold text-slate-600">Name (සිංහල)</label>
              <input value={catForm.nameSi} onChange={(e) => setCatForm({ ...catForm, nameSi: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 mt-1" />
            </div>
            <div>
              <label className="font-semibold text-slate-600">Parent Category</label>
              <select value={catForm.parentId} onChange={(e) => setCatForm({ ...catForm, parentId: e.target.value })} className="w-full rounded border border-slate-300 px-2 py-1.5 mt-1">
                <option value="">Top-level</option>
                {categories.filter((c) => c.id !== catForm.id && !c.isArchived).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-600">Color &amp; Order</label>
              <div className="flex gap-1 mt-1">
                <input type="color" value={catForm.color} onChange={(e) => setCatForm({ ...catForm, color: e.target.value })} className="h-8 w-10 rounded border" />
                <input type="number" value={catForm.displayOrder} onChange={(e) => setCatForm({ ...catForm, displayOrder: Number(e.target.value) })} className="w-full rounded border border-slate-300 px-2 py-1.5" />
              </div>
            </div>
            <div className="flex gap-1">
              <button type="submit" className="flex-1 rounded-lg bg-[#DB2777] py-2 font-bold text-white">{catForm.id ? 'Update' : 'Add'}</button>
              {catForm.id && (
                <button type="button" onClick={() => setCatForm({ name: '', nameSi: '', parentId: '', color: '#172554', icon: 'Tag', displayOrder: 0, isActive: true })} className="rounded-lg border border-slate-300 px-2">Clear</button>
              )}
            </div>
          </form>

          {/* Move Products Safely */}
          <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-lg p-2.5">
            <span className="font-bold text-[#172554]">Move Products Between Categories:</span>
            <select value={reassignFromId} onChange={(e) => setReassignFromId(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
              <option value="">From category...</option>
              {categories.map((c) => (<option key={c.id} value={c.id}>{c.name} ({c.productCount})</option>))}
            </select>
            <span>→</span>
            <select value={reassignToId} onChange={(e) => setReassignToId(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
              <option value="">Target category...</option>
              {categories.filter((c) => !c.isArchived).map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
            <button
              type="button"
              onClick={async () => {
                if (!reassignFromId || !reassignToId || reassignFromId === reassignToId) return;
                const count = await window.frencyApi.inventory.reassignCategoryProducts(token, reassignFromId, reassignToId);
                await loadData();
                notify('success', `Moved ${count} product(s).`);
              }}
              className="rounded bg-[#172554] px-3 py-1 font-bold text-white"
            >
              Move Products
            </button>
          </div>

          {/* Categories Table */}
          <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-left text-slate-600">
                <tr>
                  <th className="p-2">Category</th>
                  <th className="p-2">Parent</th>
                  <th className="p-2 text-right">Products</th>
                  <th className="p-2 text-right">Stock Qty</th>
                  {canSeeCost && <th className="p-2 text-right">Stock Value</th>}
                  <th className="p-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {categories.map((c) => (
                  <tr key={c.id} className={c.isArchived ? 'opacity-50 bg-slate-50' : ''}>
                    <td className="p-2">
                      <span className="inline-block h-2.5 w-2.5 rounded-full mr-1.5" style={{ backgroundColor: c.color }} />
                      <strong>{c.name}</strong> {c.nameSi ? `(${c.nameSi})` : ''}
                    </td>
                    <td className="p-2">{c.parentName || '-'}</td>
                    <td className="p-2 text-right tabular-nums">{c.productCount ?? 0}</td>
                    <td className="p-2 text-right tabular-nums">{c.totalStockQty ?? 0}</td>
                    {canSeeCost && <td className="p-2 text-right tabular-nums">{formatLkr(c.stockValuationCents ?? 0)}</td>}
                    <td className="p-2 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCatForm({
                            id: c.id,
                            name: c.name,
                            nameSi: c.nameSi,
                            parentId: c.parentId || '',
                            color: c.color,
                            icon: c.icon,
                            displayOrder: c.displayOrder,
                            isActive: c.isActive,
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-0.5 font-semibold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!c.isArchived && (c.productCount ?? 0) > 0) {
                            notify('warning', 'Archive blocks deletion only—products stay safe. Move products first if desired.');
                          }
                          await window.frencyApi.inventory.archiveCategory(token, c.id, !c.isArchived);
                          await loadData();
                        }}
                        className="rounded border border-amber-300 px-2 py-0.5 font-semibold text-[#D97706]"
                      >
                        {c.isArchived ? 'Restore' : 'Archive'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </div>
  );
};
