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
  Menu,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DocumentModal } from '@/components/DocumentModal';
import { ErpModulesPartA } from '@/components/ErpModulesPartA';
import { ErpModulesPartB } from '@/components/ErpModulesPartB';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import type {
  WebAuditRow,
  WebBackupRow,
  WebCategoryRow,
  WebConflictRow,
  WebCustomerPaymentRow,
  WebCustomerRow,
  WebDeviceRow,
  WebExpenseRow,
  WebProductRow,
  WebRemotePrintJobRow,
  WebReturnRow,
  WebSaleRow,
  WebSettingsRow,
  WebStaffRow,
  WebStockCountRow,
  WebStockMovementRow,
  WebSupplierRow,
} from '@/lib/webTypes';

type AdminTab =
  | 'OVERVIEW'
  | 'SALES'
  | 'INVENTORY'
  | 'CATEGORIES'
  | 'STOCK_COUNTS'
  | 'CUSTOMERS_CREDIT'
  | 'SUPPLIERS'
  | 'EXPENSES'
  | 'REPORTS'
  | 'STAFF'
  | 'SETTINGS'
  | 'OPERATIONS';

const NAV_TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'OVERVIEW', label: 'Overview' },
  { id: 'SALES', label: 'Sales & Returns' },
  { id: 'INVENTORY', label: 'Products & Stock' },
  { id: 'CATEGORIES', label: 'Categories' },
  { id: 'STOCK_COUNTS', label: 'Stock Counts' },
  { id: 'CUSTOMERS_CREDIT', label: 'Customers & Credit' },
  { id: 'SUPPLIERS', label: 'Suppliers' },
  { id: 'EXPENSES', label: 'Expenses' },
  { id: 'REPORTS', label: 'Reports & Export' },
  { id: 'STAFF', label: 'Staff & RBAC' },
  { id: 'SETTINGS', label: 'Settings & Templates' },
  { id: 'OPERATIONS', label: 'Print Queue, Sync & 2FA' },
];

export default function RemoteAdminDashboardPage() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(true);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>('OVERVIEW');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [devices, setDevices] = useState<WebDeviceRow[]>([]);
  const [sales, setSales] = useState<WebSaleRow[]>([]);
  const [products, setProducts] = useState<WebProductRow[]>([]);
  const [categories, setCategories] = useState<WebCategoryRow[]>([]);
  const [customers, setCustomers] = useState<WebCustomerRow[]>([]);
  const [creditPayments, setCreditPayments] = useState<WebCustomerPaymentRow[]>([]);
  const [suppliers, setSuppliers] = useState<WebSupplierRow[]>([]);
  const [expenses, setExpenses] = useState<WebExpenseRow[]>([]);
  const [staff, setStaff] = useState<WebStaffRow[]>([]);
  const [settings, setSettings] = useState<WebSettingsRow | null>(null);
  const [movements, setMovements] = useState<WebStockMovementRow[]>([]);
  const [stockCounts, setStockCounts] = useState<WebStockCountRow[]>([]);
  const [returnsList, setReturnsList] = useState<WebReturnRow[]>([]);
  const [printJobs, setPrintJobs] = useState<WebRemotePrintJobRow[]>([]);
  const [backups, setBackups] = useState<WebBackupRow[]>([]);
  const [conflicts, setConflicts] = useState<WebConflictRow[]>([]);
  const [audits, setAudits] = useState<WebAuditRow[]>([]);

  const [statusMsg, setStatusMsg] = useState('');
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const [docSale, setDocSale] = useState<WebSaleRow | null>(null);
  const [docPay, setDocPay] = useState<WebCustomerPaymentRow | null>(null);

  const fetchAll = useCallback(async () => {
    if (!supabase) return;
    setSyncing(true);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes.user) {
        router.push('/login');
        return;
      }

      const [
        devRes, salRes, prodRes, catRes, custRes, cpayRes, supRes, expRes, stfRes, setRes, movRes, scRes, retRes, pjRes, bakRes, confRes, audRes,
      ] = await Promise.all([
        supabase.from('shop_devices').select('*').order('last_seen_at', { ascending: false }),
        supabase.from('sales_sync').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('products_sync').select('*').order('name', { ascending: true }),
        supabase.from('categories_sync').select('*').order('display_order', { ascending: true }),
        supabase.from('customers_sync').select('*').order('name', { ascending: true }),
        supabase.from('customer_payments_sync').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('suppliers_sync').select('*').order('name', { ascending: true }),
        supabase.from('expenses_sync').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('staff_accounts_sync').select('*').order('username', { ascending: true }),
        supabase.from('business_settings_sync').select('*').eq('id', 'default').maybeSingle(),
        supabase.from('stock_movements_sync').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('stock_counts_sync').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('returns_sync').select('*').order('created_at', { ascending: false }).limit(100),
        supabase.from('remote_print_jobs').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('backup_records_sync').select('*').order('created_at', { ascending: false }).limit(30),
        supabase.from('sync_conflicts_sync').select('*').order('detected_at', { ascending: false }).limit(50),
        supabase.from('audit_logs_sync').select('*').order('created_at', { ascending: false }).limit(100),
      ]);

      setDevices((devRes.data as WebDeviceRow[]) || []);
      setSales((salRes.data as WebSaleRow[]) || []);
      setProducts((prodRes.data as WebProductRow[]) || []);
      setCategories((catRes.data as WebCategoryRow[]) || []);
      setCustomers((custRes.data as WebCustomerRow[]) || []);
      setCreditPayments((cpayRes.data as WebCustomerPaymentRow[]) || []);
      setSuppliers((supRes.data as WebSupplierRow[]) || []);
      setExpenses((expRes.data as WebExpenseRow[]) || []);
      setStaff((stfRes.data as WebStaffRow[]) || []);
      setSettings((setRes.data as WebSettingsRow) || null);
      setMovements((movRes.data as WebStockMovementRow[]) || []);
      setStockCounts((scRes.data as WebStockCountRow[]) || []);
      setReturnsList((retRes.data as WebReturnRow[]) || []);
      setPrintJobs((pjRes.data as WebRemotePrintJobRow[]) || []);
      setBackups((bakRes.data as WebBackupRow[]) || []);
      setConflicts((confRes.data as WebConflictRow[]) || []);
      setAudits((audRes.data as WebAuditRow[]) || []);
      setLastFetchedAt(new Date().toISOString());
      setSyncErr(null);
    } catch (err) {
      setSyncErr(err instanceof Error ? err.message : 'Sync fetch failed');
    } finally {
      setSyncing(false);
      setLoading(false);
    }
  }, [supabase, router]);

  useEffect(() => {
    setBrowserOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const onOn = () => setBrowserOnline(true);
    const onOff = () => setBrowserOnline(false);
    window.addEventListener('online', onOn);
    window.addEventListener('offline', onOff);

    void fetchAll();
    if (!supabase) return;

    const trigger = () => void fetchAll();
    const channel = supabase
      .channel('frency-erp-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_devices' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_payments_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'suppliers_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_accounts_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_counts_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'returns_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'remote_print_jobs' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sync_conflicts_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'business_settings_sync' }, trigger)
      .subscribe((st) => setRealtimeLive(st === 'SUBSCRIBED'));

    return () => {
      window.removeEventListener('online', onOn);
      window.removeEventListener('offline', onOff);
      void supabase.removeChannel(channel);
    };
  }, [supabase, fetchAll]);

  if (!supabase) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-2xl bg-white p-6 shadow border border-slate-200">
          <h1 className="text-lg font-extrabold text-[#172554]">Supabase Not Configured</h1>
          <p className="text-xs text-slate-600 mt-2">
            Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in environment variables.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm font-bold text-[#172554]">Loading Frency World Cloud ERP...</div>;
  }

  const primaryDevice = devices[0];
  const lastSeenMs = primaryDevice?.last_seen_at ? new Date(primaryDevice.last_seen_at).getTime() : 0;
  const shopPcOnline = Boolean(primaryDevice?.is_online && Date.now() - lastSeenMs < 3 * 60 * 1000);
  const openConflicts = conflicts.filter((c) => c.resolution_status === 'OPEN').length + Number(primaryDevice?.conflict_count || 0);
  const pendingShopCount = Number(primaryDevice?.pending_sync_count || 0);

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

  const monthlyMap = new Map<string, { month: string; Sales: number; Profit: number }>();
  for (const s of last3MSales) {
    const m = s.created_at.slice(0, 7);
    const cur = monthlyMap.get(m) || { month: m, Sales: 0, Profit: 0 };
    cur.Sales += Math.round(Number(s.grand_total_cents) / 100);
    cur.Profit += Math.round(Number(s.gross_profit_cents) / 100);
    monthlyMap.set(m, cur);
  }
  const chartData = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-[#172554] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden rounded-lg bg-white/10 p-2"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="h-9 w-9 rounded-lg bg-white text-[#172554] font-extrabold flex items-center justify-center border-b-4 border-[#DB2777]">
            FW
          </div>
          <div>
            <h1 className="text-sm sm:text-base font-extrabold leading-tight">Frency World — Full Cloud POS &amp; ERP</h1>
            <p className="text-[11px] text-slate-300">Harsh Apex Digital Solutions · V9.0</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-bold ${
              !browserOnline || syncErr
                ? 'bg-[#DC2626] text-white'
                : openConflicts > 0
                ? 'bg-amber-500 text-white'
                : syncing
                ? 'bg-blue-500 text-white'
                : realtimeLive
                ? 'bg-[#16A34A]/30 text-emerald-100'
                : 'bg-white/15 text-slate-100'
            }`}
          >
            {syncErr || !browserOnline
              ? 'Sync Offline / Error'
              : openConflicts > 0
              ? `${openConflicts} Conflict(s)`
              : syncing
              ? 'Syncing...'
              : pendingShopCount > 0
              ? `${pendingShopCount} Shop Pending`
              : realtimeLive
              ? 'Synced (Realtime Live)'
              : 'All Changes Synced'}
          </span>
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
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Refresh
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
        className={`px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border-b ${
          shopPcOnline ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2">
          {shopPcOnline ? <Cloud className="h-4 w-4 text-[#16A34A]" /> : <CloudOff className="h-4 w-4 text-[#D97706]" />}
          <span>
            {shopPcOnline
              ? `Shop PC Online (${primaryDevice?.name} · v${primaryDevice?.app_version}) — Bidirectional sync active`
              : 'Shop PC Offline / Switched Off — Web changes saved safely to cloud and will sync on reconnect'}
          </span>
        </div>
        <span>
          Last Shop Seen: {primaryDevice?.last_seen_at ? new Date(primaryDevice.last_seen_at).toLocaleString() : 'Never'} ·
          Last Cloud Sync: {lastFetchedAt ? new Date(lastFetchedAt).toLocaleTimeString() : '-'}
        </span>
      </div>

      {/* Responsive Desktop Tabs + Mobile Drawer */}
      <nav className={`${mobileMenuOpen ? 'flex' : 'hidden lg:flex'} flex-wrap bg-white border-b border-slate-200 px-3 py-2 gap-1.5 text-xs font-bold`}>
        {NAV_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setMobileMenuOpen(false);
            }}
            className={`shrink-0 rounded-lg px-3 py-2 ${tab === t.id ? 'bg-[#172554] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="flex-1 p-4 max-w-7xl w-full mx-auto space-y-4">
        {statusMsg && (
          <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-xs font-semibold text-[#172554] flex justify-between">
            <span>{statusMsg}</span>
            <button type="button" onClick={() => setStatusMsg('')} className="font-bold">Dismiss</button>
          </div>
        )}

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
                <div className="text-xs text-slate-500 mt-1">Net after expenses: {formatLkr(totalProfitCents - totalExpensesCents)}</div>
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
                  Low Stock &amp; Conflicts <AlertTriangle className="h-4 w-4 text-[#D97706]" />
                </div>
                <div className="mt-1 text-2xl font-extrabold text-[#D97706]">{lowStock.length}</div>
                <div className="text-xs text-slate-500 mt-1">{products.length} products · {openConflicts} sync conflicts</div>
              </div>
            </div>

            {chartData.length > 0 && (
              <div className="rounded-xl bg-white p-4 border border-slate-200">
                <h2 className="text-sm font-bold text-[#172554] mb-3">Last 3 Months Sales &amp; Gross Profit</h2>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="Sales" fill="#172554" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Profit" fill="#16A34A" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className="rounded-xl bg-white p-4 border border-slate-200">
              <h2 className="text-sm font-bold text-[#172554] mb-2">Shop Terminal, Software Updates &amp; Quick ERP Actions</h2>
              {primaryDevice ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div><span className="text-slate-500">Installed Version</span><div className="font-bold">v{primaryDevice.app_version}</div></div>
                  <div><span className="text-slate-500">Latest Version</span><div className="font-bold">{primaryDevice.latest_version ? `v${primaryDevice.latest_version}` : `v${primaryDevice.app_version}`}</div></div>
                  <div><span className="text-slate-500">Update Status</span><div className="font-bold">{primaryDevice.update_available ? `${primaryDevice.download_status} / ${primaryDevice.install_status}` : 'UP TO DATE'}</div></div>
                  <div><span className="text-slate-500">Last Backup</span><div className="font-bold">{primaryDevice.last_backup_at ? new Date(primaryDevice.last_backup_at).toLocaleString() : 'None synced'}</div></div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Waiting for first shop terminal heartbeat.</p>
              )}
            </div>
          </>
        )}

        {(tab === 'INVENTORY' || tab === 'CATEGORIES' || tab === 'STOCK_COUNTS' || tab === 'SALES') && (
          <ErpModulesPartA
            section={tab}
            supabase={supabase}
            products={products}
            categories={categories}
            suppliers={suppliers}
            sales={sales}
            movements={movements}
            stockCounts={stockCounts}
            returnsList={returnsList}
            shopOnline={shopPcOnline}
            onRefresh={fetchAll}
            onOpenSaleDoc={(s) => setDocSale(s)}
            onStatus={setStatusMsg}
          />
        )}

        {(tab === 'CUSTOMERS_CREDIT' || tab === 'SUPPLIERS' || tab === 'EXPENSES' || tab === 'REPORTS' || tab === 'STAFF' || tab === 'SETTINGS' || tab === 'OPERATIONS') && (
          <ErpModulesPartB
            section={tab}
            supabase={supabase}
            customers={customers}
            creditPayments={creditPayments}
            suppliers={suppliers}
            expenses={expenses}
            sales={sales}
            products={products}
            categories={categories}
            movements={movements}
            returnsList={returnsList}
            staff={staff}
            settings={settings}
            devices={devices}
            printJobs={printJobs}
            backups={backups}
            conflicts={conflicts}
            audits={audits}
            onRefresh={fetchAll}
            onOpenPaymentDoc={(p) => setDocPay(p)}
            onStatus={setStatusMsg}
          />
        )}
      </main>

      {(docSale || docPay) && (
        <DocumentModal
          supabase={supabase}
          settings={settings}
          sale={docSale}
          payment={docPay}
          shopOnline={shopPcOnline}
          onClose={() => {
            setDocSale(null);
            setDocPay(null);
          }}
          onStatus={setStatusMsg}
        />
      )}
    </div>
  );
}
