'use client';

import React, { useMemo, useState } from 'react';
import { formatLkr, toCents } from '@frency/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowRightLeft, ClipboardCheck, Download, FileText, FolderTree, PackagePlus, Plus, Printer, RotateCcw, Search } from 'lucide-react';
import {
  exportRowsToFile,
  printBarcodeLabelsHtml,
  type WebCategoryRow,
  type WebProductRow,
  type WebReturnRow,
  type WebSaleRow,
  type WebStockCountRow,
  type WebStockMovementRow,
  type WebSupplierRow,
} from '@/lib/webTypes';

interface PartAProps {
  section: 'INVENTORY' | 'CATEGORIES' | 'STOCK_COUNTS' | 'SALES';
  supabase: SupabaseClient;
  products: WebProductRow[];
  categories: WebCategoryRow[];
  suppliers: WebSupplierRow[];
  sales: WebSaleRow[];
  movements: WebStockMovementRow[];
  stockCounts: WebStockCountRow[];
  returnsList: WebReturnRow[];
  shopOnline: boolean;
  businessName?: string;
  canManageProducts?: boolean;
  canAdjustStock?: boolean;
  canPrintLabels?: boolean;
  canProcessReturn?: boolean;
  onRefresh: () => Promise<void>;
  onOpenSaleDoc: (sale: WebSaleRow) => void;
  onStatus: (msg: string) => void;
}

export const ErpModulesPartA: React.FC<PartAProps> = ({
  section,
  supabase,
  products,
  categories,
  suppliers,
  sales,
  movements,
  stockCounts,
  returnsList,
  shopOnline,
  businessName = 'Frency World',
  canManageProducts = true,
  canAdjustStock = true,
  canPrintLabels = true,
  canProcessReturn = true,
  onRefresh,
  onOpenSaleDoc,
  onStatus,
}) => {
  // Inventory state
  const [prodQuery, setProdQuery] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [prodFormOpen, setProdFormOpen] = useState(false);
  const [prodForm, setProdForm] = useState({
    id: '',
    name: '',
    name_si: '',
    sku: '',
    barcode: '',
    category_id: '',
    supplier_id: '',
    purchaseStr: '0',
    retailStr: '0',
    wholesaleStr: '',
    stockQty: '0',
    minStock: '5',
    unit: 'pcs',
    thumbnail_hash: '' as string,
    thumbnail_url: '' as string,
    thumbnail_preview: '' as string,
    is_frequently_sold: false,
    is_active: true,
    version: 1,
  });
  const [thumbUploading, setThumbUploading] = useState(false);

  const handleWebThumbUpload = async (file: File | undefined) => {
    if (!file) return;
    setThumbUploading(true);
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 480;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported');
      ctx.drawImage(bitmap, 0, 0, w, h);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('WebP compression failed'))), 'image/webp', 0.78)
      );
      const buf = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
      const objectPath = `${hash}.webp`;
      const { error: upErr } = await supabase.storage.from('product-thumbs').upload(objectPath, blob, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: false,
      });
      if (upErr && !String(upErr.message || '').toLowerCase().includes('already exists')) {
        throw upErr;
      }
      const { data: pub } = supabase.storage.from('product-thumbs').getPublicUrl(objectPath);
      setProdForm((prev) => ({
        ...prev,
        thumbnail_hash: hash,
        thumbnail_url: pub.publicUrl,
        thumbnail_preview: pub.publicUrl,
      }));
      onStatus(`Compressed WebP thumbnail uploaded (${Math.round(blob.size / 1024)} KB, deduplicated hash ${hash.slice(0, 8)}).`);
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Thumbnail upload failed');
    } finally {
      setThumbUploading(false);
    }
  };

  // Stock Adjustment state
  const [adjTarget, setAdjTarget] = useState<WebProductRow | null>(null);
  const [adjType, setAdjType] = useState<'PURCHASE' | 'ADJUSTMENT_ADD' | 'ADJUSTMENT_SUB' | 'DAMAGED' | 'MISSING' | 'SUPPLIER_RETURN'>('PURCHASE');
  const [adjQty, setAdjQty] = useState('1');
  const [adjCostStr, setAdjCostStr] = useState('');
  const [adjSupplierId, setAdjSupplierId] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Category state
  const [catForm, setCatForm] = useState({
    id: '',
    name: '',
    name_si: '',
    parent_id: '',
    color: '#172554',
    icon: 'Tag',
    display_order: '0',
    is_active: true,
    version: 1,
  });
  const [reassignFrom, setReassignFrom] = useState('');
  const [reassignTo, setReassignTo] = useState('');

  // Stock Count state
  const [countScope, setCountScope] = useState<'ALL' | 'CATEGORY'>('ALL');
  const [countCatId, setCountCatId] = useState('');
  const [countNotes, setCountNotes] = useState('');
  const [activeCount, setActiveCount] = useState<WebStockCountRow | null>(null);

  // Sales History & Returns state
  const [salePreset, setSalePreset] = useState<'TODAY' | 'LAST_7' | 'LAST_30' | 'THIS_MONTH' | 'LAST_3_MONTHS' | 'ALL'>('LAST_3_MONTHS');
  const [saleSearch, setSaleSearch] = useState('');
  const [returnTarget, setReturnTarget] = useState<WebSaleRow | null>(null);
  const [returnMethod, setReturnMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT_ADJUSTMENT'>('CASH');
  const [returnReason, setReturnReason] = useState('');
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const visibleProducts = useMemo(
    () =>
      products.filter((p) => {
        if (onlyLowStock && Number(p.stock_qty) > Number(p.min_stock_level)) return false;
        if (!prodQuery.trim()) return true;
        return `${p.name} ${p.name_si} ${p.sku} ${p.barcode || ''} ${p.category_name || ''}`
          .toLowerCase()
          .includes(prodQuery.toLowerCase());
      }),
    [products, onlyLowStock, prodQuery]
  );

  const filteredSales = useMemo(() => {
    const now = new Date();
    let minIso = '';
    if (salePreset === 'TODAY') minIso = now.toISOString().slice(0, 10);
    else if (salePreset === 'LAST_7') minIso = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).toISOString();
    else if (salePreset === 'LAST_30') minIso = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).toISOString();
    else if (salePreset === 'THIS_MONTH') minIso = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    else if (salePreset === 'LAST_3_MONTHS') minIso = new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString();

    return sales.filter((s) => {
      if (minIso && s.created_at < minIso) return false;
      if (!saleSearch.trim()) return true;
      return `${s.bill_number} ${s.invoice_number || ''} ${s.customer_name || ''} ${s.cashier_name}`
        .toLowerCase()
        .includes(saleSearch.toLowerCase());
    });
  }, [sales, salePreset, saleSearch]);

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const cat = categories.find((c) => c.id === prodForm.category_id);
      const isNew = !prodForm.id;
      const id = prodForm.id || `prod-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const nextVer = isNew ? 1 : (prodForm.version || 1) + 1;

      const payload: Record<string, unknown> = {
        id,
        name: prodForm.name.trim(),
        name_si: prodForm.name_si.trim(),
        sku: prodForm.sku.trim(),
        barcode: prodForm.barcode.trim() || null,
        category_id: prodForm.category_id || null,
        category_name: cat?.name || null,
        supplier_id: prodForm.supplier_id || null,
        purchase_price_cents: toCents(prodForm.purchaseStr),
        retail_price_cents: toCents(prodForm.retailStr),
        wholesale_price_cents: prodForm.wholesaleStr.trim() ? toCents(prodForm.wholesaleStr) : null,
        min_stock_level: Number(prodForm.minStock || 5),
        unit_of_measure: prodForm.unit.trim() || 'pcs',
        thumbnail_hash: prodForm.thumbnail_hash || null,
        thumbnail_url: prodForm.thumbnail_url || null,
        is_frequently_sold: prodForm.is_frequently_sold,
        is_active: prodForm.is_active,
        version: nextVer,
        updated_at: now,
        last_modified_by: 'web-admin',
      };
      if (isNew) {
        payload.stock_qty = Number(prodForm.stockQty || 0);
      }

      const { error } = isNew
        ? await supabase.from('products_sync').insert(payload)
        : await supabase.from('products_sync').update(payload).eq('id', id);

      if (error) throw error;
      setProdFormOpen(false);
      onStatus(shopOnline ? `Product "${prodForm.name}" saved & pushing to Shop PC.` : `Product "${prodForm.name}" saved in cloud (Shop PC will sync on reconnect).`);
      await onRefresh();
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Failed to save product');
    } finally {
      setBusy(false);
    }
  };

  const submitStockAdj = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjTarget) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('adjust_web_stock_v9', {
        p_product_id: adjTarget.id,
        p_movement_type: adjType,
        p_qty: Number(adjQty),
        p_unit_cost_cents: adjCostStr.trim() ? toCents(adjCostStr) : adjTarget.purchase_price_cents,
        p_supplier_id: adjSupplierId || null,
        p_reason: adjReason.trim() || adjType,
        p_idempotency_key: `adj-${adjTarget.id}-${Date.now()}`,
      });
      if (error) throw error;
      setAdjTarget(null);
      onStatus(`Stock movement (${adjType} ${adjQty}) applied cleanly & syncing.`);
      await onRefresh();
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Stock adjustment failed');
    } finally {
      setBusy(false);
    }
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = catForm.name.trim();
    if (!clean) return;
    const isNew = !catForm.id;
    const id = catForm.id || `cat-${crypto.randomUUID()}`;
    const dup = categories.find((c) => c.name.toLowerCase() === clean.toLowerCase() && c.id !== id);
    if (dup) {
      onStatus(`Category "${clean}" already exists.`);
      return;
    }
    let cur = catForm.parent_id || null;
    while (cur) {
      if (cur === id) {
        onStatus('Circular parent category relationship is not allowed.');
        return;
      }
      cur = categories.find((c) => c.id === cur)?.parent_id || null;
    }

    const now = new Date().toISOString();
    const { error } = await supabase.from('categories_sync').upsert({
      id,
      name: clean,
      name_si: catForm.name_si.trim(),
      parent_id: catForm.parent_id || null,
      color: catForm.color || '#172554',
      icon: catForm.icon || 'Tag',
      display_order: Number(catForm.display_order || 0),
      is_active: catForm.is_active,
      is_archived: false,
      version: isNew ? 1 : (catForm.version || 1) + 1,
      updated_at: now,
    });
    if (error) {
      onStatus(error.message);
      return;
    }
    setCatForm({ id: '', name: '', name_si: '', parent_id: '', color: '#172554', icon: 'Tag', display_order: '0', is_active: true, version: 1 });
    onStatus(`Category "${clean}" saved & synced.`);
    await onRefresh();
  };

  const createRemoteStockCount = async () => {
    const scopeProds = products.filter((p) => p.is_active && (countScope === 'ALL' || p.category_id === countCatId));
    const now = new Date().toISOString();
    const row: WebStockCountRow = {
      id: `cnt-${crypto.randomUUID()}`,
      session_number: `WCNT-${Date.now().toString().slice(-6)}`,
      scope: countScope,
      category_id: countScope === 'CATEGORY' ? countCatId || null : null,
      status: 'DRAFT',
      notes: countNotes,
      items_json: scopeProds.map((p) => ({
        product_id: p.id,
        product_name: p.name,
        sku: p.sku,
        system_qty: Number(p.stock_qty),
        counted_qty: Number(p.stock_qty),
        reason: '',
      })),
      created_by: 'Web Admin',
      approved_by: null,
      created_at: now,
      approved_at: null,
    };
    const { error } = await supabase.from('stock_counts_sync').insert({ ...row, updated_at: now });
    if (error) onStatus(error.message);
    else {
      setActiveCount(row);
      setCountNotes('');
      onStatus(`Stock count ${row.session_number} started with ${row.items_json.length} products.`);
      await onRefresh();
    }
  };

  const approveRemoteStockCount = async (session: WebStockCountRow) => {
    setBusy(true);
    try {
      for (const it of session.items_json) {
        const diff = Number(it.counted_qty) - Number(it.system_qty);
        if (diff === 0) continue;
        await supabase.rpc('adjust_web_stock_v9', {
          p_product_id: String(it.product_id),
          p_movement_type: diff > 0 ? 'ADJUSTMENT_ADD' : 'ADJUSTMENT_SUB',
          p_qty: Math.abs(diff),
          p_unit_cost_cents: 0,
          p_supplier_id: null,
          p_reason: String(it.reason || `Web Count ${session.session_number}`),
          p_idempotency_key: `sc-${session.id}-${it.product_id}`,
        });
      }
      const now = new Date().toISOString();
      await supabase
        .from('stock_counts_sync')
        .update({ status: 'APPROVED', approved_by: 'Web Admin', approved_at: now, items_json: session.items_json, updated_at: now })
        .eq('id', session.id);
      setActiveCount(null);
      onStatus(`Stock count ${session.session_number} approved & inventory deltas synchronized.`);
      await onRefresh();
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Stock count approval failed');
    } finally {
      setBusy(false);
    }
  };

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    setBusy(true);
    try {
      const items = (returnTarget.items_json || [])
        .map((it, idx) => {
          const itemId = String(it.id || idx);
          const qty = returnQtys[itemId] || 0;
          const origQty = Number(it.qty ?? it.quantity ?? 1);
          const origFinal = Number(it.finalAmountCents ?? it.line_total_cents ?? 0);
          const refund = origQty > 0 ? Math.round((origFinal / origQty) * qty) : 0;
          return {
            sale_item_id: itemId,
            product_id: it.productId || it.product_id || null,
            name: String(it.name || 'Item'),
            qty,
            refund_cents: refund,
            restore_stock: true,
          };
        })
        .filter((x) => x.qty > 0);

      if (!items.length) throw new Error('Select at least one item quantity to return.');
      const { error } = await supabase.rpc('process_web_return_v9', {
        p_sale_id: returnTarget.id,
        p_items: items,
        p_refund_method: returnMethod,
        p_reason: returnReason.trim() || 'Remote Web Return',
        p_idempotency_key: `ret-${returnTarget.id}-${Date.now()}`,
      });
      if (error) throw error;
      setReturnTarget(null);
      setReturnReason('');
      setReturnQtys({});
      onStatus('Return/Refund processed & stock restored cleanly.');
      await onRefresh();
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Return failed');
    } finally {
      setBusy(false);
    }
  };

  if (section === 'INVENTORY') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-slate-200 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 bg-slate-50">
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <input value={prodQuery} onChange={(e) => setProdQuery(e.target.value)} placeholder="Search product, SKU, barcode..." className="bg-transparent outline-none w-52" />
            </label>
            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input type="checkbox" checked={onlyLowStock} onChange={(e) => setOnlyLowStock(e.target.checked)} />
              Low Stock Only
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            {canPrintLabels && (
              <button
                type="button"
                onClick={() => printBarcodeLabelsHtml(visibleProducts.filter((p) => p.is_active), businessName)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-2 font-bold text-white"
              >
                <Printer className="h-3.5 w-3.5" /> Print Labels ({Math.min(60, visibleProducts.filter((p) => p.is_active).length)})
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportRowsToFile(
                  'Frency-Inventory',
                  visibleProducts.map((p) => ({
                    name: p.name,
                    sku: p.sku,
                    barcode: p.barcode || '',
                    category: p.category_name || '-',
                    retail_price_cents: p.retail_price_cents,
                    stock_qty: p.stock_qty,
                  })),
                  'csv'
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-bold text-slate-700"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            {canManageProducts && (
              <button
                type="button"
                onClick={() => {
                  setProdForm({
                    id: '', name: '', name_si: '', sku: `FW-${Date.now().toString().slice(-6)}`,
                    barcode: `200${Math.floor(100000000 + Math.random() * 899999999)}`,
                    category_id: categories[0]?.id || '', supplier_id: '', purchaseStr: '0', retailStr: '0',
                    wholesaleStr: '', stockQty: '0', minStock: '5', unit: 'pcs',
                    thumbnail_hash: '', thumbnail_url: '', thumbnail_preview: '',
                    is_frequently_sold: false, is_active: true, version: 1,
                  });
                  setProdFormOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3 py-2 font-bold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Add Product Online
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto text-xs">
          <table className="w-full">
            <thead className="bg-slate-50 border-b text-left text-slate-600">
              <tr>
                <th className="p-2.5">Product</th>
                <th className="p-2.5">SKU / Barcode</th>
                <th className="p-2.5">Category</th>
                <th className="p-2.5 text-right">Purchase</th>
                <th className="p-2.5 text-right">Retail / Wholesale</th>
                <th className="p-2.5 text-right">Stock</th>
                <th className="p-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {visibleProducts.map((p) => (
                <tr key={p.id} className={!p.is_active ? 'opacity-50' : ''}>
                  <td className="p-2.5">
                    <div className="font-bold text-[#172554]">{p.name}</div>
                    {p.name_si && <div className="text-[11px] text-slate-500">{p.name_si}</div>}
                  </td>
                  <td className="p-2.5 font-mono text-[11px]">{p.sku}<br />{p.barcode || '-'}</td>
                  <td className="p-2.5">{p.category_name || '-'}</td>
                  <td className="p-2.5 text-right">{formatLkr(p.purchase_price_cents)}</td>
                  <td className="p-2.5 text-right font-bold">
                    {formatLkr(p.retail_price_cents)}
                    {p.wholesale_price_cents ? <div className="text-[10px] text-slate-500">WS: {formatLkr(p.wholesale_price_cents)}</div> : null}
                  </td>
                  <td className={`p-2.5 text-right font-extrabold ${p.stock_qty <= p.min_stock_level ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                    {p.stock_qty} {p.unit_of_measure || 'pcs'}
                  </td>
                  <td className="p-2.5 text-right space-x-1.5 whitespace-nowrap">
                    {canManageProducts && (
                      <button
                        type="button"
                        onClick={() => {
                          setProdForm({
                            id: p.id, name: p.name, name_si: p.name_si || '', sku: p.sku, barcode: p.barcode || '',
                            category_id: p.category_id || categories.find((c) => c.name === p.category_name)?.id || '',
                            supplier_id: p.supplier_id || '', purchaseStr: (p.purchase_price_cents / 100).toFixed(2),
                            retailStr: (p.retail_price_cents / 100).toFixed(2),
                            wholesaleStr: p.wholesale_price_cents ? (p.wholesale_price_cents / 100).toFixed(2) : '',
                            stockQty: String(p.stock_qty), minStock: String(p.min_stock_level),
                            unit: p.unit_of_measure || 'pcs',
                            thumbnail_hash: p.thumbnail_hash || '',
                            thumbnail_url: p.thumbnail_url || '',
                            thumbnail_preview: p.thumbnail_url || '',
                            is_frequently_sold: Boolean(p.is_frequently_sold),
                            is_active: p.is_active, version: p.version || 1,
                          });
                          setProdFormOpen(true);
                        }}
                        className="rounded border px-2 py-1 font-semibold hover:bg-slate-50"
                      >
                        Edit
                      </button>
                    )}
                    {canAdjustStock && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdjTarget(p);
                          setAdjType('PURCHASE');
                          setAdjQty('1');
                          setAdjCostStr((p.purchase_price_cents / 100).toFixed(2));
                          setAdjReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded bg-[#172554] px-2 py-1 font-bold text-white"
                      >
                        <PackagePlus className="h-3 w-3" /> Adjust/Receive
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 text-xs overflow-x-auto">
          <h3 className="font-bold text-[#172554] mb-2">Recent Inventory Ledger Movements</h3>
          <table className="w-full">
            <thead className="bg-slate-50 border-b text-left">
              <tr><th className="p-2">Type</th><th className="p-2">Qty Delta</th><th className="p-2">Prev -&gt; New</th><th className="p-2">Reason</th><th className="p-2">Origin / By</th><th className="p-2">Date</th></tr>
            </thead>
            <tbody className="divide-y">
              {movements.slice(0, 20).map((m) => (
                <tr key={m.id}>
                  <td className="p-2 font-bold">{m.movement_type}</td>
                  <td className={`p-2 font-bold ${m.qty_change >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>{m.qty_change >= 0 ? `+${m.qty_change}` : m.qty_change}</td>
                  <td className="p-2">{m.previous_qty} -&gt; {m.new_qty}</td>
                  <td className="p-2">{m.reason}</td>
                  <td className="p-2">{m.source_origin} · {m.performed_by}</td>
                  <td className="p-2">{new Date(m.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {prodFormOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
            <form onSubmit={(e) => void saveProduct(e)} className="w-full max-w-2xl rounded-2xl bg-white p-5 space-y-3 text-xs shadow-2xl max-h-[90vh] overflow-y-auto">
              <h3 className="text-sm font-extrabold text-[#172554]">{prodForm.id ? 'Edit Product (Syncs to POS)' : 'Create Product Online'}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="font-semibold">Product Name (EN)</label><input required value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">Sinhala Name (සිංහල)</label><input value={prodForm.name_si} onChange={(e) => setProdForm({ ...prodForm, name_si: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">SKU</label><input required value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">Barcode</label><input value={prodForm.barcode} onChange={(e) => setProdForm({ ...prodForm, barcode: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div>
                  <label className="font-semibold">Category</label>
                  <select value={prodForm.category_id} onChange={(e) => setProdForm({ ...prodForm, category_id: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1">
                    <option value="">-- Uncategorized --</option>
                    {categories.filter((c) => !c.is_archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-semibold">Supplier</label>
                  <select value={prodForm.supplier_id} onChange={(e) => setProdForm({ ...prodForm, supplier_id: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1">
                    <option value="">-- None --</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div><label className="font-semibold">Purchase Price (LKR)</label><input type="number" step="0.01" value={prodForm.purchaseStr} onChange={(e) => setProdForm({ ...prodForm, purchaseStr: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">Retail Price (LKR)</label><input required type="number" step="0.01" value={prodForm.retailStr} onChange={(e) => setProdForm({ ...prodForm, retailStr: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">Wholesale Price (LKR)</label><input type="number" step="0.01" value={prodForm.wholesaleStr} onChange={(e) => setProdForm({ ...prodForm, wholesaleStr: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">Min Stock Alert Level</label><input type="number" value={prodForm.minStock} onChange={(e) => setProdForm({ ...prodForm, minStock: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                {!prodForm.id && <div><label className="font-semibold">Opening Stock Qty</label><input type="number" value={prodForm.stockQty} onChange={(e) => setProdForm({ ...prodForm, stockQty: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>}
                <div><label className="font-semibold">Unit</label><input value={prodForm.unit} onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div className="sm:col-span-2 rounded-lg border border-dashed border-slate-300 p-2.5 bg-slate-50 flex flex-wrap items-center gap-3">
                  {prodForm.thumbnail_preview && (
                    <img src={prodForm.thumbnail_preview} alt="Thumbnail preview" className="h-12 w-12 rounded-lg object-cover border" />
                  )}
                  <div className="flex-1 min-w-[200px]">
                    <label className="font-semibold block text-[#172554]">Compressed WebP Thumbnail (30–95 KB · Storage Deduplicated)</label>
                    <input type="file" accept="image/*" disabled={thumbUploading} onChange={(e) => void handleWebThumbUpload(e.target.files?.[0])} className="mt-1 block text-[11px]" />
                    <p className="text-[10px] text-slate-500 mt-0.5">Uploads only compressed WebP to <code>product-thumbs</code> bucket (high-res stays local on Shop PC).</p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={prodForm.is_frequently_sold} onChange={(e) => setProdForm({ ...prodForm, is_frequently_sold: e.target.checked })} /> Quick POS Favorite</label>
                <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={prodForm.is_active} onChange={(e) => setProdForm({ ...prodForm, is_active: e.target.checked })} /> Active (uncheck to Archive)</label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setProdFormOpen(false)} className="rounded-lg border px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={busy} className="rounded-lg bg-[#DB2777] px-4 py-2 font-bold text-white">{busy ? 'Saving...' : 'Save Product'}</button>
              </div>
            </form>
          </div>
        )}

        {adjTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
            <form onSubmit={(e) => void submitStockAdj(e)} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3 text-xs shadow-2xl">
              <h3 className="text-sm font-extrabold text-[#172554]">Authorized Stock Movement — {adjTarget.name}</h3>
              <p className="text-slate-500">Current Stock: <strong>{adjTarget.stock_qty}</strong>. Uses ledger delta reconciliation.</p>
              <div>
                <label className="font-semibold">Movement Type</label>
                <select value={adjType} onChange={(e) => setAdjType(e.target.value as typeof adjType)} className="w-full rounded-lg border px-2.5 py-2 mt-1">
                  <option value="PURCHASE">Stock Receiving (Purchase +)</option>
                  <option value="ADJUSTMENT_ADD">Stock Increase (+)</option>
                  <option value="ADJUSTMENT_SUB">Stock Reduction (-)</option>
                  <option value="DAMAGED">Damaged (-)</option>
                  <option value="MISSING">Missing (-)</option>
                  <option value="SUPPLIER_RETURN">Supplier Return (-)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-semibold">Quantity</label><input required type="number" step="0.01" min="0.01" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">Unit Cost (LKR)</label><input type="number" step="0.01" value={adjCostStr} onChange={(e) => setAdjCostStr(e.target.value)} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              </div>
              {adjType === 'PURCHASE' && (
                <div>
                  <label className="font-semibold">Supplier</label>
                  <select value={adjSupplierId} onChange={(e) => setAdjSupplierId(e.target.value)} className="w-full rounded-lg border px-2.5 py-2 mt-1">
                    <option value="">-- Optional Supplier --</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              )}
              <div><label className="font-semibold">Reason / Reference</label><input required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="e.g. Supplier Invoice #204 / Shelf count" className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdjTarget(null)} className="rounded-lg border px-4 py-2 font-semibold">Cancel</button>
                <button type="submit" disabled={busy} className="rounded-lg bg-[#16A34A] px-4 py-2 font-bold text-white">Apply Ledger Movement</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  if (section === 'CATEGORIES') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <form onSubmit={(e) => void saveCategory(e)} className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 h-fit">
          <h3 className="text-sm font-extrabold text-[#172554] flex items-center gap-2"><FolderTree className="h-4 w-4 text-[#DB2777]" /> {catForm.id ? 'Edit Category' : 'Add Category / Subcategory'}</h3>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Name (EN)</label><input required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
            <div><label className="font-semibold">Sinhala (සිංහල)</label><input value={catForm.name_si} onChange={(e) => setCatForm({ ...catForm, name_si: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
            <div>
              <label className="font-semibold">Parent Category</label>
              <select value={catForm.parent_id} onChange={(e) => setCatForm({ ...catForm, parent_id: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1">
                <option value="">-- Top Level --</option>
                {categories.filter((c) => c.id !== catForm.id && !c.is_archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div><label className="font-semibold">Colour &amp; Order</label><div className="flex gap-2 mt-1"><input type="color" value={catForm.color} onChange={(e) => setCatForm({ ...catForm, color: e.target.value })} className="h-9 w-12 rounded border" /><input type="number" value={catForm.display_order} onChange={(e) => setCatForm({ ...catForm, display_order: e.target.value })} className="flex-1 rounded-lg border px-2.5 py-2" /></div></div>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="rounded-lg bg-[#DB2777] px-4 py-2 font-bold text-white">Save Category</button>
            {catForm.id && <button type="button" onClick={() => setCatForm({ id: '', name: '', name_si: '', parent_id: '', color: '#172554', icon: 'Tag', display_order: '0', is_active: true, version: 1 })} className="rounded-lg border px-3 py-2">New</button>}
          </div>

          <div className="border-t pt-3 space-y-2">
            <div className="font-bold text-[#172554] flex items-center gap-1"><ArrowRightLeft className="h-3.5 w-3.5" /> Reassign Category Products</div>
            <div className="grid grid-cols-2 gap-2">
              <select value={reassignFrom} onChange={(e) => setReassignFrom(e.target.value)} className="rounded-lg border px-2 py-1.5">
                <option value="">From Category...</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select value={reassignTo} onChange={(e) => setReassignTo(e.target.value)} className="rounded-lg border px-2 py-1.5">
                <option value="">To Category (Uncategorized)</option>
                {categories.filter((c) => c.id !== reassignFrom && !c.is_archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!reassignFrom) return;
                const targetCat = categories.find((c) => c.id === reassignTo);
                await supabase.from('products_sync').update({
                  category_id: reassignTo || null,
                  category_name: targetCat?.name || null,
                  updated_at: new Date().toISOString(),
                  last_modified_by: 'web-admin',
                }).eq('category_id', reassignFrom);
                onStatus('Products reassigned & syncing.');
                await onRefresh();
              }}
              className="rounded-lg bg-[#172554] px-3 py-1.5 font-bold text-white"
            >
              Move Products
            </button>
          </div>
        </form>

        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
          <h3 className="text-sm font-extrabold text-[#172554]">Categories Hierarchy ({categories.length})</h3>
          <div className="divide-y">
            {categories.map((c) => {
              const count = products.filter((p) => p.category_id === c.id || p.category_name === c.name).length;
              return (
                <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                    <div>
                      <div className="font-bold">{c.name} {c.is_archived && <span className="text-[#DC2626]">(Archived)</span>}</div>
                      <div className="text-[11px] text-slate-500">{c.name_si} · {count} products</div>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setCatForm({ id: c.id, name: c.name, name_si: c.name_si, parent_id: c.parent_id || '', color: c.color, icon: c.icon, display_order: String(c.display_order), is_active: c.is_active, version: c.version || 1 })} className="rounded border px-2 py-1 font-semibold">Edit</button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!c.is_archived && count > 0) {
                          onStatus(`Cannot archive "${c.name}" while ${count} products use it. Reassign first.`);
                          return;
                        }
                        await supabase.from('categories_sync').update({ is_archived: !c.is_archived, is_active: c.is_archived, version: (c.version || 1) + 1, updated_at: new Date().toISOString() }).eq('id', c.id);
                        await onRefresh();
                      }}
                      className="rounded border px-2 py-1 font-semibold text-[#D97706]"
                    >
                      {c.is_archived ? 'Restore' : 'Archive'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'STOCK_COUNTS') {
    return (
      <div className="space-y-4 text-xs">
        <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="font-semibold">Scope</label>
            <select value={countScope} onChange={(e) => setCountScope(e.target.value as 'ALL' | 'CATEGORY')} className="block rounded-lg border px-2.5 py-2 mt-1">
              <option value="ALL">All Active Products</option>
              <option value="CATEGORY">Specific Category</option>
            </select>
          </div>
          {countScope === 'CATEGORY' && (
            <div>
              <label className="font-semibold">Category</label>
              <select value={countCatId} onChange={(e) => setCountCatId(e.target.value)} className="block rounded-lg border px-2.5 py-2 mt-1">
                <option value="">Choose...</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}
          <div className="flex-1 min-w-44"><label className="font-semibold">Notes</label><input value={countNotes} onChange={(e) => setCountNotes(e.target.value)} placeholder="Monthly audit" className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <button type="button" onClick={() => void createRemoteStockCount()} className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-4 py-2 font-bold text-white"><ClipboardCheck className="h-4 w-4" /> Start Count</button>
        </div>

        {activeCount && (
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#172554]">Counting Session {activeCount.session_number}</h3>
              <button type="button" disabled={busy} onClick={() => void approveRemoteStockCount(activeCount)} className="rounded-lg bg-[#16A34A] px-4 py-2 font-bold text-white">Approve &amp; Reconcile Stock</button>
            </div>
            <div className="max-h-80 overflow-auto">
              <table className="w-full">
                <thead className="bg-slate-50 border-b text-left"><tr><th className="p-2">Product</th><th className="p-2 text-right">System</th><th className="p-2 text-right">Counted</th><th className="p-2 text-right">Variance</th></tr></thead>
                <tbody className="divide-y">
                  {activeCount.items_json.map((it, idx) => (
                    <tr key={String(it.product_id)}>
                      <td className="p-2 font-semibold">{String(it.product_name)} ({String(it.sku)})</td>
                      <td className="p-2 text-right">{Number(it.system_qty)}</td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          value={Number(it.counted_qty)}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setActiveCount((prev) => prev ? {
                              ...prev,
                              items_json: prev.items_json.map((x, i) => i === idx ? { ...x, counted_qty: val } : x),
                            } : null);
                          }}
                          className="w-20 rounded border px-2 py-1 text-right"
                        />
                      </td>
                      <td className={`p-2 text-right font-bold ${Number(it.counted_qty) - Number(it.system_qty) !== 0 ? 'text-[#DB2777]' : ''}`}>
                        {Number(it.counted_qty) - Number(it.system_qty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <h3 className="font-bold text-[#172554] mb-2">Stock Count Sessions ({stockCounts.length})</h3>
          <div className="divide-y">
            {stockCounts.map((sc) => (
              <div key={sc.id} className="py-2 flex items-center justify-between">
                <div><strong>{sc.session_number}</strong> · {sc.status} · {sc.items_json?.length || 0} items · {sc.notes}</div>
                {sc.status !== 'APPROVED' && (
                  <button type="button" onClick={() => setActiveCount(sc)} className="rounded bg-[#172554] px-3 py-1 font-bold text-white">Open Count</button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // SALES HISTORY & RETURNS
  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl bg-white border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['TODAY', 'LAST_7', 'LAST_30', 'THIS_MONTH', 'LAST_3_MONTHS', 'ALL'] as const).map((p) => (
            <button key={p} type="button" onClick={() => setSalePreset(p)} className={`rounded-lg px-2.5 py-1.5 font-bold ${salePreset === p ? 'bg-[#172554] text-white' : 'bg-slate-100 text-slate-700'}`}>{p.replace(/_/g, ' ')}</button>
          ))}
        </div>
        <input value={saleSearch} onChange={(e) => setSaleSearch(e.target.value)} placeholder="Search bill, invoice, customer..." className="rounded-lg border px-3 py-1.5 w-60" />
      </div>

      <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full">
          <thead className="bg-slate-50 border-b text-left text-slate-600">
            <tr>
              <th className="p-2.5">Bill / Invoice</th>
              <th className="p-2.5">Customer &amp; Cashier</th>
              <th className="p-2.5">Method / Status</th>
              <th className="p-2.5 text-right">Total / Discount</th>
              <th className="p-2.5 text-right">Paid / Due</th>
              <th className="p-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filteredSales.map((s) => (
              <tr key={s.id}>
                <td className="p-2.5">
                  <div className="font-bold text-[#172554]">{s.bill_number}</div>
                  <div className="text-[11px] text-slate-500">{s.invoice_number || '-'} · {new Date(s.created_at).toLocaleString()}</div>
                </td>
                <td className="p-2.5">{s.customer_name || 'Walk-in'}<div className="text-[11px] text-slate-500">{s.cashier_name} ({s.counter_number})</div></td>
                <td className="p-2.5">
                  <span className="font-bold">{s.payment_method}</span> · {s.payment_status}
                  {s.status !== 'COMPLETED' && <div className="text-[#DC2626] font-bold">{s.status}</div>}
                </td>
                <td className="p-2.5 text-right font-bold">{formatLkr(s.grand_total_cents)}<div className="text-[11px] text-[#DB2777]">Disc: {formatLkr(s.total_discount_cents)}</div></td>
                <td className="p-2.5 text-right">{formatLkr(s.paid_amount_cents)}{s.outstanding_cents > 0 && <div className="font-bold text-[#DC2626]">Due: {formatLkr(s.outstanding_cents)}</div>}</td>
                <td className="p-2.5 text-right space-x-1 whitespace-nowrap">
                  <button type="button" onClick={() => onOpenSaleDoc(s)} className="inline-flex items-center gap-1 rounded bg-[#172554] px-2.5 py-1 font-bold text-white"><FileText className="h-3 w-3" /> Invoice / Print</button>
                  {canProcessReturn && s.status !== 'RETURNED' && (
                    <button
                      type="button"
                      onClick={() => {
                        setReturnTarget(s);
                        setReturnQtys({});
                        setReturnMethod(s.outstanding_cents > 0 ? 'CREDIT_ADJUSTMENT' : 'CASH');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#DC2626] px-2 py-1 font-bold text-[#DC2626]"
                    >
                      <RotateCcw className="h-3 w-3" /> Return
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {returnsList.length > 0 && (
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <h3 className="font-bold text-[#172554] mb-2">Returns &amp; Refunds Ledger ({returnsList.length})</h3>
          <div className="divide-y">
            {returnsList.slice(0, 15).map((r) => (
              <div key={r.id} className="py-1.5 flex justify-between">
                <span><strong>{r.return_number}</strong> · {r.refund_method} · {r.reason}</span>
                <span className="font-bold text-[#DC2626]">{formatLkr(r.refund_amount_cents)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {returnTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
          <form onSubmit={(e) => void submitReturn(e)} className="w-full max-w-lg rounded-2xl bg-white p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-extrabold text-[#172554]">Process Authorized Return — {returnTarget.bill_number}</h3>
            <div className="space-y-2 max-h-60 overflow-auto">
              {(returnTarget.items_json || []).map((it, idx) => {
                const itemId = String(it.id || idx);
                const maxQty = Number(it.qty ?? it.quantity ?? 1);
                return (
                  <div key={itemId} className="flex items-center justify-between border rounded-lg p-2">
                    <div><strong>{String(it.name || 'Item')}</strong> (Sold: {maxQty})</div>
                    <input
                      type="number"
                      min={0}
                      max={maxQty}
                      step="1"
                      value={returnQtys[itemId] || 0}
                      onChange={(e) => setReturnQtys({ ...returnQtys, [itemId]: Math.min(maxQty, Math.max(0, Number(e.target.value))) })}
                      className="w-20 rounded border px-2 py-1 text-right"
                    />
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={returnMethod} onChange={(e) => setReturnMethod(e.target.value as typeof returnMethod)} className="rounded-lg border px-2.5 py-2">
                <option value="CASH">Cash Refund</option>
                <option value="CARD">Card Refund</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CREDIT_ADJUSTMENT">Credit Adjustment</option>
              </select>
              <input required value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="Return reason..." className="rounded-lg border px-2.5 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnTarget(null)} className="rounded-lg border px-4 py-2">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#DC2626] px-4 py-2 font-bold text-white">Approve Return</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
