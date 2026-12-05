import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FrencyLogo } from '../components/UiPrimitives';

export const SetupWizardPage: React.FC = () => {
  const { setAuthenticatedSession, refreshSettings, notify } = useApp();
  const [form, setForm] = useState({
    businessName: 'Frency World',
    address: 'Galle - Udugama Rd, Walahanduwa',
    phone: '076 289 2757',
    whatsapp: '+94762892757',
    counterNumber: 'Counter 1',
    fullName: '',
    username: 'admin',
    password: '',
    confirmPassword: '',
    pin: '',
  });
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirmPassword) {
      notify('error', 'Passwords do not match.');
      return;
    }
    if (!/^\d{4,6}$/.test(form.pin)) {
      notify('error', 'PIN must be 4 to 6 digits.');
      return;
    }
    setBusy(true);
    try {
      const session = await window.frencyApi.auth.completeSetup({
        fullName: form.fullName,
        username: form.username,
        password: form.password,
        pin: form.pin,
        businessName: form.businessName,
        address: form.address,
        phone: form.phone,
        whatsapp: form.whatsapp,
        counterNumber: form.counterNumber,
      });
      await refreshSettings();
      setAuthenticatedSession(session);
      notify('success', 'Frency World Smart POS setup complete!');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#172554] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="bg-[#172554] text-white px-6 py-5 flex items-center justify-between border-b-4 border-[#DB2777]">
          <div className="flex items-center gap-3">
            <FrencyLogo size="md" />
            <div>
              <h1 className="text-xl font-extrabold">First-Run Setup Wizard</h1>
              <p className="text-xs text-slate-300">Frency World Smart POS &amp; ERP Pro · Offline SQLite Initialization</p>
            </div>
          </div>
          <ShieldCheck className="h-8 w-8 text-[#DB2777]" />
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-5">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#DB2777] mb-3">1. Shop Information</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Business Name</label>
                <input
                  required
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Terminal Counter</label>
                <input
                  required
                  value={form.counterNumber}
                  onChange={(e) => setForm({ ...form, counterNumber: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Shop Address</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Contact Phone</label>
                <input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">WhatsApp</label>
                <input
                  value={form.whatsapp}
                  onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#DB2777] mb-3">
              2. Create Owner / Super Admin Account
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Owner Full Name</label>
                <input
                  required
                  placeholder="e.g. Chamika Perera"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Username</label>
                <input
                  required
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Password (min 8 chars)</label>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Confirm Password</label>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={form.confirmPassword}
                  onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Quick Approval PIN (4-6 digits)</label>
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="e.g. 2580"
                  value={form.pin}
                  onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '') })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-widest"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500">Data is saved locally on this PC. A UPS is recommended.</span>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#DB2777] px-6 py-3 text-sm font-bold text-white hover:bg-[#be185d] disabled:opacity-50"
            >
              {busy ? 'Initializing...' : 'Complete Setup & Launch POS'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
