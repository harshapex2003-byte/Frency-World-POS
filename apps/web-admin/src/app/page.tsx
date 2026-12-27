'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { t, type Language } from '@frency/shared';
import {
  Activity,
  BarChart3,
  Boxes,
  ClipboardCheck,
  Cloud,
  CloudOff,
  FolderTree,
  HardDriveDownload,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Printer,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { DocumentModal } from '@/components/DocumentModal';
import { ErpModulesPartA } from '@/components/ErpModulesPartA';
import { ErpModulesPartB } from '@/components/ErpModulesPartB';
import { PrinterSettingsModule, ServicesModule } from '@/components/ErpModulesPartC';
import { WebOverview } from '@/components/WebOverview';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import {
  hasWebPerm,
  type WebAdminProfileRow,
  type WebAuditRow,
  type WebBackupRow,
  type WebCashMovementRow,
  type WebCashShiftRow,
  type WebCategoryRow,
  type WebConflictRow,
  type WebCustomerPaymentRow,
  type WebCustomerRow,
  type WebDeviceRow,
  type WebExpenseRow,
  type WebProductRow,
  type WebRemotePrintJobRow,
  type WebReturnRow,
  type WebSaleRow,
  type WebServiceRow,
  type WebSettingsRow,
  type WebStaffRow,
  type WebStockCountRow,
  type WebStockMovementRow,
  type WebSupplierRow,
} from '@/lib/webTypes';

type AdminTab =
  | 'OVERVIEW'
  | 'OPERATIONS'
  | 'SALES'
  | 'INVENTORY'
  | 'CATEGORIES'
  | 'STOCK_COUNTS'
  | 'SERVICES'
  | 'CUSTOMERS_CREDIT'
  | 'SUPPLIERS'
  | 'EXPENSES'
  | 'REPORTS'
  | 'PRINTER_SETTINGS'
  | 'STAFF'
  | 'SETTINGS';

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
  const [lang, setLang] = useState<Language>('en');
  const [nowText, setNowText] = useState('');

  const [profile, setProfile] = useState<WebAdminProfileRow | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);

  const [devices, setDevices] = useState<WebDeviceRow[]>([]);
  const [sales, setSales] = useState<WebSaleRow[]>([]);
  const [products, setProducts] = useState<WebProductRow[]>([]);
  const [categories, setCategories] = useState<WebCategoryRow[]>([]);
  const [customers, setCustomers] = useState<WebCustomerRow[]>([]);
  const [creditPayments, setCreditPayments] = useState<WebCustomerPaymentRow[]>([]);
  const [suppliers, setSuppliers] = useState<WebSupplierRow[]>([]);
  const [services, setServices] = useState<WebServiceRow[]>([]);
  const [cashShifts, setCashShifts] = useState<WebCashShiftRow[]>([]);
  const [cashMovements, setCashMovements] = useState<WebCashMovementRow[]>([]);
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

  useEffect(() => {
    const tick = () => {
      setNowText(
        new Date().toLocaleString('en-GB', {
          timeZone: 'Asia/Colombo',
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      );
    };
    tick();
    const id = setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);

  const fetchAll = useCallback(async () => {
    if (!supabase) return;
    setSyncing(true);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes.user) {
        router.push('/login');
        return;
      }

      const { data: profData, error: profErr } = await supabase
        .from('admin_profiles')
        .select('*')
        .eq('id', userRes.user.id)
        .maybeSingle();

      const activeProf = (profData as WebAdminProfileRow | null) ?? null;
      if (profErr || !activeProf || !activeProf.is_active) {
        setProfile(null);
        setUnauthorized(true);
        return;
      }
      setProfile(activeProf);
      setUnauthorized(false);

      const [
        devRes, salRes, prodRes, catRes, custRes, cpayRes, supRes, expRes, stfRes, setRes, movRes, scRes, retRes, pjRes, bakRes, confRes, audRes,
        srvRes, shRes, cmRes,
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
        supabase.from('services_sync').select('*').order('category', { ascending: true }),
        supabase.from('cash_shifts_sync').select('*').order('opened_at', { ascending: false }).limit(50),
        supabase.from('cash_movements_sync').select('*').order('created_at', { ascending: false }).limit(100),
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
      setServices(!srvRes.error ? ((srvRes.data as WebServiceRow[]) || []) : []);
      setCashShifts(!shRes.error ? ((shRes.data as WebCashShiftRow[]) || []) : []);
      setCashMovements(!cmRes.error ? ((cmRes.data as WebCashMovementRow[]) || []) : []);
      const failed = [salRes, prodRes, catRes, custRes, movRes, setRes].find((x) => x.error);
      if (failed?.error) throw new Error(failed.error.message);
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

    // One sale touches several tables: wait for the burst to end and load once
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = false;
    const trigger = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void fetchAll(), 400);
    };
    // The shop PC reports every 15 seconds, so refresh only its own row
    const heartbeat = async () => {
      const { data } = await supabase.from('shop_devices').select('*').order('last_seen_at', { ascending: false });
      if (data) setDevices(data as WebDeviceRow[]);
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
      .channel('frency-erp-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_devices' }, () => void heartbeat())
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_shifts_sync' }, trigger)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_movements_sync' }, trigger)
      .subscribe((st) => {
        const joined = st === 'SUBSCRIBED';
        if (joined && !live) trigger(); // Changes made before the channel opened are not replayed
        live = joined;
        setRealtimeLive(joined);
      });

    return () => {
      window.removeEventListener('online', onOn);
      window.removeEventListener('offline', onOff);
      clearTimeout(timer);
      clearInterval(fallback);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', trigger);
      void supabase.removeChannel(channel);
    };
  }, [supabase, fetchAll]);

  if (!supabase) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center bg-[#F8FAFC]">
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
    return <div className="min-h-screen flex items-center justify-center text-sm font-bold text-[#172554]">Loading Frency World Smart POS &amp; ERP...</div>;
  }

  if (unauthorized || !profile) {
    return (
      <div className="min-h-screen bg-[#172554] flex items-center justify-center p-4">
        <div className="max-w-md rounded-2xl bg-white p-7 text-center shadow-2xl border-t-4 border-[#DC2626] space-y-3">
          <ShieldAlert className="mx-auto h-10 w-10 text-[#DC2626]" />
          <h1 className="text-lg font-extrabold text-[#172554]">Unauthorized Access</h1>
          <p className="text-xs text-slate-600">
            Your Supabase account does not have an active Frency World role authorization in <code>admin_profiles</code>.
          </p>
          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              router.push('/login');
            }}
            className="rounded-xl bg-[#DB2777] px-5 py-2.5 text-xs font-bold text-white"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab | 'POS_ROUTE'; label: string; labelSi: string; icon: React.ReactNode; visible: boolean }> = [
    { id: 'OVERVIEW', label: 'Admin Dashboard', labelSi: 'පරිපාලක පුවරුව', icon: <LayoutDashboard className="h-4 w-4" />, visible: profile.role === 'SUPER_ADMIN' || hasWebPerm(profile, 'reports.view') },
    { id: 'OPERATIONS', label: 'Operations & Sync', labelSi: 'මෙහෙයුම් සහ සමමුහුර්ත', icon: <Activity className="h-4 w-4" />, visible: profile.role === 'SUPER_ADMIN' || profile.role === 'SUPERVISOR' || hasWebPerm(profile, 'backup.manage') || hasWebPerm(profile, 'audit.view') },
    { id: 'POS_ROUTE', label: 'Cashier POS', labelSi: 'මුදල් අයකැමි POS', icon: <ShoppingCart className="h-4 w-4" />, visible: hasWebPerm(profile, 'pos.sell') },
    { id: 'SALES', label: 'Sales & Invoices', labelSi: 'විකිණුම් සහ ඉන්වොයිසි', icon: <History className="h-4 w-4" />, visible: hasWebPerm(profile, 'pos.history.view') },
    { id: 'INVENTORY', label: 'Inventory & Labels', labelSi: 'තොග සහ ලේබල්', icon: <Boxes className="h-4 w-4" />, visible: hasWebPerm(profile, 'inventory.view') },
    { id: 'CATEGORIES', label: 'Categories', labelSi: 'ප්‍රවර්ග', icon: <FolderTree className="h-4 w-4" />, visible: hasWebPerm(profile, 'inventory.manage') },
    { id: 'STOCK_COUNTS', label: 'Stock Counting', labelSi: 'තොග ගණන් කිරීම', icon: <ClipboardCheck className="h-4 w-4" />, visible: hasWebPerm(profile, 'inventory.stock_count') },
    { id: 'SERVICES', label: 'Printing Services', labelSi: 'මුද්‍රණ සේවා', icon: <PackageCheck className="h-4 w-4" />, visible: hasWebPerm(profile, 'services.manage') },
    { id: 'CUSTOMERS_CREDIT', label: 'Customers & Credit', labelSi: 'පාරිභෝගික සහ ණය', icon: <Users className="h-4 w-4" />, visible: hasWebPerm(profile, 'customers.manage') },
    { id: 'SUPPLIERS', label: 'Suppliers', labelSi: 'සැපයුම්කරුවන්', icon: <Truck className="h-4 w-4" />, visible: hasWebPerm(profile, 'suppliers.manage') },
    { id: 'EXPENSES', label: 'Cash & Expenses', labelSi: 'මුදල් ලාච්චු සහ වියදම්', icon: <Wallet className="h-4 w-4" />, visible: hasWebPerm(profile, 'cash.shift') || hasWebPerm(profile, 'cash.expenses') },
    { id: 'REPORTS', label: 'Reports & Export', labelSi: 'වාර්තා සහ විශ්ලේෂණ', icon: <BarChart3 className="h-4 w-4" />, visible: hasWebPerm(profile, 'reports.view') },
    { id: 'PRINTER_SETTINGS', label: 'Hardware & Printers', labelSi: 'මුද්‍රණ යන්ත්‍ර සැකසුම්', icon: <Printer className="h-4 w-4" />, visible: hasWebPerm(profile, 'settings.manage') || profile.role === 'SUPERVISOR' },
    { id: 'STAFF', label: 'Staff & Permissions', labelSi: 'කාර්ය මණ්ඩල අවසර', icon: <Wrench className="h-4 w-4" />, visible: hasWebPerm(profile, 'users.manage') },
    { id: 'SETTINGS', label: 'Business & Sync', labelSi: 'ව්‍යාපාර සහ සමමුහුර්ත', icon: <Settings className="h-4 w-4" />, visible: hasWebPerm(profile, 'settings.manage') },
  ];
  const visibleNav = navItems.filter((n) => n.visible);
  const fallbackTab = visibleNav.find((n) => n.id !== 'POS_ROUTE')?.id as AdminTab | undefined;
  const activeTab: AdminTab = visibleNav.some((n) => n.id === tab) ? tab : fallbackTab || 'SALES';

  const primaryDevice = devices[0];
  const lastSeenMs = primaryDevice?.last_seen_at ? new Date(primaryDevice.last_seen_at).getTime() : 0;
  const shopPcOnline = Boolean(primaryDevice?.is_online && Date.now() - lastSeenMs < 3 * 60 * 1000);
  const openConflicts = conflicts.filter((c) => c.resolution_status === 'OPEN').length + Number(primaryDevice?.conflict_count || 0);
  const pendingShopCount = Number(primaryDevice?.pending_sync_count || 0);
  const canSeeConfidentialProfit = profile.role === 'SUPER_ADMIN' || hasWebPerm(profile, 'reports.view');

  return (
    <div className="flex h-screen flex-col bg-[#F8FAFC] overflow-hidden">
      {/* Unified Desktop Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-[#172554] px-3 sm:px-4 text-white">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden rounded-lg bg-white/10 p-2 min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <img
            src={settings?.logo_data_url || '/frency-logo.png'}
            alt={settings?.business_name || 'Frency World'}
            className="h-9 w-9 rounded-lg object-cover bg-black border border-white/15 shadow-sm shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight truncate">{settings?.business_name || 'Frency World'}</div>
            <div className="text-[11px] text-slate-300 truncate">
              {profile.full_name} ({profile.role.replace('_', ' ')}) · {settings?.counter_number || 'Counter 1'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="hidden xl:inline text-slate-200 font-medium">{nowText}</span>

          <span
            className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${
              shopPcOnline ? 'bg-[#16A34A]/20 text-emerald-200' : 'bg-amber-500/20 text-amber-200'
            }`}
          >
            {shopPcOnline ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
            {shopPcOnline ? t(lang, 'online') : 'Shop Offline'}
          </span>

          <button
            type="button"
            onClick={() => void fetchAll()}
            title={lastFetchedAt ? `Last synced: ${new Date(lastFetchedAt).toLocaleString()}` : 'Refresh sync'}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${
              syncErr || !browserOnline
                ? 'bg-[#DC2626] text-white'
                : openConflicts > 0
                ? 'bg-amber-500 text-white'
                : syncing
                ? 'bg-blue-500/80 text-white'
                : pendingShopCount > 0
                ? 'bg-amber-500/30 text-amber-100'
                : realtimeLive
                ? 'bg-[#16A34A]/30 text-emerald-100'
                : 'bg-white/15 text-slate-100'
            }`}
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">
              {openConflicts > 0
                ? `${openConflicts} Conflict(s)`
                : syncing
                ? 'Syncing...'
                : pendingShopCount > 0
                ? `${pendingShopCount} Pending`
                : realtimeLive
                ? 'Synced (Live)'
                : t(lang, 'synced')}
            </span>
          </button>

          <div className="flex rounded-lg bg-white/10 p-0.5">
            {(['en', 'si'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`px-2 py-1 rounded-md text-xs font-bold ${lang === l ? 'bg-[#DB2777] text-white' : 'text-slate-200 hover:text-white'}`}
              >
                {l === 'en' ? 'EN' : 'සිං'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              router.push('/login');
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] hover:bg-[#be185d] px-2.5 py-1.5 font-semibold"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t(lang, 'logout')}</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Desktop Sidebar & Mobile Drawer matching Desktop AppShell */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-14 left-0 z-40 flex' : 'hidden lg:flex'
          } w-56 shrink-0 border-r border-slate-200 bg-white overflow-y-auto p-2.5 flex-col gap-1 shadow-lg lg:shadow-none`}
        >
          {visibleNav.map((item) => {
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (item.id === 'POS_ROUTE') {
                    router.push('/pos');
                  } else {
                    setTab(item.id);
                  }
                }}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition-colors min-h-[40px] ${
                  active ? 'bg-[#172554] text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className={active ? 'text-[#DB2777]' : 'text-slate-500'}>{item.icon}</span>
                <span className="truncate">{lang === 'si' ? item.labelSi : item.label}</span>
              </button>
            );
          })}
          <div className="mt-auto pt-4 px-2 text-[11px] text-slate-400 border-t border-slate-100 flex items-center gap-1">
            <HardDriveDownload className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Harsh Apex Digital Solutions</span>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 overflow-y-auto p-4 space-y-4">
          <div
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border ${
              shopPcOnline ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {shopPcOnline ? <Cloud className="h-4 w-4 text-[#16A34A]" /> : <CloudOff className="h-4 w-4 text-[#D97706]" />}
              <span>
                {shopPcOnline
                  ? `Shop PC Online (${primaryDevice?.name} · v${primaryDevice?.app_version}) — Live bidirectional sync active`
                  : 'Shop PC Offline / Switched Off — Web edits saved safely in Supabase and sync back on reconnect'}
              </span>
            </div>
            <span className="text-[11px]">
              Last Shop Seen: {primaryDevice?.last_seen_at ? new Date(primaryDevice.last_seen_at).toLocaleString() : 'Never'}
            </span>
          </div>

          {statusMsg && (
            <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-xs font-semibold text-[#172554] flex justify-between items-center">
              <span>{statusMsg}</span>
              <button type="button" onClick={() => setStatusMsg('')} className="font-bold">Dismiss</button>
            </div>
          )}

          {activeTab === 'OVERVIEW' && (
            <WebOverview
              lang={lang}
              sales={sales}
              products={products}
              customers={customers}
              expenses={expenses}
              devices={devices}
              openConflicts={openConflicts}
              pendingShopCount={pendingShopCount}
              shopPcOnline={shopPcOnline}
              canSeeConfidentialProfit={canSeeConfidentialProfit}
              onNavigate={(nextTab) => setTab(nextTab as AdminTab)}
              onOpenPos={() => router.push('/pos')}
              onOpenSaleDoc={(s) => setDocSale(s)}
            />
          )}

          {(activeTab === 'INVENTORY' || activeTab === 'CATEGORIES' || activeTab === 'STOCK_COUNTS' || activeTab === 'SALES') && (
            <ErpModulesPartA
              section={activeTab}
              supabase={supabase}
              products={products}
              categories={categories}
              suppliers={suppliers}
              sales={sales}
              movements={movements}
              stockCounts={stockCounts}
              returnsList={returnsList}
              shopOnline={shopPcOnline}
              businessName={settings?.business_name || 'Frency World'}
              canManageProducts={hasWebPerm(profile, 'inventory.manage')}
              canAdjustStock={hasWebPerm(profile, 'inventory.adjust')}
              canPrintLabels={hasWebPerm(profile, 'inventory.labels')}
              canProcessReturn={hasWebPerm(profile, 'pos.return.process')}
              onRefresh={fetchAll}
              onOpenSaleDoc={(s) => setDocSale(s)}
              onStatus={setStatusMsg}
            />
          )}

          {(activeTab === 'CUSTOMERS_CREDIT' ||
            activeTab === 'SUPPLIERS' ||
            activeTab === 'EXPENSES' ||
            activeTab === 'REPORTS' ||
            activeTab === 'STAFF' ||
            activeTab === 'SETTINGS' ||
            activeTab === 'OPERATIONS') && (
            <ErpModulesPartB
              section={activeTab}
              supabase={supabase}
              customers={customers}
              creditPayments={creditPayments}
              suppliers={suppliers}
              expenses={expenses}
              cashShifts={cashShifts}
              cashMovements={cashMovements}
              hideConfidentialProfit={!canSeeConfidentialProfit}
              currentUserLabel={profile.full_name || profile.email}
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

          {activeTab === 'SERVICES' && (
            <ServicesModule
              supabase={supabase}
              services={services}
              products={products}
              canManage={hasWebPerm(profile, 'services.manage')}
              onRefresh={fetchAll}
              onStatus={setStatusMsg}
            />
          )}

          {activeTab === 'PRINTER_SETTINGS' && (
            <PrinterSettingsModule
              supabase={supabase}
              settings={settings}
              onRefresh={fetchAll}
              onStatus={setStatusMsg}
            />
          )}
        </main>
      </div>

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
