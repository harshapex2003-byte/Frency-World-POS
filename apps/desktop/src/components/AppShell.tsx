import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Boxes,
  ClipboardCheck,
  Cloud,
  CloudOff,
  HardDriveDownload,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  PackageCheck,
  Printer,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useApp, type NavRoute } from '../context/AppContext';
import type { UpdateStateDto } from '../types/ipc';
import { FrencyLogo } from './UiPrimitives';

interface NavItem {
  id: NavRoute;
  label: string;
  icon: React.ReactNode;
  visible: boolean;
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    session,
    settings,
    language,
    setLanguage,
    activeRoute,
    setActiveRoute,
    isLocked,
    setIsLocked,
    isOnline,
    syncStatus,
    logout,
    can,
    notify,
  } = useApp();

  const [nowText, setNowText] = useState('');
  const [unlockPin, setUnlockPin] = useState('');
  const [updateState, setUpdateState] = useState<UpdateStateDto | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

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

  useEffect(() => {
    if (!session?.token) return;
    void window.frencyApi.updates.getState(session.token).then(setUpdateState).catch(() => undefined);
    const unsub = window.frencyApi.updates.onStateChanged((st) => setUpdateState(st));
    return unsub;
  }, [session?.token]);

  if (!session) return <>{children}</>;

  const cloudDisconnected = Boolean(syncStatus?.enabled && !syncStatus.cloudAuthenticated);

  const role = session.user.role;
  const rawNavItems: NavItem[] = [
    { id: 'admin_dashboard', label: 'Admin Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, visible: role === 'SUPER_ADMIN' },
    { id: 'supervisor_dashboard', label: 'Operations', icon: <LayoutDashboard className="h-4 w-4" />, visible: role === 'SUPERVISOR' || role === 'SUPER_ADMIN' },
    { id: 'pos', label: 'Cashier POS', icon: <ShoppingCart className="h-4 w-4" />, visible: can('pos.sell') },
    { id: 'sales_history', label: 'Sales & Invoices', icon: <History className="h-4 w-4" />, visible: can('pos.history.view') },
    { id: 'inventory', label: 'Inventory & Labels', icon: <Boxes className="h-4 w-4" />, visible: can('inventory.view') },
    { id: 'stock_count', label: 'Stock Counting', icon: <ClipboardCheck className="h-4 w-4" />, visible: can('inventory.stock_count') },
    { id: 'services', label: 'Printing Services', icon: <PackageCheck className="h-4 w-4" />, visible: can('services.manage') },
    { id: 'customers_suppliers', label: 'Customers & Suppliers', icon: <Users className="h-4 w-4" />, visible: can('customers.manage') || can('suppliers.manage') },
    { id: 'cash_expenses', label: 'Cash & Expenses', icon: <Wallet className="h-4 w-4" />, visible: can('cash.shift') || can('cash.expenses') },
    { id: 'reports', label: 'Reports', icon: <BarChart3 className="h-4 w-4" />, visible: can('reports.view') },
    { id: 'hardware', label: 'Hardware & Printers', icon: <Printer className="h-4 w-4" />, visible: can('settings.manage') || role === 'SUPERVISOR' },
    { id: 'backups', label: 'Backups & Recovery', icon: <HardDriveDownload className="h-4 w-4" />, visible: can('backup.manage') },
    { id: 'users', label: 'Staff & Permissions', icon: <Wrench className="h-4 w-4" />, visible: can('users.manage') },
    { id: 'settings', label: 'Business & Sync', icon: <Settings className="h-4 w-4" />, visible: can('settings.manage') },
  ];
  const navItems = rawNavItems.filter((n) => n.visible);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await window.frencyApi.auth.loginByPin(unlockPin);
      setUnlockPin('');
      setIsLocked(false);
    } catch {
      notify('error', 'Incorrect PIN');
    }
  };

  return (
    <div className="flex h-screen flex-col bg-[#F8FAFC] overflow-hidden">
      {/* Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-[#172554] px-4 text-white">
        <div className="flex items-center gap-3">
          <FrencyLogo logoUrl={settings?.logoDataUrl} size="sm" />
          <div>
            <div className="text-sm font-bold leading-tight">{settings?.businessName || 'Frency World'}</div>
            <div className="text-[11px] text-slate-300">
              {session.user.fullName} ({session.user.role.replace('_', ' ')}) · {settings?.counterNumber || 'Counter 1'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="hidden md:inline text-slate-200 font-medium">{nowText}</span>

          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${
              isOnline ? 'bg-[#16A34A]/20 text-emerald-200' : 'bg-amber-500/20 text-amber-200'
            }`}
          >
            {isOnline ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>

          {syncStatus?.enabled && (
            <button
              type="button"
              onClick={() => {
                if (!cloudDisconnected) void window.frencyApi.sync.syncNow(session.token);
                else if (can('settings.manage')) setActiveRoute('settings');
              }}
              className={`rounded-full px-2.5 py-1 font-semibold ${
                cloudDisconnected || syncStatus.conflictCount > 0
                  ? 'bg-[#DC2626] text-white'
                  : syncStatus.failedCount > 0 || syncStatus.lastError
                  ? 'bg-amber-500 text-white'
                  : syncStatus.isSyncing
                  ? 'bg-blue-500/80 text-white'
                  : syncStatus.pendingCount > 0
                  ? 'bg-amber-500/30 text-amber-100'
                  : 'bg-[#16A34A]/30 text-emerald-100'
              }`}
              title={
                syncStatus.lastError
                  ? `Sync Error: ${syncStatus.lastError}`
                  : syncStatus.lastSyncAt
                  ? `Last synced: ${new Date(syncStatus.lastSyncAt).toLocaleString()}`
                  : 'Click to sync now'
              }
            >
              {cloudDisconnected
                ? language === 'si' ? 'Web Admin සම්බන්ධ නැත' : 'Web Admin not connected'
                : syncStatus.conflictCount > 0
                ? `${syncStatus.conflictCount} Conflict(s)`
                : syncStatus.isSyncing
                ? 'Syncing...'
                : syncStatus.failedCount > 0
                ? `${syncStatus.failedCount} Sync Failed`
                : syncStatus.pendingCount > 0
                ? `${syncStatus.pendingCount} Pending`
                : syncStatus.realtimeConnected
                ? 'Synced (Live)'
                : 'All Changes Synced'}
            </button>
          )}

          <div className="flex rounded-lg bg-white/10 p-0.5">
            {(['en', 'si'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLanguage(l)}
                className={`px-2 py-1 rounded-md text-xs font-bold ${
                  language === l ? 'bg-[#DB2777] text-white' : 'text-slate-200 hover:text-white'
                }`}
              >
                {l === 'en' ? 'EN' : 'සිං'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsLocked(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 font-semibold"
          >
            <Lock className="h-3.5 w-3.5" />
            Lock
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] hover:bg-[#be185d] px-2.5 py-1.5 font-semibold"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className="w-52 shrink-0 border-r border-slate-200 bg-white overflow-y-auto p-2.5 flex flex-col gap-1">
          {navItems.map((item) => {
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveRoute(item.id)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-[#172554] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className={active ? 'text-[#DB2777]' : 'text-slate-500'}>{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
          <div className="mt-auto pt-4 px-2 text-[11px] text-slate-400 border-t border-slate-100">
            Harsh Apex Digital Solutions
          </div>
        </aside>

        {/* Main View */}
        <main className="flex-1 overflow-y-auto p-4">
          {cloudDisconnected && can('settings.manage') && (
            <div role="alert" className="mb-3 rounded-xl bg-[#DC2626] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow">
              <div>
                <strong>
                  {language === 'si' ? 'මේ පරිගණකය Web Admin එකට සම්බන්ධ වී නැත.' : 'This PC is not connected to the Web Admin.'}
                </strong>{' '}
                {language === 'si'
                  ? 'භාණ්ඩ සහ විකුණුම් මෙහි සුරැකෙයි, නමුත් සම්බන්ධ කරන තුරු Web Admin එකේ නොපෙනේ.'
                  : 'Products and sales are saved here, but the Web Admin will not show them until you connect.'}
              </div>
              {activeRoute !== 'settings' && (
                <button type="button" onClick={() => setActiveRoute('settings')} className="rounded-lg bg-white px-3 py-1.5 font-bold text-[#DC2626]">
                  {language === 'si' ? 'සම්බන්ධ කරන්න' : 'Connect now'}
                </button>
              )}
            </div>
          )}
          {updateState?.updateAvailable && !updateDismissed && can('settings.manage') && (
            <div className="mb-3 rounded-xl bg-[#172554] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow">
              <div>
                <strong>
                  {language === 'si'
                    ? `නව මෘදුකාංග යාවත්කාලීනයක් ඇත (v${updateState.latestVersion})`
                    : `New Update Available (v${updateState.latestVersion} · Current v${updateState.currentVersion})`}
                </strong>
                {updateState.downloadStatus === 'DOWNLOADING' && (
                  <span className="ml-2 text-emerald-300">Downloading {updateState.downloadProgressPercent}%...</span>
                )}
                {updateState.downloadStatus === 'DOWNLOADED' && (
                  <span className="ml-2 text-emerald-300">Ready to install safely</span>
                )}
              </div>
              <div className="flex gap-2">
                {updateState.downloadStatus !== 'DOWNLOADED' ? (
                  <button
                    type="button"
                    onClick={() => void window.frencyApi.updates.download(session.token)}
                    className="rounded-lg bg-[#DB2777] px-3 py-1 font-bold"
                  >
                    Download &amp; Update
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await window.frencyApi.updates.installNow(session.token);
                      } catch (err) {
                        notify('warning', err instanceof Error ? err.message : 'Cannot restart during active bill');
                      }
                    }}
                    className="rounded-lg bg-[#16A34A] px-3 py-1 font-bold"
                  >
                    Install &amp; Restart Safely
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void window.frencyApi.updates.updatePrefs(session.token, { installAfterClosing: true })}
                  className="rounded-lg bg-white/15 px-2.5 py-1 font-semibold"
                >
                  Install After Closing
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateDismissed(true)}
                  className="rounded-lg bg-white/10 px-2.5 py-1"
                >
                  Remind Me Later
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Screen Lock Modal */}
      {isLocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172554]/95 p-4">
          <form onSubmit={(e) => void handleUnlock(e)} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl text-center">
            <Lock className="mx-auto h-10 w-10 text-[#DB2777]" />
            <h2 className="mt-3 text-lg font-bold text-[#172554]">Terminal Locked</h2>
            <p className="text-sm text-slate-500 mb-4">Enter Staff PIN to unlock {session.user.fullName}'s session</p>
            <input
              type="password"
              autoFocus
              value={unlockPin}
              onChange={(e) => setUnlockPin(e.target.value)}
              placeholder="Enter 4-6 digit PIN"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center text-lg tracking-widest mb-3"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void logout()}
                className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-semibold text-slate-700"
              >
                Switch User
              </button>
              <button
                type="submit"
                className="flex-1 rounded-lg bg-[#DB2777] py-2.5 text-sm font-semibold text-white hover:bg-[#be185d]"
              >
                Unlock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
