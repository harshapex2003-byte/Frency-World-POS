'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  calculateBillTotals,
  formatLkr,
  t,
  toCents,
  type CartLineInput,
  type DiscountType,
  type Language,
  type PaymentEntryInput,
  type PaymentMethod,
} from '@frency/shared';
import {
  ArrowLeft,
  Banknote,
  Cloud,
  CloudOff,
  CreditCard,
  FileText,
  LogOut,
  Minus,
  PackageCheck,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  ShieldAlert,
  ShoppingCart,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { DocumentModal } from '@/components/DocumentModal';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import {
  hasWebPerm,
  type WebAdminProfileRow,
  type WebCategoryRow,
  type WebCustomerRow,
  type WebDeviceRow,
  type WebProductRow,
  type WebSaleRow,
  type WebServiceRow,
  type WebSettingsRow,
} from '@/lib/webTypes';

interface HeldWebBill {
  id: string;
  label: string;
  cart: CartLineInput[];
  selectedCustId: string;
  walkInName: string;
  heldAt: string;
}

export default function WebPosPage() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const discInputRef = useRef<HTMLInputElement>(null);

  const [profile, setProfile] = useState<WebAdminProfileRow | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState<Language>('en');
  const [nowText, setNowText] = useState('');

  const [products, setProducts] = useState<WebProductRow[]>([]);
  const [services, setServices] = useState<WebServiceRow[]>([]);
  const [categories, setCategories] = useState<WebCategoryRow[]>([]);
  const [customers, setCustomers] = useState<WebCustomerRow[]>([]);
  const [settings, setSettings] = useState<WebSettingsRow | null>(null);
  const [devices, setDevices] = useState<WebDeviceRow[]>([]);

  const [catalogMode, setCatalogMode] = useState<'PRODUCTS' | 'SERVICES'>('PRODUCTS');
  const [cart, setCart] = useState<CartLineInput[]>([]);
  const [heldBills, setHeldBills] = useState<HeldWebBill[]>([]);
  const [resumeOpen, setResumeOpen] = useState(false);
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

  useEffect(() => {
    const tick = () =>
      setNowText(
        new Date().toLocaleString('en-GB', { timeZone: 'Asia/Colombo', dateStyle: 'medium', timeStyle: 'short' })
      );
    tick();
    const id = setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const savedHeld = localStorage.getItem('frency_web_held_bills');
      if (savedHeld) setHeldBills(JSON.parse(savedHeld) as HeldWebBill[]);
      const draft = localStorage.getItem('frency_web_pos_draft');
      if (draft) {
        const parsed = JSON.parse(draft) as { cart?: CartLineInput[] };
        if (Array.isArray(parsed.cart) && parsed.cart.length > 0) setCart(parsed.cart);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('frency_web_pos_draft', JSON.stringify({ cart }));
    } catch {
      // Ignore storage errors
    }
  }, [cart]);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      router.push('/login');
      return;
    }

    const { data: profData, error: profErr } = await supabase
      .from('admin_profiles')
      .select('*')
      .eq('id', auth.user.id)
      .maybeSingle();

    const activeProf = (profData as WebAdminProfileRow | null) ?? null;
    if (profErr || !activeProf || !activeProf.is_active || !hasWebPerm(activeProf, 'pos.sell')) {
      setProfile(null);
      setUnauthorized(true);
      setLoading(false);
      return;
    }
    setProfile(activeProf);
    setUnauthorized(false);

    const [p, c, cu, st, dev, srv] = await Promise.all([
      supabase.from('products_sync').select('*').eq('is_active', true).order('name'),
      supabase.from('categories_sync').select('*').eq('is_archived', false).order('display_order'),
      supabase.from('customers_sync').select('*').eq('is_active', true).order('name'),
      supabase.from('business_settings_sync').select('*').eq('id', 'default').maybeSingle(),
      supabase.from('shop_devices').select('*').order('last_seen_at', { ascending: false }),
      supabase.from('services_sync').select('*').eq('is_active', true).order('name'),
    ]);
    setProducts((p.data as WebProductRow[]) || []);
    setCategories((c.data as WebCategoryRow[]) || []);
    setCustomers((cu.data as WebCustomerRow[]) || []);
    setSettings((st.data as WebSettingsRow) || null);
    setDevices((dev.data as WebDeviceRow[]) || []);
    setServices(!srv.error ? ((srv.data as WebServiceRow[]) || []) : []);
    setLoading(false);
  }, [supabase, router]);

  useEffect(() => {
    void loadData();
    if (!supabase) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = false;
    const trigger = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void loadData(), 400);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') trigger();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', trigger);
    const fallback = setInterval(() => {
      if (!live && document.visibilityState === 'visible') trigger();
    }, 30_000);
    const channel = supabase
      .channel('web-pos-v11')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'business_settings_sync' }, trigger)
      .subscribe((st) => {
        if (st === 'SUBSCRIBED' && !live) trigger();
        live = st === 'SUBSCRIBED';
      });
    return () => {
      clearTimeout(timer);
      clearInterval(fallback);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', trigger);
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

  const addProduct = useCallback((p: WebProductRow) => {
    if (Number(p.stock_qty) <= 0) return;
    setCart((old) => {
      const existing = old.find((x) => x.itemType === 'PRODUCT' && x.productId === p.id);
      if (existing) {
        return old.map((x) =>
          x.lineId === existing.lineId ? { ...x, qty: Math.min(x.qty + 1, Number(p.stock_qty)) } : x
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
  }, []);

  const addService = useCallback((s: WebServiceRow) => {
    setCart((old) => {
      const existing = old.find((x) => x.itemType === 'SERVICE' && x.serviceId === s.id);
      if (existing) {
        return old.map((x) => (x.lineId === existing.lineId ? { ...x, qty: x.qty + 1 } : x));
      }
      return [
        ...old,
        {
          lineId: `srv-${s.id}`,
          itemType: 'SERVICE',
          productId: null,
          serviceId: s.id,
          sku: s.code,
          barcode: '',
          name: s.name,
          nameSi: s.name_si || '',
          qty: 1,
          unitPriceCents: Number(s.default_price_cents),
          costPriceCents: Number(s.cost_estimate_cents),
          discountType: 'PERCENT',
          discountValue: 0,
        },
      ];
    });
  }, []);

  const visibleProducts = products
    .filter((p) => {
      if (selectedCat !== 'ALL' && p.category_id !== selectedCat && p.category_name !== selectedCat) return false;
      if (!query.trim()) return true;
      return `${p.name} ${p.name_si} ${p.sku} ${p.barcode || ''}`.toLowerCase().includes(query.toLowerCase());
    })
    .slice(0, 60);

  const visibleServices = services.filter((s) =>
    !query.trim() ? true : `${s.name} ${s.name_si} ${s.code} ${s.category}`.toLowerCase().includes(query.toLowerCase())
  );

  const cashReceivedCents = cashReceivedStr.trim() ? toCents(cashReceivedStr) : paymentMethod === 'CASH' ? calc.grandTotalCents : 0;
  const splitCardCents = splitCardStr.trim() ? toCents(splitCardStr) : 0;
  const splitBankCents = splitBankStr.trim() ? toCents(splitBankStr) : 0;

  let paidUpfrontCents = 0;
  if (paymentMethod === 'CASH' || paymentMethod === 'CARD' || paymentMethod === 'BANK_TRANSFER') paidUpfrontCents = calc.grandTotalCents;
  else if (paymentMethod === 'SPLIT') paidUpfrontCents = Math.min(calc.grandTotalCents, Math.max(0, cashReceivedCents) + splitCardCents + splitBankCents);
  const creditDueCents = Math.max(0, calc.grandTotalCents - paidUpfrontCents);

  const holdCurrentBill = () => {
    if (!cart.length) return;
    const held: HeldWebBill = {
      id: `hold-${Date.now()}`,
      label: selectedCustomer?.name || walkInName || `Bill (${cart.length} items)`,
      cart,
      selectedCustId,
      walkInName,
      heldAt: new Date().toLocaleTimeString(),
    };
    const next = [held, ...heldBills].slice(0, 12);
    setHeldBills(next);
    localStorage.setItem('frency_web_held_bills', JSON.stringify(next));
    setCart([]);
    setSelectedCustId('');
    setWalkInName('');
    setMessage(`Held bill cleanly (${held.label}).`);
  };

  const resumeHeldBill = (id: string) => {
    const found = heldBills.find((h) => h.id === id);
    if (!found) return;
    setCart(found.cart);
    setSelectedCustId(found.selectedCustId);
    setWalkInName(found.walkInName);
    const next = heldBills.filter((h) => h.id !== id);
    setHeldBills(next);
    localStorage.setItem('frency_web_held_bills', JSON.stringify(next));
    setResumeOpen(false);
  };

  const checkout = useCallback(async () => {
    if (!supabase || !cart.length || busy) return;
    if (creditDueCents > 0 && !selectedCustId) {
      setMessage('Select or register a customer for any outstanding credit balance.');
      return;
    }

    const maxPct = Number(settings?.cashier_max_discount_percent ?? 5);
    const effPct = calc.subtotalCents > 0 ? (calc.totalDiscountCents / calc.subtotalCents) * 100 : 0;
    if (profile && effPct > maxPct && !hasWebPerm(profile, 'pos.discount.override')) {
      setMessage(`Discount ${effPct.toFixed(1)}% exceeds cashier limit (${maxPct}%). Supervisor override required.`);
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
  }, [
    supabase, cart, busy, creditDueCents, selectedCustId, settings, calc, profile, paymentMethod,
    cashReceivedCents, splitCardCents, splitBankCents, selectedCustomer, walkInName, billDiscountType,
    billDiscountVal, generateInvoice, shopOnline, allowCreditOverride, loadData,
  ]);

  // Desktop-parity keyboard hotkeys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        discInputRef.current?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        void checkout();
      } else if (e.key === 'F10') {
        e.preventDefault();
        setCart([]);
        setMessage('Started new bill.');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [checkout]);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm font-bold text-[#172554]">Loading Frency World Cashier POS...</div>;
  }

  if (unauthorized || !profile || !supabase) {
    return (
      <div className="min-h-screen bg-[#172554] flex items-center justify-center p-4">
        <div className="max-w-md rounded-2xl bg-white p-7 text-center shadow-2xl border-t-4 border-[#DC2626] space-y-3">
          <ShieldAlert className="mx-auto h-10 w-10 text-[#DC2626]" />
          <h1 className="text-lg font-extrabold text-[#172554]">Access Restricted</h1>
          <p className="text-xs text-slate-600">You need an active authorized role with <code>pos.sell</code> permission.</p>
          <button type="button" onClick={() => router.push('/login')} className="rounded-xl bg-[#DB2777] px-5 py-2 text-xs font-bold text-white">Back to Login</button>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      {/* Unified Desktop Header Bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 bg-[#172554] px-4 text-white shadow">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" onClick={() => router.push('/')} className="rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 inline-flex items-center gap-1 text-xs font-bold" aria-label="Dashboard">
            <ArrowLeft className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Dashboard</span>
          </button>
          <img
            src={settings?.logo_data_url || '/frency-logo.png'}
            alt={settings?.business_name || 'Frency World'}
            className="h-9 w-9 rounded-lg object-cover bg-black border border-white/15 shadow-sm shrink-0"
          />
          <div className="min-w-0">
            <h1 className="font-bold text-sm leading-tight truncate">{settings?.business_name || 'Frency World'} · {t(lang, 'posTitle')}</h1>
            <p className="text-[11px] text-slate-300 truncate">{profile.full_name} ({profile.role.replace('_', ' ')}) · {nowText}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className={`hidden md:inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${shopOnline ? 'bg-[#16A34A]/20 text-emerald-200' : 'bg-amber-500/20 text-amber-200'}`}>
            {shopOnline ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
            {shopOnline ? 'Shop Online' : 'Shop Offline'}
          </span>
          <div className="flex rounded-lg bg-white/10 p-0.5">
            {(['en', 'si'] as const).map((l) => (
              <button key={l} type="button" onClick={() => setLang(l)} className={`px-2 py-1 rounded-md font-bold ${lang === l ? 'bg-[#DB2777] text-white' : 'text-slate-200'}`}>
                {l === 'en' ? 'EN' : 'සිං'}
              </button>
            ))}
          </div>
          <div className="rounded-lg bg-[#DB2777] px-3 py-1.5 font-extrabold tabular-nums">{formatLkr(calc.grandTotalCents)}</div>
          <button
            type="button"
            onClick={async () => { await supabase.auth.signOut(); router.push('/login'); }}
            className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 font-semibold"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-7xl grid gap-4 p-4 lg:grid-cols-[1fr_420px]">
        <section className="space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <label className="flex-1 min-w-[220px] flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 shadow-sm">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                ref={searchInputRef}
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && query.trim()) {
                    const exact = products.find((p) => p.barcode === query.trim() || p.sku.toLowerCase() === query.trim().toLowerCase());
                    if (exact) {
                      addProduct(exact);
                      setQuery('');
                    }
                  }
                }}
                placeholder={t(lang, 'searchPlaceholder')}
                className="w-full bg-transparent outline-none text-sm"
              />
            </label>
            <div className="flex rounded-xl bg-white border border-slate-200 p-1 text-xs font-bold">
              <button type="button" onClick={() => setCatalogMode('PRODUCTS')} className={`rounded-lg px-3 py-1.5 ${catalogMode === 'PRODUCTS' ? 'bg-[#172554] text-white' : 'text-slate-600'}`}>
                Products ({products.length})
              </button>
              <button type="button" onClick={() => setCatalogMode('SERVICES')} className={`rounded-lg px-3 py-1.5 inline-flex items-center gap-1 ${catalogMode === 'SERVICES' ? 'bg-[#DB2777] text-white' : 'text-slate-600'}`}>
                <PackageCheck className="h-3.5 w-3.5" /> Printing Services ({services.length})
              </button>
            </div>
          </div>

          {catalogMode === 'PRODUCTS' ? (
            <>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <button type="button" onClick={() => setSelectedCat('ALL')} className={`rounded-full px-3 py-1.5 font-bold ${selectedCat === 'ALL' ? 'bg-[#172554] text-white' : 'bg-white border'}`}>All</button>
                {categories.map((c) => (
                  <button key={c.id} type="button" onClick={() => setSelectedCat(c.id)} className={`rounded-full px-3 py-1.5 font-bold ${selectedCat === c.id ? 'bg-[#172554] text-white' : 'bg-white border'}`}>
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
                    className="min-h-28 rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-sm hover:border-[#DB2777] disabled:opacity-45 flex flex-col justify-between"
                  >
                    <div>
                      <div className="font-extrabold text-sm leading-tight text-[#172554]">{p.name}</div>
                      {p.name_si && <div className="mt-0.5 text-xs text-slate-500">{p.name_si}</div>}
                    </div>
                    <div className="mt-2 flex items-baseline justify-between">
                      <span className="font-black text-[#DB2777] tabular-nums">{formatLkr(Number(p.retail_price_cents))}</span>
                      <span className="text-[11px] font-semibold text-slate-500">Stock: {p.stock_qty}</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {visibleServices.length === 0 ? (
                <div className="col-span-full rounded-xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-400">
                  No printing services synced yet. Create under Printing Services module.
                </div>
              ) : (
                visibleServices.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => addService(s)}
                    className="min-h-28 rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-sm hover:border-[#DB2777] flex flex-col justify-between"
                  >
                    <div>
                      <div className="font-extrabold text-sm text-[#172554]">{s.name}</div>
                      {s.name_si && <div className="text-xs text-slate-500">{s.name_si}</div>}
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">{s.code} · {s.pricing_unit}</div>
                    </div>
                    <div className="mt-2 font-black text-[#DB2777] tabular-nums">{formatLkr(Number(s.default_price_cents))}</div>
                  </button>
                ))
              )}
            </div>
          )}
        </section>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-20 space-y-3 text-xs">
          <div className="flex items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-[#172554]">
              <ShoppingCart className="h-4 w-4 text-[#DB2777]" /> Current Bill ({cart.length})
            </h2>
            <div className="ml-auto flex gap-1">
              <button type="button" onClick={holdCurrentBill} disabled={!cart.length} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold disabled:opacity-40" title={t(lang, 'holdBill')}>
                <PauseCircle className="h-3.5 w-3.5 text-[#D97706]" /> Hold
              </button>
              {heldBills.length > 0 && (
                <button type="button" onClick={() => setResumeOpen((v) => !v)} className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-300 px-2 py-1 font-bold text-amber-900">
                  <PlayCircle className="h-3.5 w-3.5" /> ({heldBills.length})
                </button>
              )}
            </div>
          </div>

          {resumeOpen && heldBills.length > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2 space-y-1 max-h-40 overflow-auto">
              {heldBills.map((h) => (
                <div key={h.id} className="flex items-center justify-between bg-white rounded-lg px-2.5 py-1.5 border">
                  <span><strong>{h.label}</strong> · {h.heldAt}</span>
                  <button type="button" onClick={() => resumeHeldBill(h.id)} className="rounded bg-[#172554] px-2 py-1 font-bold text-white">Resume</button>
                </div>
              ))}
            </div>
          )}

          <div className="max-h-56 space-y-2 overflow-auto">
            {!cart.length && <div className="rounded-xl border border-dashed p-6 text-center text-slate-400">Select products or printing services (F2)</div>}
            {cart.map((x) => (
              <div key={x.lineId} className="rounded-xl bg-slate-50 p-2.5 space-y-1.5">
                <div className="flex justify-between gap-2">
                  <div className="font-bold">{x.name}</div>
                  <button type="button" onClick={() => setCart(cart.filter((i) => i.lineId !== x.lineId))} className="text-red-500"><Trash2 size={15} /></button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setCart(cart.map((i) => i.lineId === x.lineId ? { ...i, qty: Math.max(1, i.qty - 1) } : i))} className="rounded border bg-white p-1.5"><Minus size={12} /></button>
                    <b className="tabular-nums">{x.qty}</b>
                    <button type="button" onClick={() => setCart(cart.map((i) => i.lineId === x.lineId ? { ...i, qty: i.qty + 1 } : i))} className="rounded border bg-white p-1.5"><Plus size={12} /></button>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      placeholder="% Disc"
                      value={x.discountValue || ''}
                      onChange={(e) => setCart(cart.map((i) => i.lineId === x.lineId ? { ...i, discountType: 'PERCENT', discountValue: Number(e.target.value || 0) } : i))}
                      className="w-16 rounded border px-1.5 py-0.5 text-right"
                    />
                  </div>
                  <b className="tabular-nums">{formatLkr(x.unitPriceCents * x.qty)}</b>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <select value={selectedCustId} onChange={(e) => setSelectedCustId(e.target.value)} className="flex-1 rounded-xl border px-2.5 py-2">
              <option value="">{t(lang, 'walkInCustomer')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name} (Due: {formatLkr(c.outstanding_balance_cents)})</option>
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
                  if (!quickCust.name.trim()) return;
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
            <input ref={discInputRef} type="number" min="0" value={billDiscountVal} onChange={(e) => setBillDiscountVal(e.target.value)} className="rounded-xl border px-2.5 py-2 text-right font-bold" />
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

          <div className="border-t pt-2 space-y-1 tabular-nums">
            <div className="flex justify-between"><span>{t(lang, 'subtotal')}</span><span>{formatLkr(calc.subtotalCents)}</span></div>
            <div className="flex justify-between text-[#DB2777]"><span>{t(lang, 'totalDiscount')}</span><span>-{formatLkr(calc.totalDiscountCents)}</span></div>
            <div className="flex justify-between text-base font-black text-[#172554]"><span>{t(lang, 'grandTotal')}</span><span>{formatLkr(calc.grandTotalCents)}</span></div>
            {creditDueCents > 0 && (
              <div className="flex justify-between font-bold text-[#DC2626]">
                <span>{t(lang, 'outstanding')}</span>
                <span>{formatLkr(creditDueCents)}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={generateInvoice} onChange={(e) => setGenerateInvoice(e.target.checked)} /> {t(lang, 'generateInvoice')}</label>
            {creditDueCents > 0 && <label className="inline-flex items-center gap-1.5 font-semibold text-[#D97706]"><input type="checkbox" checked={allowCreditOverride} onChange={(e) => setAllowCreditOverride(e.target.checked)} /> Override Credit Limit</label>}
          </div>

          <button
            type="button"
            onClick={() => void checkout()}
            disabled={!cart.length || busy}
            className="w-full rounded-xl bg-[#16A34A] hover:bg-emerald-700 py-3.5 font-black text-white shadow disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {paymentMethod === 'CARD' ? <CreditCard className="h-4 w-4" /> : <Banknote className="h-4 w-4" />}
            {busy ? 'Completing Sale...' : creditDueCents > 0 ? 'Complete Credit / Mixed Sale (F8)' : `${t(lang, 'completeSale')} (F8)`}
          </button>

          {message && <div className="rounded-xl bg-blue-50 p-2.5 font-semibold text-[#172554]">{message}</div>}
          {completedSale && (
            <button
              type="button"
              onClick={() => setDocOpen(true)}
              className="w-full rounded-xl bg-[#172554] py-2.5 font-bold text-white inline-flex items-center justify-center gap-1.5"
            >
              <FileText className="h-4 w-4" /> Open Receipt / A4 PDF / Print to Shop
            </button>
          )}
        </aside>
      </div>

      {completedSale && docOpen && (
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
