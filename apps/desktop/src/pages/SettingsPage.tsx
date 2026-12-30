import React, { useCallback, useEffect, useState } from 'react';
import type { BusinessSettings, SyncConflictRecord } from '@frency/shared';
import { AlertTriangle, Cloud, Download, RefreshCw, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { UpdateStateDto } from '../types/ipc';

export const SettingsPage: React.FC = () => {
  const { session, settings, syncStatus, syncRevision, refreshSettings, refreshSync, notify } = useApp();
  const token = session?.token ?? '';

  const [form, setForm] = useState<Partial<BusinessSettings>>({});
  const [appInfo, setAppInfo] = useState<{ version: string; dbPath: string; integrity: { ok: boolean; message: string } } | null>(null);
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [updateState, setUpdateState] = useState<UpdateStateDto | null>(null);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);

  const loadConflicts = useCallback(async () => {
    if (!token) return;
    const list = await window.frencyApi.sync.listConflicts(token).catch(() => []);
    setConflicts(list.filter((c) => c.resolutionStatus === 'OPEN'));
  }, [token]);

  useEffect(() => {
    if (settings) setForm(settings);
    void window.frencyApi.getAppInfo().then(setAppInfo);
    if (token) {
      void window.frencyApi.updates.getState(token).then(setUpdateState).catch(() => undefined);
      void loadConflicts();
    }
  }, [settings, token, syncRevision, loadConflicts]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await window.frencyApi.settings.update(token, form);
    await refreshSettings();
    notify('success', 'Business and sync settings saved.');
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, logoDataUrl: String(reader.result) }));
    };
    reader.readAsDataURL(file);
  };

  const handleResolve = async (conflictId: string, choice: 'RESOLVED_LOCAL' | 'RESOLVED_REMOTE') => {
    const next = await window.frencyApi.sync.resolveConflict(token, conflictId, choice);
    setConflicts(next.filter((c) => c.resolutionStatus === 'OPEN'));
    await refreshSync();
    notify('success', `Conflict resolved (${choice === 'RESOLVED_LOCAL' ? 'Shop PC Kept' : 'Web Admin Applied'}).`);
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <h1 className="text-xl font-extrabold text-[#172554]">Business, Receipt &amp; Cloud Sync Settings</h1>

      <form onSubmit={(e) => void handleSave(e)} className="rounded-xl bg-white border border-slate-200 p-5 space-y-4 text-xs">
        <h2 className="text-sm font-bold text-[#DB2777]">Shop Identity &amp; Branding</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-slate-600">Business Name</label>
            <input value={form.businessName || ''} onChange={(e) => setForm({ ...form, businessName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Business Category</label>
            <input value={form.businessCategory || ''} onChange={(e) => setForm({ ...form, businessCategory: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div className="md:col-span-2">
            <label className="font-semibold text-slate-600">Shop Address</label>
            <input value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Phone</label>
            <input value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">WhatsApp</label>
            <input value={form.whatsapp || ''} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Business Logo Upload</label>
            <label className="mt-1 flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 cursor-pointer hover:bg-slate-50">
              <Upload className="h-4 w-4 text-[#DB2777]" />
              <span>{form.logoDataUrl ? 'Logo Uploaded (Click to replace)' : 'Upload Shop Logo (PNG/JPG)'}</span>
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
            </label>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Counter Number</label>
            <input value={form.counterNumber || ''} onChange={(e) => setForm({ ...form, counterNumber: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
        </div>

        <h2 className="text-sm font-bold text-[#DB2777] pt-3 border-t border-slate-100">Billing, Discounts &amp; Document Rules</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="font-semibold text-slate-600">Cashier Max Discount (%)</label>
            <input type="number" min="0" max="100" value={form.cashierMaxDiscountPercent ?? 5} onChange={(e) => setForm({ ...form, cashierMaxDiscountPercent: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Receipt Prefix</label>
            <input value={form.receiptPrefix || 'FW'} onChange={(e) => setForm({ ...form, receiptPrefix: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Invoice Prefix</label>
            <input value={form.invoicePrefix || 'INV'} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div className="md:col-span-3">
            <label className="font-semibold text-slate-600">Receipt Footer Message</label>
            <input value={form.receiptFooterMessage || ''} onChange={(e) => setForm({ ...form, receiptFooterMessage: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
          <div className="md:col-span-3">
            <label className="font-semibold text-slate-600">Return Policy</label>
            <input value={form.returnPolicyText || ''} onChange={(e) => setForm({ ...form, returnPolicyText: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
          </div>
        </div>

        <div className="flex flex-wrap gap-5">
          <label className="inline-flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={Boolean(form.enableCreditSales)} onChange={(e) => setForm({ ...form, enableCreditSales: e.target.checked })} />
            Enable Credit Sales
          </label>
          <label className="inline-flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={Boolean(form.enableSplitPayments)} onChange={(e) => setForm({ ...form, enableSplitPayments: e.target.checked })} />
            Enable Split Payments
          </label>
        </div>

        <h2 className="text-sm font-bold text-[#DB2777] pt-3 border-t border-slate-100">Supabase Cloud Synchronization</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="md:col-span-2 inline-flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={Boolean(form.syncEnabled)} onChange={(e) => setForm({ ...form, syncEnabled: e.target.checked })} />
            Enable Automatic Bidirectional Cloud Sync to Supabase
          </label>
          <div>
            <label className="font-semibold text-slate-600">Supabase Project URL</label>
            <input readOnly value={form.supabaseUrl || 'Configured automatically'} className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 mt-1 text-emerald-800" />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Supabase Publishable Key</label>
            <input readOnly type="password" value={form.supabaseAnonKey || 'configured'} className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 mt-1 text-emerald-800" />
          </div>
          <p className="md:col-span-2 text-emerald-700 font-semibold">Cloud project and automatic bidirectional sync are preconfigured. Sign in once with the Owner account to activate this PC.</p>
        </div>

        <button type="submit" className="rounded-lg bg-[#DB2777] px-5 py-2.5 font-bold text-white">Save All Settings</button>
      </form>

      {/* Cloud Owner Auth, Manual Sync & Bidirectional Diagnostics */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#172554] flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[#DB2777]" /> Connect Shop PC to Cloud Owner Account
            </h2>
            <p className="text-slate-500 mt-0.5">
              Web Admin: <strong className={syncStatus?.cloudAuthenticated ? 'text-[#16A34A]' : 'text-[#DC2626]'}>{syncStatus?.cloudAuthenticated ? 'Connected' : 'Not connected'}</strong> ·
              Realtime: <strong>{syncStatus?.realtimeConnected ? 'Connected' : 'Polling Fallback'}</strong> ·
              Pending: <strong>{syncStatus?.pendingCount ?? 0}</strong> ·
              Failed: <strong>{syncStatus?.failedCount ?? 0}</strong> ·
              Conflicts: <strong>{syncStatus?.conflictCount ?? 0}</strong> ·
              Last Sync: <strong>{syncStatus?.lastSyncAt ? new Date(syncStatus.lastSyncAt).toLocaleString() : 'Never'}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const st = await window.frencyApi.sync.syncNow(token);
              await refreshSync();
              await loadConflicts();
              if (!st.cloudAuthenticated) notify('error', 'Not connected to the Web Admin. Sign in below first.');
              else if (st.lastError) notify('error', `Sync problem: ${st.lastError}`);
              else notify('info', 'Bidirectional cloud sync cycle completed.');
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-1.5 font-bold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Now ({syncStatus?.pendingCount ?? 0} pending)
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input placeholder="Username" value={cloudEmail} onChange={(e) => setCloudEmail(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
          <input type="password" placeholder="Password" value={cloudPassword} onChange={(e) => setCloudPassword(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
          <button
            type="button"
            onClick={async () => {
              const res = await window.frencyApi.sync.signInCloud(token, cloudEmail, cloudPassword);
              if (res.ok) {
                await refreshSync();
                setCloudPassword('');
                notify('success', 'Connected. Products and sales are now uploading to the Web Admin.');
              } else {
                notify('error', res.error || 'Cloud sign in failed');
              }
            }}
            className="rounded-lg bg-[#16A34A] py-2 font-bold text-white"
          >
            Connect to Web Admin
          </button>
        </div>
        {syncStatus?.lastError && <p className="text-[#DC2626] font-semibold">Last Sync Error: {syncStatus.lastError}</p>}

        {conflicts.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-amber-900">
              <AlertTriangle className="h-4 w-4 text-[#D97706]" />
              {conflicts.length} Synchronization Conflict(s) Require Review
            </div>
            {conflicts.map((c) => (
              <div key={c.id} className="rounded-lg bg-white border border-amber-200 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-[#172554]">{c.entityType}: {c.entityLabel}</div>
                  <div className="text-[11px] text-slate-500">
                    Local v{c.localVersion} vs Web v{c.remoteVersion} · Detected {new Date(c.detectedAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleResolve(c.id, 'RESOLVED_LOCAL')}
                    className="rounded bg-[#172554] px-2.5 py-1 font-bold text-white"
                  >
                    Keep Shop PC
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolve(c.id, 'RESOLVED_REMOTE')}
                    className="rounded bg-[#DB2777] px-2.5 py-1 font-bold text-white"
                  >
                    Apply Web Admin
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Software Updates (Admin Controlled) */}
      {updateState && (
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#172554]">Automatic Software Updates (Windows Installer)</h2>
              <p className="text-slate-500">
                Current: <strong>v{updateState.currentVersion}</strong> · Latest: <strong>{updateState.latestVersion ? `v${updateState.latestVersion}` : 'Unknown'}</strong> · Status: <strong>{updateState.installStatus}</strong>
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const st = await window.frencyApi.updates.checkNow(token);
                  setUpdateState(st);
                  notify('info', st.lastError || (st.updateAvailable ? `Update v${st.latestVersion} available!` : 'You are up to date.'));
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-2 font-bold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Check for Updates
              </button>
              {updateState.updateAvailable && updateState.downloadStatus !== 'DOWNLOADED' && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const st = await window.frencyApi.updates.download(token);
                      setUpdateState(st);
                    } catch (err) {
                      notify('error', err instanceof Error ? err.message : 'Download failed');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3 py-2 font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" /> Download &amp; Update
                </button>
              )}
              {updateState.downloadStatus === 'DOWNLOADED' && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await window.frencyApi.updates.installNow(token);
                    } catch (err) {
                      notify('warning', err instanceof Error ? err.message : 'Active billing protection blocked restart');
                    }
                  }}
                  className="rounded-lg bg-[#16A34A] px-3 py-2 font-bold text-white"
                >
                  Install &amp; Restart Safely
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-5 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={updateState.autoCheckEnabled}
                onChange={async (e) => setUpdateState(await window.frencyApi.updates.updatePrefs(token, { autoCheckEnabled: e.target.checked }))}
              />
              Automatic Update Checks (Startup + Every 5 min)
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={updateState.autoDownloadEnabled}
                onChange={async (e) => setUpdateState(await window.frencyApi.updates.updatePrefs(token, { autoDownloadEnabled: e.target.checked }))}
              />
              Automatic Background Download
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={updateState.installAfterClosing}
                onChange={async (e) => setUpdateState(await window.frencyApi.updates.updatePrefs(token, { installAfterClosing: e.target.checked }))}
              />
              Install After Closing POS
            </label>
          </div>

          {updateState.releaseNotes && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 whitespace-pre-wrap">{updateState.releaseNotes}</div>
          )}
          {updateState.lastError && <p className="text-[#DC2626] font-semibold">Update Log: {updateState.lastError}</p>}
        </div>
      )}

      {/* System Diagnostics */}
      {appInfo && (
        <div className="rounded-xl bg-slate-100 border border-slate-200 p-4 text-xs text-slate-600 space-y-1">
          <div><strong>App Version:</strong> v{appInfo.version} (Harsh Apex Digital Solutions)</div>
          <div><strong>Local SQLite Database:</strong> {appInfo.dbPath}</div>
          <div><strong>Startup SQLite Integrity Check:</strong> {appInfo.integrity.ok ? 'PASSED (OK)' : appInfo.integrity.message}</div>
        </div>
      )}
    </div>
  );
};
