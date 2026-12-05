'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatLkr } from '@frency/shared';
import {
  AlertTriangle,
  Boxes,
  Cloud,
  CloudOff,
  LogOut,
  RefreshCw,
  Shield,
  TrendingUp,
  Users,
  ShoppingCart,
} from 'lucide-react';
import { getSupabaseBrowserClient } from '@/lib/supabase';

interface DeviceRow {
  id: string;
  name: string;
  counter_number: string;
  app_version: string;
  latest_version?: string | null;
  update_available?: boolean;
  download_status?: string;
  install_status?: string;
  last_update_at?: string | null;
  update_error?: string | null;
  is_online: boolean;
  last_seen_at: string;
  last_sync_at: string | null;
  last_backup_at: string | null;
  pending_sync_count: number;
}

interface SaleSyncRow {
  id: string;
  bill_number: string;
  invoice_number: string | null;
  cashier_name: string;
  customer_name: string | null;
  payment_method: string;
  payment_status: string;
  total_discount_cents: number;
  grand_total_cents: number;
  outstanding_cents: number;
  gross_profit_cents: number;
  created_at: string;
}

interface ProductSyncRow {
  id: string;
  name: string;
  sku: string;
  retail_price_cents: number;
  purchase_price_cents: number;
  stock_qty: number;
  min_stock_level: number;
}

interface ExpenseSyncRow {
  id: string;
  category: string;
  description: string;
  amount_cents: number;
  expense_date: string;
}

interface StaffSyncRow {
  id: string;
  username: string;
  full_name: string;
  role: string;
  is_active: boolean;
  last_login_at: string | null;
}

interface CustomerSyncRow {
  id: string;
  name: string;
  phone: string;
  credit_limit_cents: number;
  outstanding_balance_cents: number;
}

interface CustomerPaymentSyncRow {
  id: string;
  receipt_number: string;
  customer_name: string;
  amount_cents: number;
  method: string;
  created_at: string;
}

export default function RemoteAdminDashboardPage() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'OVERVIEW' | 'SALES' | 'CREDIT' | 'STOCK' | 'EXPENSES' | 'STAFF' | 'SECURITY'>('OVERVIEW');
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [sales, setSales] = useState<SaleSyncRow[]>([]);
  const [products, setProducts] = useState<ProductSyncRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseSyncRow[]>([]);
  const [staff, setStaff] = useState<StaffSyncRow[]>([]);
  const [customers, setCustomers] = useState<CustomerSyncRow[]>([]);
  const [creditPayments, setCreditPayments] = useState<CustomerPaymentSyncRow[]>([]);
  const [mfaQr, setMfaQr] = useState<string | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const fetchAll = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    const { data: userRes } = await supabase.auth.getUser();
    if (!userRes.user) {
      router.push('/login');
      return;
    }

    const [devRes, salRes, prodRes, expRes, stfRes, custRes, payRes] = await Promise.all([
      supabase.from('shop_devices').select('*').order('last_seen_at', { ascending: false }),
      supabase.from('sales_sync').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('products_sync').select('*').order('name', { ascending: true }),
      supabase.from('expenses_sync').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('staff_accounts_sync').select('*').order('full_name', { ascending: true }),
      supabase.from('customers_sync').select('*').order('outstanding_balance_cents', { ascending: false }),
      supabase.from('customer_payments_sync').select('*').order('created_at', { ascending: false }).limit(200),
    ]);

    setDevices((devRes.data as DeviceRow[]) || []);
    setSales((salRes.data as SaleSyncRow[]) || []);
    setProducts((prodRes.data as ProductSyncRow[]) || []);
    setExpenses((expRes.data as ExpenseSyncRow[]) || []);
    setStaff((stfRes.data as StaffSyncRow[]) || []);
    setCustomers((custRes.data as CustomerSyncRow[]) || []);
    setCreditPayments((payRes.data as CustomerPaymentSyncRow[]) || []);
    setLoading(false);
  }, [supabase, router]);

  useEffect(() => {
    void fetchAll();
    if (!supabase) return;

    const channel = supabase
      .channel('frency-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_devices' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_accounts_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'business_settings_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'backup_records_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers_sync' }, () => void fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_payments_sync' }, () => void fetchAll())
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, fetchAll]);

  if (!supabase) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8FAFC]">
        <div className="max-w-lg rounded-2xl bg-white p-6 border border-slate-200 shadow-sm space-y-2">
          <h1 className="text-lg font-extrabold text-[#172554]">Frency World Remote Admin Setup Required</h1>
          <p className="text-sm text-slate-600">
            Set <code className="bg-slate-100 px-1.5 py-0.5 rounded">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in{' '}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded">.env.local</code> or Vercel Environment Variables.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm font-bold text-[#172554]">Loading Remote Cloud Dashboard...</div>;
  }

  const primaryDevice = devices[0];
  const lastSeenMs = primaryDevice?.last_seen_at ? new Date(primaryDevice.last_seen_at).getTime() : 0;
  const shopPcOnline = Boolean(primaryDevice?.is_online && Date.now() - lastSeenMs < 3 * 60 * 1000);

  const now = new Date();
  const todayPrefix = now.toISOString().slice(0, 10);
  const startOf3MonthsIso = new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString();

  const todaySales = sales.filter((s) => s.created_at.startsWith(todayPrefix));
  const last3MSales = sales.filter((s) => s.created_at >= startOf3MonthsIso);
  const todayRevenueCents = todaySales.reduce((a, s) => a + Number(s.grand_total_cents), 0);
  const last3MRevenueCents = last3MSales.reduce((a, s) => a + Number(s.grand_total_cents), 0);
  const totalProfitCents = last3MSales.reduce((a, s) => a + Number(s.gross_profit_cents), 0);
  const totalExpensesCents = expenses.filter((e) => e.expense_date >= startOf3MonthsIso.slice(0, 10)).reduce((a, e) => a + Number(e.amount_cents), 0);
  const lowStock = products.filter((p) => Number(p.stock_qty) <= Number(p.min_stock_level));
  const stockValueCents = products.reduce((a, p) => a + Number(p.stock_qty) * Number(p.purchase_price_cents), 0);
  const totalOutstandingCreditCents = customers.reduce((a, c) => a + Number(c.outstanding_balance_cents), 0);

  const toggleStaffActive = async (row: StaffSyncRow) => {
    await supabase
      .from('staff_accounts_sync')
      .update({ is_active: !row.is_active, updated_at: new Date().toISOString() })
      .eq('id', row.id);
    setStatusMsg(`Updated ${row.full_name} active status. Will apply to Shop PC on next sync.`);
    await fetchAll();
  };

  const enrollMfa = async () => {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Owner Authenticator' });
    if (error) {
      setStatusMsg(error.message);
      return;
    }
    setMfaFactorId(data.id);
    setMfaQr(data.totp.qr_code);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-[#172554] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-white text-[#172554] font-extrabold flex items-center justify-center border-b-4 border-[#DB2777]">
            FW
          </div>
          <div>
            <h1 className="text-base font-extrabold leading-tight">Frency World — 24/7 Cloud Admin</h1>
            <p className="text-[11px] text-slate-300">Harsh Apex Digital Solutions</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => router.push('/pos')}
            className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-3 py-1.5 font-bold"
          >
            <ShoppingCart className="h-3.5 w-3.5" /> Web POS
          </button>
          <button
            type="button"
            onClick={() => void fetchAll()}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              router.push('/login');
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3 py-1.5 font-bold"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <div
        className={`px-4 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border-b ${
          shopPcOnline ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2">
          {shopPcOnline ? <Cloud className="h-4 w-4 text-[#16A34A]" /> : <CloudOff className="h-4 w-4 text-[#D97706]" />}
          <span>
            {shopPcOnline
              ? `Shop PC Online (${primaryDevice?.name}) — Receiving near-real-time updates`
              : 'Shop PC Offline / Switched Off — Displaying last successfully synchronized business snapshot'}
          </span>
        </div>
        <span>
          Last Sync: {primaryDevice?.last_sync_at ? new Date(primaryDevice.last_sync_at).toLocaleString() : 'Waiting for first sync'}
          {primaryDevice?.last_backup_at ? ` · Last Backup: ${new Date(primaryDevice.last_backup_at).toLocaleDateString()}` : ''}
        </span>
      </div>

      <nav className="bg-white border-b border-slate-200 px-4 py-2 flex gap-2 overflow-x-auto text-xs font-bold">
        {(['OVERVIEW', 'SALES', 'CREDIT', 'STOCK', 'EXPENSES', 'STAFF', 'SECURITY'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`shrink-0 rounded-lg px-3.5 py-2 ${tab === t ? 'bg-[#172554] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {t}
          </button>
        ))}
      </nav>

      <main className="flex-1 p-4 max-w-6xl w-full mx-auto space-y-4">
        {statusMsg && <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-xs font-semibold text-[#172554]">{statusMsg}</div>}

        {tab === 'OVERVIEW' && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl bg-white p-4 border border-slate-200 border-l-4 border-l-[#172554]">
                <div className="text-[11px] font-bold uppercase text-slate-500 flex justify-between">
                  Today / Last 3 Months Sales <TrendingUp className="h-4 w-4 text-[#172554]" />
                </div>
                <div className="mt-1 text-2xl font-extrabold">{formatLkr(todayRevenueCents)}</div>
                <div className="text-xs text-slate-500 mt-1">3-Month Total: {formatLkr(last3MRevenueCents)} ({last3MSales.length} bills)</div>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 border-l-4 border-l-[#16A34A]">
                <div className="text-[11px] font-bold uppercase text-slate-500">3-Month Gross / Net Profit</div>
                <div className="mt-1 text-2xl font-extrabold text-[#16A34A]">{formatLkr(totalProfitCents)}</div>
                <div className="text-xs text-slate-500 mt-1">After expenses: {formatLkr(totalProfitCents - totalExpensesCents)}</div>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 border-l-4 border-l-[#DB2777]">
                <div className="text-[11px] font-bold uppercase text-slate-500 flex justify-between">
                  Stock Value &amp; Credit Due <Boxes className="h-4 w-4 text-[#DB2777]" />
                </div>
                <div className="mt-1 text-2xl font-extrabold">{formatLkr(stockValueCents)}</div>
                <div className="text-xs text-slate-500 mt-1">Credit Outstanding: {formatLkr(totalOutstandingCreditCents)}</div>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 border-l-4 border-l-[#D97706]">
                <div className="text-[11px] font-bold uppercase text-slate-500 flex justify-between">
                  Low Stock Alerts <AlertTriangle className="h-4 w-4 text-[#D97706]" />
                </div>
                <div className="mt-1 text-2xl font-extrabold text-[#D97706]">{lowStock.length}</div>
                <div className="text-xs text-slate-500 mt-1">{products.length} synced products</div>
              </div>
            </div>

            <div className="rounded-xl bg-white p-4 border border-slate-200">
              <h2 className="text-sm font-bold text-[#172554] mb-2">Shop Terminal &amp; Software Update Status</h2>
              {primaryDevice ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div><span className="text-slate-500">Installed Version</span><div className="font-bold">v{primaryDevice.app_version}</div></div>
                  <div><span className="text-slate-500">Latest Version</span><div className="font-bold">{primaryDevice.latest_version ? `v${primaryDevice.latest_version}` : `v${primaryDevice.app_version}`}</div></div>
                  <div><span className="text-slate-500">Update Status</span><div className="font-bold text-[#172554]">{primaryDevice.update_available ? `${primaryDevice.download_status} / ${primaryDevice.install_status}` : 'UP TO DATE'}</div></div>
                  <div><span className="text-slate-500">Last Update / Error</span><div className="font-bold">{primaryDevice.update_error || (primaryDevice.last_update_at ? new Date(primaryDevice.last_update_at).toLocaleDateString() : 'No errors')}</div></div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Waiting for first shop terminal heartbeat.</p>
              )}
            </div>

            <div className="rounded-xl bg-white p-4 border border-slate-200">
              <h2 className="text-sm font-bold text-[#172554] mb-3">Latest Synchronized Bills</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-200 text-left text-slate-500">
                    <tr>
                      <th className="py-2">Bill No</th>
                      <th className="py-2">Cashier</th>
                      <th className="py-2">Payment</th>
                      <th className="py-2 text-right">Total</th>
                      <th className="py-2 text-right">Credit Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sales.slice(0, 12).map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 font-bold text-[#172554]">{s.bill_number}</td>
                        <td className="py-2">{s.cashier_name}</td>
                        <td className="py-2">{s.payment_method} ({s.payment_status})</td>
                        <td className="py-2 text-right font-bold">{formatLkr(s.grand_total_cents)}</td>
                        <td className="py-2 text-right text-[#DC2626]">{s.outstanding_cents > 0 ? formatLkr(s.outstanding_cents) : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === 'SALES' && (
          <div className="rounded-xl bg-white p-4 border border-slate-200 overflow-x-auto">
            <h2 className="text-sm font-bold text-[#172554] mb-3">Synchronized Sales &amp; Invoices</h2>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-left text-slate-600">
                <tr>
                  <th className="p-2.5">Bill / Invoice</th>
                  <th className="p-2.5">Cashier</th>
                  <th className="p-2.5">Customer</th>
                  <th className="p-2.5 text-right">Discount</th>
                  <th className="p-2.5 text-right">Total</th>
                  <th className="p-2.5 text-right">Credit Due</th>
                  <th className="p-2.5 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td className="p-2.5 font-bold text-[#172554]">{s.bill_number} {s.invoice_number ? `/ ${s.invoice_number}` : ''}</td>
                    <td className="p-2.5">{s.cashier_name}</td>
                    <td className="p-2.5">{s.customer_name || 'Walk-in'}</td>
                    <td className="p-2.5 text-right text-[#DB2777]">{formatLkr(s.total_discount_cents)}</td>
                    <td className="p-2.5 text-right font-bold">{formatLkr(s.grand_total_cents)}</td>
                    <td className="p-2.5 text-right text-[#DC2626]">{s.outstanding_cents > 0 ? formatLkr(s.outstanding_cents) : '-'}</td>
                    <td className="p-2.5 text-right">{new Date(s.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'CREDIT' && (
          <div className="space-y-4">
            <div className="rounded-xl bg-white p-4 border border-slate-200 overflow-x-auto">
              <h2 className="text-sm font-bold text-[#172554] mb-3">Customer Credit Balances</h2>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left">
                  <tr>
                    <th className="p-2.5">Customer</th>
                    <th className="p-2.5">Phone</th>
                    <th className="p-2.5 text-right">Limit</th>
                    <th className="p-2.5 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {customers.filter((c) => c.outstanding_balance_cents > 0).map((c) => (
                    <tr key={c.id}>
                      <td className="p-2.5 font-bold">{c.name}</td>
                      <td className="p-2.5">{c.phone || '-'}</td>
                      <td className="p-2.5 text-right">{formatLkr(c.credit_limit_cents)}</td>
                      <td className="p-2.5 text-right font-bold text-[#DC2626]">{formatLkr(c.outstanding_balance_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-xl bg-white p-4 border border-slate-200 overflow-x-auto">
              <h2 className="text-sm font-bold text-[#172554] mb-3">Recent Credit Repayments</h2>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left">
                  <tr>
                    <th className="p-2.5">Receipt</th>
                    <th className="p-2.5">Customer</th>
                    <th className="p-2.5">Method</th>
                    <th className="p-2.5 text-right">Amount</th>
                    <th className="p-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {creditPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="p-2.5 font-bold text-[#172554]">{p.receipt_number}</td>
                      <td className="p-2.5">{p.customer_name}</td>
                      <td className="p-2.5">{p.method}</td>
                      <td className="p-2.5 text-right font-bold text-[#16A34A]">{formatLkr(p.amount_cents)}</td>
                      <td className="p-2.5 text-right">{new Date(p.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'STOCK' && (
          <div className="rounded-xl bg-white p-4 border border-slate-200 overflow-x-auto">
            <h2 className="text-sm font-bold text-[#172554] mb-3">Synchronized Inventory</h2>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-left text-slate-600">
                <tr>
                  <th className="p-2.5">Product</th>
                  <th className="p-2.5">SKU</th>
                  <th className="p-2.5 text-right">Retail</th>
                  <th className="p-2.5 text-right">Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="p-2.5 font-bold">{p.name}</td>
                    <td className="p-2.5 font-mono">{p.sku}</td>
                    <td className="p-2.5 text-right">{formatLkr(p.retail_price_cents)}</td>
                    <td className={`p-2.5 text-right font-bold ${p.stock_qty <= p.min_stock_level ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                      {p.stock_qty}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'EXPENSES' && (
          <div className="rounded-xl bg-white p-4 border border-slate-200 overflow-x-auto">
            <h2 className="text-sm font-bold text-[#172554] mb-3">Synchronized Expenses</h2>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-left text-slate-600">
                <tr>
                  <th className="p-2.5">Date</th>
                  <th className="p-2.5">Category</th>
                  <th className="p-2.5">Description</th>
                  <th className="p-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="p-2.5">{ex.expense_date}</td>
                    <td className="p-2.5 font-bold">{ex.category}</td>
                    <td className="p-2.5">{ex.description}</td>
                    <td className="p-2.5 text-right font-bold text-[#DC2626]">{formatLkr(ex.amount_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'STAFF' && (
          <div className="rounded-xl bg-white p-4 border border-slate-200 space-y-3">
            <h2 className="text-sm font-bold text-[#172554] flex items-center gap-2">
              <Users className="h-4 w-4 text-[#DB2777]" /> Remote Staff Access Control
            </h2>
            <p className="text-xs text-slate-500">Changes here sync safely to the Shop PC when it connects without affecting local sales.</p>
            <div className="divide-y text-xs">
              {staff.map((st) => (
                <div key={st.id} className="py-3 flex items-center justify-between">
                  <div>
                    <div className="font-bold">{st.full_name} ({st.username})</div>
                    <div className="text-slate-500">{st.role}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleStaffActive(st)}
                    className={`rounded-lg px-3 py-1.5 font-bold text-white ${st.is_active ? 'bg-[#16A34A]' : 'bg-[#DC2626]'}`}
                  >
                    {st.is_active ? 'Active (Click to Disable)' : 'Disabled (Click to Enable)'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'SECURITY' && (
          <div className="rounded-xl bg-white p-5 border border-slate-200 space-y-4 max-w-lg text-xs">
            <h2 className="text-sm font-bold text-[#172554] flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#DB2777]" /> Admin Two-Factor Authentication (2FA TOTP)
            </h2>
            <p className="text-slate-600">Protect remote cloud access with Google Authenticator / Authy.</p>
            {!mfaQr ? (
              <button type="button" onClick={() => void enrollMfa()} className="rounded-lg bg-[#172554] px-4 py-2.5 font-bold text-white">
                Enable / Enroll 2FA Authenticator
              </button>
            ) : (
              <div className="space-y-3">
                <img src={mfaQr} alt="2FA QR Code" className="w-44 h-44 border rounded-lg" />
                <div className="flex gap-2">
                  <input maxLength={6} placeholder="Enter 6-digit code" value={mfaVerifyCode} onChange={(e) => setMfaVerifyCode(e.target.value)} className="flex-1 rounded-lg border border-slate-300 px-3 py-2" />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!mfaFactorId) return;
                      const { data: ch } = await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
                      if (ch) {
                        const { error } = await supabase.auth.mfa.verify({ factorId: mfaFactorId, challengeId: ch.id, code: mfaVerifyCode });
                        setStatusMsg(error ? error.message : '2FA successfully activated!');
                        if (!error) setMfaQr(null);
                      }
                    }}
                    className="rounded-lg bg-[#16A34A] px-4 py-2 font-bold text-white"
                  >
                    Verify
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
