import React, { useCallback, useEffect, useState } from 'react';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  type Permission,
  type Role,
  type UserSummary,
} from '@frency/shared';
import { Plus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal } from '../components/UiPrimitives';

export const UsersPermissionsPage: React.FC = () => {
  const { session, notify } = useApp();
  const token = session?.token ?? '';

  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loginHistory, setLoginHistory] = useState<Record<string, unknown>[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<{
    id?: string;
    username: string;
    fullName: string;
    role: Role;
    password: string;
    pin: string;
    permissions: Permission[];
    isActive: boolean;
  }>({
    username: '',
    fullName: '',
    role: 'CASHIER',
    password: '',
    pin: '',
    permissions: [...DEFAULT_ROLE_PERMISSIONS.CASHIER],
    isActive: true,
  });

  const load = useCallback(async () => {
    if (!token) return;
    const [u, h] = await Promise.all([
      window.frencyApi.auth.listUsers(token),
      window.frencyApi.auth.listLoginHistory(token).catch(() => []),
    ]);
    setUsers(u);
    setLoginHistory(h);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await window.frencyApi.auth.upsertUser(token, {
        id: form.id,
        username: form.username,
        fullName: form.fullName,
        role: form.role,
        password: form.password || undefined,
        pin: form.pin || undefined,
        permissions: form.permissions,
        isActive: form.isActive,
      });
      setModalOpen(false);
      await load();
      notify('success', 'Staff account saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save user');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Staff Accounts &amp; Role Permissions</h1>
          <p className="text-xs text-slate-500">Backend-enforced permissions for Super Admin, Supervisor, and Cashier</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm({
              username: '',
              fullName: '',
              role: 'CASHIER',
              password: '',
              pin: '',
              permissions: [...DEFAULT_ROLE_PERMISSIONS.CASHIER],
              isActive: true,
            });
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-bold text-white"
        >
          <Plus className="h-4 w-4" /> Add Staff Account
        </button>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
            <tr>
              <th className="p-3">Full Name</th>
              <th className="p-3">Username</th>
              <th className="p-3">Role</th>
              <th className="p-3">Status</th>
              <th className="p-3">Last Login</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="p-3 font-bold">{u.fullName}</td>
                <td className="p-3 font-mono">{u.username}</td>
                <td className="p-3 font-semibold text-[#172554]">{u.role}</td>
                <td className="p-3">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${u.isActive ? 'bg-emerald-100 text-[#16A34A]' : 'bg-red-100 text-[#DC2626]'}`}>
                    {u.isActive ? 'ACTIVE' : 'DISABLED'}
                  </span>
                </td>
                <td className="p-3">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}</td>
                <td className="p-3 text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setForm({
                        id: u.id,
                        username: u.username,
                        fullName: u.fullName,
                        role: u.role,
                        password: '',
                        pin: '',
                        permissions: u.permissions,
                        isActive: u.isActive,
                      });
                      setModalOpen(true);
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1 font-semibold"
                  >
                    Edit / Permissions
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Login History */}
      <div className="rounded-xl bg-white border border-slate-200 p-4">
        <h2 className="text-sm font-bold text-[#172554] mb-3">Recent Login History</h2>
        <div className="max-h-56 overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 text-left text-slate-500">
              <tr>
                <th className="py-1.5">Username</th>
                <th className="py-1.5">Role</th>
                <th className="py-1.5">Result</th>
                <th className="py-1.5 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loginHistory.map((h) => (
                <tr key={String(h.id)}>
                  <td className="py-1.5 font-semibold">{String(h.username)}</td>
                  <td className="py-1.5">{String(h.role || '-')}</td>
                  <td className={`py-1.5 font-bold ${Number(h.success) === 1 ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                    {String(h.reason)}
                  </td>
                  <td className="py-1.5 text-right">{new Date(String(h.created_at)).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} title={form.id ? 'Edit Staff & Permissions' : 'New Staff Account'} onClose={() => setModalOpen(false)} maxWidthClass="max-w-2xl">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Full Name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
            <input required placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2" />
            <select
              value={form.role}
              onChange={(e) => {
                const role = e.target.value as Role;
                setForm({ ...form, role, permissions: [...DEFAULT_ROLE_PERMISSIONS[role]] });
              }}
              className="rounded-lg border border-slate-300 px-3 py-2"
            >
              <option value="CASHIER">Cashier</option>
              <option value="SUPERVISOR">Supervisor</option>
              <option value="SUPER_ADMIN">Super Admin</option>
            </select>
            <label className="inline-flex items-center gap-2 font-semibold px-2">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              Account Enabled
            </label>
            <input
              type="password"
              required={!form.id}
              placeholder={form.id ? 'New Password (optional)' : 'Password (min 8 chars)*'}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder={form.id ? 'New 4-6 digit PIN (optional)' : 'Quick PIN (4-6 digits)'}
              value={form.pin}
              onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '') })}
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          <div>
            <div className="font-bold text-[#172554] mb-2">Granular Permissions</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-2.5">
              {ALL_PERMISSIONS.map((perm) => (
                <label key={perm} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.permissions.includes(perm)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...form.permissions, perm]
                        : form.permissions.filter((p) => p !== perm);
                      setForm({ ...form, permissions: next });
                    }}
                  />
                  <span className="truncate">{perm}</span>
                </label>
              ))}
            </div>
          </div>

          <button type="submit" className="w-full rounded-lg bg-[#DB2777] py-2.5 font-bold text-white">Save Staff Account</button>
        </form>
      </Modal>
    </div>
  );
};
