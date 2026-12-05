import React, { useCallback, useEffect, useState } from 'react';
import type { StorageStatsSnapshot } from '@frency/shared';
import { CheckCircle2, FolderOpen, HardDriveDownload, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const BackupRecoveryPage: React.FC = () => {
  const { session, settings, syncRevision, refreshSettings, notify } = useApp();
  const token = session?.token ?? '';

  const [backups, setBackups] = useState<Record<string, unknown>[]>([]);
  const [storage, setStorage] = useState<StorageStatsSnapshot | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    const [list, st] = await Promise.all([
      window.frencyApi.backup.list(token),
      window.frencyApi.backup.getStorageStats(token),
    ]);
    setBackups(list);
    setStorage(st);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, syncRevision]);

  const warningColor =
    storage?.localWarningLevel === 'CRITICAL_95'
      ? 'bg-red-50 border-red-300 text-[#DC2626]'
      : storage?.localWarningLevel === 'WARN_85'
      ? 'bg-amber-50 border-amber-300 text-[#D97706]'
      : storage?.localWarningLevel === 'WARN_70'
      ? 'bg-yellow-50 border-yellow-200 text-amber-800'
      : 'bg-emerald-50 border-emerald-200 text-[#16A34A]';

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Storage Monitoring, Compressed Backups &amp; Recovery</h1>
          <p className="text-xs text-slate-500">
            WAL-safe SQLite gzip backups, SHA-256 verification, GFS retention (Daily/Weekly/Monthly), USB mirroring &amp; Safe Cleanup
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await window.frencyApi.backup.createNow(token, passphrase || undefined);
                await load();
                notify('success', `Compressed backup saved (${formatBytes(res.sizeBytes)})`);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'Backup failed');
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-bold text-white"
          >
            <HardDriveDownload className="h-4 w-4" /> Backup Now
          </button>
          <button
            type="button"
            onClick={async () => {
              const ok = await window.frencyApi.backup.restore(token, undefined, passphrase || undefined);
              if (ok) {
                await load();
                notify('success', 'Database restored safely (pre-restore backup saved).');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#172554] px-4 py-2 text-xs font-bold text-white"
          >
            <RotateCcw className="h-4 w-4" /> Restore from File...
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await window.frencyApi.backup.runSafeCleanup(token);
                await load();
                notify(
                  'success',
                  `Safe cleanup freed ${formatBytes(res.freedBytes)} (${res.removedBackups} expired backups, ${res.removedTempDocs} temp docs, ${res.prunedSyncOutboxRows} old synced markers). Financial records untouched.`
                );
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-[#172554] hover:bg-slate-50"
          >
            <Trash2 className="h-4 w-4 text-[#D97706]" /> Safe Cleanup
          </button>
        </div>
      </div>

      {/* Measured Storage Monitoring Dashboard */}
      {storage && (
        <div className="space-y-3">
          <div className={`rounded-xl border px-4 py-2.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${warningColor}`}>
            <span>
              Storage Health Status: {storage.localWarningLevel} · Disk Used: {storage.diskUsedPercent}% · Warning Threshold: {storage.warningThresholdPercent}%
            </span>
            <span>
              Pending Sync: {storage.pendingSyncCount} · Last Sync: {storage.lastSyncAt ? new Date(storage.lastSyncAt).toLocaleString() : 'Waiting'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-500 font-semibold">Local SQLite DB (+WAL)</div>
              <div className="mt-1 text-base font-extrabold text-[#172554]">{formatBytes(storage.dbSizeBytes + storage.walSizeBytes)}</div>
              <div className="text-[11px] text-slate-400">Main: {formatBytes(storage.dbSizeBytes)}</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-500 font-semibold">Local Backup Folder</div>
              <div className="mt-1 text-base font-extrabold text-[#172554]">{formatBytes(storage.backupFolderSizeBytes)}</div>
              <div className="text-[11px] text-slate-400">{storage.backupFileCount} compressed snapshot(s)</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-500 font-semibold">Local Media &amp; Temp Docs</div>
              <div className="mt-1 text-base font-extrabold text-[#172554]">{formatBytes(storage.mediaFolderSizeBytes + storage.tempCacheSizeBytes)}</div>
              <div className="text-[11px] text-slate-400">Generated PDFs cleanable after 7d</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-500 font-semibold">Disk Available Space</div>
              <div className="mt-1 text-base font-extrabold text-[#16A34A]">{formatBytes(storage.diskFreeBytes)}</div>
              <div className="text-[11px] text-slate-400">Of {formatBytes(storage.diskTotalBytes)} ({storage.diskUsedPercent}% used)</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-500 font-semibold">Last Successful Backup</div>
              <div className="mt-1 text-xs font-extrabold text-[#172554]">
                {storage.lastBackupAt ? new Date(storage.lastBackupAt).toLocaleString() : 'No backup yet'}
              </div>
              <div className="text-[11px] text-slate-400">Cloud DB: Not uploaded (metadata only)</div>
            </div>
          </div>

          {storage.supabase && (
            <div className="rounded-xl bg-white border border-slate-200 p-4 text-xs grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-slate-500 font-semibold">Supabase Postgres Usage</div>
                <div className="text-sm font-extrabold text-[#172554] mt-0.5">
                  {formatBytes(storage.supabase.dbBytes)} / {formatBytes(storage.supabase.dbQuotaBytes)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {Math.round((storage.supabase.dbBytes / Math.max(1, storage.supabase.dbQuotaBytes)) * 100)}% of reference tier limit
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-semibold">Supabase Storage (Thumbnails)</div>
                <div className="text-sm font-extrabold text-[#172554] mt-0.5">
                  {formatBytes(storage.supabase.storageBytes)} / {formatBytes(storage.supabase.storageQuotaBytes)}
                </div>
                <div className="text-[11px] text-slate-400">{storage.supabase.storageObjectCount} deduplicated WebP thumbnails</div>
              </div>
              <div>
                <div className="text-slate-500 font-semibold">Cloud Synced Records</div>
                <div className="text-sm font-extrabold text-[#172554] mt-0.5">
                  {storage.supabase.salesCount} sales · {storage.supabase.productsCount} products
                </div>
                <div className="text-[11px] text-slate-400">{storage.supabase.movementsCount} stock movements</div>
              </div>
              <div>
                <div className="text-slate-500 font-semibold">Quota Measured At</div>
                <div className="text-xs font-bold mt-0.5">{new Date(storage.supabase.measuredAt).toLocaleString()}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Backup Destinations & GFS Retention Configuration */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-4 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="font-semibold text-slate-600">Primary Backup Folder</label>
            <div className="flex gap-1 mt-1">
              <input readOnly value={settings?.backupFolderPath || ''} className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2" />
              <button
                type="button"
                onClick={async () => {
                  const dir = await window.frencyApi.hardware.pickFolder(token);
                  if (dir) {
                    await window.frencyApi.settings.update(token, { backupFolderPath: dir });
                    await refreshSettings();
                  }
                }}
                className="rounded-lg border border-slate-300 px-2.5"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div>
            <label className="font-semibold text-slate-600">USB / External Secondary Drive Folder</label>
            <div className="flex gap-1 mt-1">
              <input readOnly value={settings?.usbBackupPath || 'Not configured'} className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2" />
              <button
                type="button"
                onClick={async () => {
                  const dir = await window.frencyApi.hardware.pickFolder(token);
                  if (dir) {
                    await window.frencyApi.settings.update(token, { usbBackupPath: dir });
                    await refreshSettings();
                  }
                }}
                className="rounded-lg border border-slate-300 px-2.5"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div>
            <label className="font-semibold text-slate-600">Optional AES-256 Encryption Passphrase</label>
            <input
              type="password"
              placeholder="Leave empty for standard .db.gz"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <div>
            <label className="font-semibold text-slate-600">Keep Daily Backups</label>
            <input
              type="number"
              min="1"
              value={settings?.backupRetentionDaily ?? 7}
              onChange={(e) => void window.frencyApi.settings.update(token, { backupRetentionDaily: Number(e.target.value || 7) }).then(refreshSettings)}
              className="w-full rounded-lg border px-2.5 py-1.5 mt-1"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Keep Weekly Backups</label>
            <input
              type="number"
              min="1"
              value={settings?.backupRetentionWeekly ?? 4}
              onChange={(e) => void window.frencyApi.settings.update(token, { backupRetentionWeekly: Number(e.target.value || 4) }).then(refreshSettings)}
              className="w-full rounded-lg border px-2.5 py-1.5 mt-1"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Keep Monthly Backups</label>
            <input
              type="number"
              min="1"
              value={settings?.backupRetentionMonthly ?? 3}
              onChange={(e) => void window.frencyApi.settings.update(token, { backupRetentionMonthly: Number(e.target.value || 3) }).then(refreshSettings)}
              className="w-full rounded-lg border px-2.5 py-1.5 mt-1"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-600">Warning Threshold (%)</label>
            <select
              value={settings?.storageWarningThresholdPercent ?? 85}
              onChange={(e) => void window.frencyApi.settings.update(token, { storageWarningThresholdPercent: Number(e.target.value) }).then(refreshSettings)}
              className="w-full rounded-lg border px-2.5 py-1.5 mt-1"
            >
              <option value={70}>70% Warning</option>
              <option value={85}>85% Alert</option>
              <option value={95}>95% Critical</option>
            </select>
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
        <ShieldAlert className="h-4 w-4 shrink-0 text-[#D97706] mt-0.5" />
        <span>
          <strong>Cloud &amp; Physical Drive Policy:</strong> Full SQLite backups are compressed locally and are NOT uploaded to Supabase. Local backups on the same hard drive cannot protect against complete disk failure, theft, or physical damage — configure an <strong>independent USB / external drive</strong> above and pair the shop PC with a UPS.
        </span>
      </div>

      {/* Backup History */}
      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
            <tr>
              <th className="p-3">Date &amp; Time</th>
              <th className="p-3">Trigger</th>
              <th className="p-3">File Path</th>
              <th className="p-3 text-right">Size</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {backups.map((b) => (
              <tr key={String(b.id)}>
                <td className="p-3">{new Date(String(b.created_at)).toLocaleString()}</td>
                <td className="p-3 font-semibold">{String(b.trigger_type)} {Number(b.compressed) === 1 ? '(GZIP)' : ''}</td>
                <td className="p-3 font-mono text-[11px] truncate max-w-xs">{String(b.file_path)}</td>
                <td className="p-3 text-right tabular-nums">{formatBytes(Number(b.size_bytes))}</td>
                <td className="p-3">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${b.status === 'SUCCESS' ? 'bg-emerald-100 text-[#16A34A]' : 'bg-red-100 text-[#DC2626]'}`}>
                    {String(b.status)}
                  </span>
                </td>
                <td className="p-3 text-right space-x-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const v = await window.frencyApi.backup.verify(token, String(b.file_path), String(b.checksum));
                      notify(v.valid ? 'success' : 'error', v.reason);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 font-semibold"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Verify
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
