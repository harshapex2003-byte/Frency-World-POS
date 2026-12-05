'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { calculateBillTotals, formatLkr, toCents, type CartLineInput, type DiscountType, type PaymentEntryInput, type PaymentMethod } from '@frency/shared';
import { ArrowLeft, Banknote, CreditCard, FileText, Minus, Plus, Search, ShoppingCart, Trash2, UserPlus } from 'lucide-react';
import { DocumentModal } from '@/components/DocumentModal';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import type { WebCategoryRow, WebCustomerRow, WebDeviceRow, WebProductRow, WebSaleRow, WebSettingsRow } from '@/lib/webTypes';

export default function WebPosPage() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  const [products, setProducts] = useState<WebProductRow[]>([]);
  const [categories, setCategories] = useState<WebCategoryRow[]>([]);
  const [customers, setCustomers] = useState<WebCustomerRow[]>([]);
  const [settings, setSettings] = useState<WebSettingsRow | null>(null);
  const [devices, setDevices] = useState<WebDeviceRow[]>([]);

  const [cart, setCart] = useState<CartLineInput[]>([]);
  const [query, setQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('ALL');
  const [selectedCustId, setSelectedCustId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [cashReceivedStr, setCashReceivedStr] = useState('');
  const [splitCardStr, setSplitCardStr] = useState('');
  const [splitBankStr, setSplitBankStr] = useState('');
  const [billDiscountType, setBillDiscountType] = useState<DiscountType>('PERCENT');
  const [billDiscountVal, setBillDiscountVal] = useState('0');
  const [generateInvoice, setGenerateInvoice] = useState(false);
  const [allowCreditOverride, setAllowCreditOverride] = useState(false);

  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCust, setQuickCust] = useState({ name: '', phone: '', limitStr: '25000' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [completedSale, setCompletedSale] = useState<WebSaleRow | null>(null);
  const [docOpen, setDocOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      router.push('/login');
      return;
    }
    const [p, c, cu, st, dev] = await Promise.all([
      supabase.from('products_sync').select('*').eq('is_active', true).order('name'),
      supabase.from('categories_sync').select('*').eq('is_archived', false).order('display_order'),
      supabase.from('customers_sync').select('*').eq('is_active', true).order('name'),
      supabase.from('business_settings_sync').select('*').eq('id', 'default').maybeSingle(),
      supabase.from('shop_devices').select('*').order('last_seen_at', { ascending: false }),
    ]);
    setProducts((p.data as WebProductRow[]) || []);
    setCategories((c.data as WebCategoryRow[]) || []);
    setCustomers((cu.data as WebCustomerRow[]) || []);
    setSettings((st.data as WebSettingsRow) || null);
    setDevices((dev.data as WebDeviceRow[]) || []);
  }, [supabase, router]);

  useEffect(() => {
    void loadData();
    if (!supabase) return;
    const channel = supabase
      .channel('web-pos-v9')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products_sync' }, () => void loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories_sync' }, () => void loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers_sync' }, () => void loadData())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, loadData]);

  const calc = useMemo(
    () =>
      calculateBillTotals({
        lines: cart,
        billDiscountType,
        billDiscountValue: billDiscountType === 'PERCENT' ? Number(billDiscountVal || 0) : toCents(billDiscountVal || '0'),
      }),
    [cart, billDiscountType, billDiscountVal]
  );

  const selectedCustomer = customers.find((c) => c.id === selectedCustId) || null;
  const primaryDevice = devices[0];
  const shopOnline = Boolean(primaryDevice?.is_online && Date.now() - new Date(primaryDevice.last_seen_at).getTime() < 3 * 60_000);

  const addProduct = (p: WebProductRow) => {
    if (Number(p.stock_qty) <= 0) return;
    setCart((old) => {
      const existing = old.find((x) => x.productId === p.id);
      if (existing) {
        return old.map((x) =>
          x.productId === p.id ? { ...x, qty: Math.min(x.qty + 1, Number(p.stock_qty)) } : x
        );
      }
      return [
        ...old,
        {
          lineId: p.id,
          itemType: 'PRODUCT',
          productId: p.id,
          serviceId: null,
          sku: p.sku,
          barcode: p.barcode || '',
          name: p.name,
          nameSi: p.name_si || '',
          qty: 1,
          unitPriceCents: Number(p.retail_price_cents),
          costPriceCents: Number(p.purchase_price_cents),
          discountType: 'PERCENT',
          discountValue: 0,
        },
      ];
    });
  };

  const visibleProducts = products
    .filter((p) => {
      if (selectedCat !== 'ALL' && p.category_id !== selectedCat && p.category_name !== selectedCat) return false;
      if (!query.trim()) return true;
      return `${p.name} ${p.name_si} ${p.sku} ${p.barcode || ''}`.toLowerCase().includes(query.toLowerCase());
    })
    .slice(0, 60);

  const cashReceivedCents = cashReceivedStr.trim() ? toCents(cashReceivedStr) : paymentMethod === 'CASH' ? calc.grandTotalCents : 0;
  const splitCardCents = splitCardStr.trim() ? toCents(splitCardStr) : 0;
  const splitBankCents = splitBankStr.trim() ? toCents(splitBankStr) : 0;

  let paidUpfrontCents = 0;
  if (paymentMethod === 'CASH') paidUpfrontCents = calc.grandTotalCents;
  else if (paymentMethod === 'CARD' || paymentMethod === 'BANK_TRANSFER') paidUpfrontCents = calc.grandTotalCents;
  else if (paymentMethod === 'SPLIT') paidUpfrontCents = Math.min(calc.grandTotalCents, Math.max(0, cashReceivedCents) + splitCardCents + splitBankCents);
  const creditDueCents = Math.max(0, calc.grandTotalCents - paidUpfrontCents);

  const checkout = async () => {
    if (!supabase || !cart.length || busy) return;
    if (creditDueCents > 0 && !selectedCustId) {
      setMessage('Select or register a customer for any outstanding credit balance.');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      const payments: PaymentEntryInput[] = [];
      if (paymentMethod === 'CASH') payments.push({ method: 'CASH', amountCents: calc.grandTotalCents });
      else if (paymentMethod === 'CARD') payments.push({ method: 'CARD', amountCents: calc.grandTotalCents });
      else if (paymentMethod === 'BANK_TRANSFER') payments.push({ method: 'BANK_TRANSFER', amountCents: calc.grandTotalCents });
      else if (paymentMethod === 'CREDIT') payments.push({ method: 'CREDIT', amountCents: calc.grandTotalCents });
      else {
        const cashApplied = Math.max(0, Math.min(cashReceivedCents, calc.grandTotalCents - splitCardCents - splitBankCents));
        if (cashApplied > 0) payments.push({ method: 'CASH', amountCents: cashApplied });
        if (splitCardCents > 0) payments.push({ method: 'CARD', amountCents: splitCardCents });
        if (splitBankCents > 0) payments.push({ method: 'BANK_TRANSFER', amountCents: splitBankCents });
        if (creditDueCents > 0) payments.push({ method: 'CREDIT', amountCents: creditDueCents });
      }

      const dueDate =
        creditDueCents > 0 && selectedCustomer
          ? new Date(Date.now() + (selectedCustomer.credit_period_days || 30) * 86400_000).toISOString().slice(0, 10)
          : null;

      const { data, error } = await supabase.rpc('complete_web_sale_v9', {
        p_customer_id: selectedCustId || null,
        p_customer_name: selectedCustomer?.name || walkInName || null,
        p_customer_phone: selectedCustomer?.phone || null,
        p_customer_address: selectedCustomer?.address || null,
        p_payment_method: paymentMethod,
        p_payments: payments,
        p_cash_received_cents: cashReceivedCents,
        p_bill_discount_type: billDiscountType,
        p_bill_discount_value: billDiscountType === 'PERCENT' ? Number(billDiscountVal || 0) : toCents(billDiscountVal || '0'),
        p_generate_invoice: generateInvoice,
        p_due_date: dueDate,
        p_items: cart.map((l) => ({
          line_id: l.lineId,
          item_type: l.itemType,
          product_id: l.productId,
          sku: l.sku,
          barcode: l.barcode,
          name: l.name,
          name_si: l.nameSi,
          qty: l.qty,
          unit_price_cents: l.unitPriceCents,
          cost_price_cents: l.costPriceCents,
          discount_type: l.discountType,
          discount_value: l.discountValue,
        })),
        p_notes: shopOnline ? 'Web POS' : 'Web POS (Submitted while Shop PC offline)',
        p_idempotency_key: `web-${crypto.randomUUID()}`,
        p_allow_credit_override: allowCreditOverride,
      });
      if (error) throw error;
      const saved = data as WebSaleRow;
      setCompletedSale(saved);
      setDocOpen(true);
      setMessage(`Sale saved: ${saved.bill_number}${saved.invoice_number ? ` / ${saved.invoice_number}` : ''}`);
      setCart([]);
      setCashReceivedStr('');
      setSplitCardStr('');
      setSplitBankStr('');
      setBillDiscountVal('0');
      setAllowCreditOverride(false);
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-[#172554] px-4 py-3 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => router.push('/')} className="rounded-xl bg-white/10 p-2" aria-label="Back"><ArrowLeft /></button>
          <div>
            <h1 className="font-black text-sm sm:text-base">Frency World Web POS (V9.0 Full Billing)</h1>
            <p className="text-[11px] text-slate-300">
              {shopOnline ? 'Shop PC Online — Instant Sync & Remote Print Ready' : 'Shop PC Offline — Cloud Snapshot (Verify physical stock on reconnect)'}
            </p>
          </div>
        </div>
        <div className="rounded-xl bg-[#DB2777] px-3 py-1.5 text-sm font-black">{formatLkr(calc.grandTotalCents)}</div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-4 p-4 lg:grid-cols-[1fr_420px]">
        <section className="space-y-3">
          <label className="flex items-center gap-2 rounded-2xl border bg-white px-4 py-3 shadow-sm">
            <Search className="text-slate-400" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search product, SKU or barcode..." className="w-full bg-transparent outline-none" />
          </label>
          <div className="flex flex-wrap gap-1.5 text-xs">
            <button type="button" onClick={() => setSelectedCat('ALL')} className={`rounded-full px-3 py-1 font-bold ${selectedCat === 'ALL' ? 'bg-[#172554] text-white' : 'bg-white border'}`}>All</button>
            {categories.map((c) => (
              <button key={c.id} type="button" onClick={() => setSelectedCat(c.id)} className={`rounded-full px-3 py-1 font-bold ${selectedCat === c.id ? 'bg-[#172554] text-white' : 'bg-white border'}`}>
                {c.name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visibleProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => addProduct(p)}
                disabled={Number(p.stock_qty) <= 0}
                className="min-h-32 rounded-2xl border bg-white p-3.5 text-left shadow-sm transition hover:border-pink-400 disabled:opacity-45"
              >
                <div className="font-extrabold text-sm leading-tight">{p.name}</div>
                {p.name_si && <div className="mt-0.5 text-xs text-slate-500">{p.name_si}</div>}
                <div className="mt-3 font-black text-[#DB2777]">{formatLkr(Number(p.retail_price_cents))}</div>
                <div className="mt-1 text-xs font-semibold text-slate-500">Stock: {p.stock_qty}</div>
              </button>
            ))}
          </div>
        </section>

        <aside className="h-fit rounded-3xl border bg-white p-4 shadow-xl lg:sticky lg:top-20 space-y-3 text-xs">
          <h2 className="flex items-center gap-2 text-base font-black text-[#172554]">
            <ShoppingCart className="h-4 w-4 text-[#DB2777]" /> Current Bill
            <span className="ml-auto text-xs text-slate-400">{cart.length} items</span>
          </h2>

          <div className="max-h-56 space-y-2 overflow-auto">
            {!cart.length && <div className="rounded-xl border border-dashed p-6 text-center text-slate-400">Select products to start billing</div>}
            {cart.map((x) => (
              <div key={x.lineId} className="rounded-xl bg-slate-50 p-2.5 space-y-1.5">
                <div className="flex justify-between gap-2">
                  <div className="font-bold">{x.name}</div>
                  <button type="button" onClick={() => setCart(cart.filter((i) => i.lineId !== x.lineId))} className="text-red-500"><Trash2 size={15} /></button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setCart(cart.map((i) => i.lineId === x.lineId ? { ...i, qty: Math.max(1, i.qty - 1) } : i))} className="rounded border bg-white p-1"><Minus size={13} /></button>
                    <b>{x.qty}</b>
                    <button type="button" onClick={() => setCart(cart.map((i) => i.lineId === x.lineId ? { ...i, qty: i.qty + 1 } : i))} className="rounded border bg-white p-1"><Plus size={13} /></button>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      placeholder="% Disc"
                      value={x.discountValue || ''}
                      onChange={(e) => setCart(cart.map((i) => i.lineId === x.lineId ? { ...i, discountType: 'PERCENT', discountValue: Number(e.target.value || 0) } : i))}
                      className="w-16 rounded border px-1.5 py-0.5 text-right"
                      title="Item % discount"
                    />
                  </div>
                  <b>{formatLkr(x.unitPriceCents * x.qty)}</b>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <select value={selectedCustId} onChange={(e) => setSelectedCustId(e.target.value)} className="flex-1 rounded-xl border px-2.5 py-2">
              <option value="">Walk-in Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Due: {formatLkr(c.outstanding_balance_cents)})
                </option>
              ))}
            </select>
            <button type="button" onClick={() => setQuickCustOpen((v) => !v)} className="rounded-xl border px-2.5 py-2 font-bold text-[#172554]" title="Quick Register Customer"><UserPlus className="h-4 w-4" /></button>
          </div>
          {!selectedCustId && (
            <input value={walkInName} onChange={(e) => setWalkInName(e.target.value)} placeholder="Walk-in customer name (optional)" className="w-full rounded-xl border px-3 py-2" />
          )}

          {quickCustOpen && (
            <div className="rounded-xl bg-slate-50 border p-2.5 space-y-2">
              <div className="font-bold">Quick Register Customer</div>
              <input placeholder="Name" value={quickCust.name} onChange={(e) => setQuickCust({ ...quickCust, name: e.target.value })} className="w-full rounded border px-2 py-1.5" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Phone" value={quickCust.phone} onChange={(e) => setQuickCust({ ...quickCust, phone: e.target.value })} className="rounded border px-2 py-1.5" />
                <input placeholder="Limit LKR" type="number" value={quickCust.limitStr} onChange={(e) => setQuickCust({ ...quickCust, limitStr: e.target.value })} className="rounded border px-2 py-1.5" />
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!supabase || !quickCust.name.trim()) return;
                  const id = `cust-${crypto.randomUUID()}`;
                  const now = new Date().toISOString();
                  await supabase.from('customers_sync').insert({
                    id, name: quickCust.name.trim(), phone: quickCust.phone.trim(), address: '',
                    credit_limit_cents: toCents(quickCust.limitStr), credit_period_days: 30, outstanding_balance_cents: 0, is_active: true, updated_at: now,
                  });
                  await loadData();
                  setSelectedCustId(id);
                  setQuickCustOpen(false);
                }}
                className="w-full rounded bg-[#172554] py-1.5 font-bold text-white"
              >
                Save &amp; Select
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 items-center">
            <select value={billDiscountType} onChange={(e) => setBillDiscountType(e.target.value as DiscountType)} className="rounded-xl border px-2.5 py-2">
              <option value="PERCENT">Bill Discount (%)</option>
              <option value="FIXED">Bill Discount (LKR)</option>
            </select>
            <input type="number" min="0" value={billDiscountVal} onChange={(e) => setBillDiscountVal(e.target.value)} className="rounded-xl border px-2.5 py-2 text-right font-bold" />
          </div>

          <div className="grid grid-cols-5 gap-1">
            {(['CASH', 'SPLIT', 'CREDIT', 'CARD', 'BANK_TRANSFER'] as PaymentMethod[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPaymentMethod(m)}
                className={`rounded-lg py-2 text-[10px] font-black ${paymentMethod === m ? 'bg-[#172554] text-white' : 'bg-slate-100'}`}
              >
                {m === 'SPLIT' ? 'CASH+CR' : m === 'BANK_TRANSFER' ? 'BANK' : m}
              </button>
            ))}
          </div>

          {paymentMethod === 'SPLIT' && (
            <div className="grid grid-cols-3 gap-1.5">
              <div><label className="text-[10px]">Cash Paid</label><input type="number" value={cashReceivedStr} onChange={(e) => setCashReceivedStr(e.target.value)} className="w-full rounded border px-2 py-1" /></div>
              <div><label className="text-[10px]">Card</label><input type="number" value={splitCardStr} onChange={(e) => setSplitCardStr(e.target.value)} className="w-full rounded border px-2 py-1" /></div>
              <div><label className="text-[10px]">Bank</label><input type="number" value={splitBankStr} onChange={(e) => setSplitBankStr(e.target.value)} className="w-full rounded border px-2 py-1" /></div>
            </div>
          )}

          <div className="border-t pt-2 space-y-1">
            <div className="flex justify-between"><span>Subtotal</span><span>{formatLkr(calc.subtotalCents)}</span></div>
            <div className="flex justify-between text-[#DB2777]"><span>Total Discount</span><span>-{formatLkr(calc.totalDiscountCents)}</span></div>
            <div className="flex justify-between text-base font-black text-[#172554]"><span>Grand Total</span><span>{formatLkr(calc.grandTotalCents)}</span></div>
            {creditDueCents > 0 && (
              <div className="flex justify-between font-bold text-[#DC2626]">
                <span>Credit Balance ({paidUpfrontCents > 0 ? 'PARTIALLY PAID' : 'UNPAID'})</span>
                <span>{formatLkr(creditDueCents)}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={generateInvoice} onChange={(e) => setGenerateInvoice(e.target.checked)} /> A4 Invoice Number</label>
            {creditDueCents > 0 && <label className="inline-flex items-center gap-1.5 font-semibold text-[#D97706]"><input type="checkbox" checked={allowCreditOverride} onChange={(e) => setAllowCreditOverride(e.target.checked)} /> Override Credit Limit</label>}
          </div>

          <button
            type="button"
            onClick={() => void checkout()}
            disabled={!cart.length || busy}
            className="w-full rounded-2xl bg-[#16A34A] py-3.5 font-black text-white shadow-lg disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {paymentMethod === 'CARD' ? <CreditCard className="h-4 w-4" /> : <Banknote className="h-4 w-4" />}
            {busy ? 'Completing Sale...' : creditDueCents > 0 ? 'Complete Credit / Mixed Sale' : 'Complete Sale'}
          </button>

          {message && <div className="rounded-xl bg-blue-50 p-2.5 font-semibold text-[#172554]">{message}</div>}
          {completedSale && (
            <button
              type="button"
              onClick={() => setDocOpen(true)}
              className="w-full rounded-xl bg-[#172554] py-2 font-bold text-white inline-flex items-center justify-center gap-1.5"
            >
              <FileText className="h-4 w-4" /> Open Receipt / A4 PDF / Print to Shop
            </button>
          )}
        </aside>
      </div>

      {supabase && completedSale && docOpen && (
        <DocumentModal
          supabase={supabase}
          settings={settings}
          sale={completedSale}
          shopOnline={shopOnline}
          onClose={() => setDocOpen(false)}
          onStatus={setMessage}
        />
      )}
    </main>
  );
}
