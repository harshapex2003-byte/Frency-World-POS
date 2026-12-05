import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FolderOpen, HardDriveDownload, RotateCcw, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const BackupRecoveryPage: React.FC = () => {
  const { session, settings, refreshSettings, notify } = useApp();
  const token = session?.token ?? '';

  const [backups, setBackups] = useState<Record<string, unknown>[]>([]);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    const list = await window.frencyApi.backup.list(token);
    setBackups(list);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Automatic Backups &amp; Power-Failure Recovery</h1>
          <p className="text-xs text-slate-500">WAL-safe SQLite online backups, SHA-256 verification, USB mirroring, and Admin restore</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await window.frencyApi.backup.createNow(token, passphrase || undefined);
                await load();
                notify('success', `Backup created (${Math.round(res.sizeBytes / 1024)} KB)`);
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
              if (ok) notify('success', 'Database restored safely (pre-restore backup saved).');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#172554] px-4 py-2 text-xs font-bold text-white"
          >
            <RotateCcw className="h-4 w-4" /> Restore from File...
          </button>
        </div>
      </div>

      {/* Config */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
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
          <label className="font-semibold text-slate-600">USB / Secondary Drive Folder</label>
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
          <label className="font-semibold text-slate-600">Optional Encryption Passphrase</label>
          <input
            type="password"
            placeholder="Leave empty for standard .db"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1"
          />
        </div>
      </div>

      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-center gap-2">
        <ShieldAlert className="h-4 w-4 shrink-0 text-[#D97706]" />
        <span>
          Power-Failure Protection: SQLite WAL mode + atomic transactions + draft autosave protect committed sales. We recommend connecting your shop PC and thermal printer to a reliable UPS.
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
                <td className="p-3 font-semibold">{String(b.trigger_type)}</td>
                <td className="p-3 font-mono text-[11px] truncate max-w-xs">{String(b.file_path)}</td>
                <td className="p-3 text-right tabular-nums">{Math.round(Number(b.size_bytes) / 1024)} KB</td>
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
