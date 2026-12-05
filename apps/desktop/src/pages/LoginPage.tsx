import React, { useState } from 'react';
import { Delete, KeyRound, UserCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { FrencyLogo } from '../components/UiPrimitives';

export const LoginPage: React.FC = () => {
  const { settings, setAuthenticatedSession, notify } = useApp();
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const handlePinSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (pin.length < 4) {
      notify('warning', 'Enter your 4-6 digit staff PIN.');
      return;
    }
    setBusy(true);
    try {
      const session = await window.frencyApi.auth.loginByPin(pin);
      setAuthenticatedSession(session);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Invalid PIN');
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const session = await window.frencyApi.auth.login({ username, password });
      setAuthenticatedSession(session);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden grid grid-cols-1 md:grid-cols-2">
        {/* Brand Panel */}
        <div className="bg-[#172554] text-white p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <FrencyLogo logoUrl={settings?.logoDataUrl} size="lg" />
              <div>
                <h1 className="text-2xl font-extrabold">{settings?.businessName || 'Frency World'}</h1>
                <p className="text-xs text-slate-300">Smart POS &amp; ERP Pro</p>
              </div>
            </div>
            <p className="mt-6 text-sm text-slate-200 leading-relaxed">
              {settings?.businessCategory || 'Printing, Graphic Designing, Stationery and School Supplies'}
            </p>
            {settings?.address && <p className="mt-2 text-xs text-slate-300">{settings.address}</p>}
            <p className="mt-1 text-xs text-slate-300">Tel: {settings?.phone || '076 289 2757'}</p>
          </div>

          <div className="mt-8 rounded-xl bg-white/10 p-4 border border-white/10">
            <div className="text-xs font-bold uppercase tracking-wider text-[#DB2777]">Offline-First Ready</div>
            <p className="mt-1 text-xs text-slate-200">
              Billing, thermal printing, A4 invoices, and stock updates work 100% locally even without internet.
            </p>
            <p className="mt-3 text-[11px] text-slate-400">Developed by Harsh Apex Digital Solutions</p>
          </div>
        </div>

        {/* Auth Panel */}
        <div className="p-8 flex flex-col justify-center">
          <div className="flex rounded-xl bg-slate-100 p-1 mb-6">
            <button
              type="button"
              onClick={() => setMode('pin')}
              className={`flex-1 flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-bold ${
                mode === 'pin' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
              }`}
            >
              <KeyRound className="h-4 w-4 text-[#DB2777]" />
              Quick Staff PIN
            </button>
            <button
              type="button"
              onClick={() => setMode('password')}
              className={`flex-1 flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-bold ${
                mode === 'password' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
              }`}
            >
              <UserCheck className="h-4 w-4 text-[#DB2777]" />
              Username &amp; Password
            </button>
          </div>

          {mode === 'pin' ? (
            <form onSubmit={(e) => void handlePinSubmit(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5 text-center">
                  Enter 4–6 Digit Staff PIN
                </label>
                <input
                  type="password"
                  autoFocus
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••"
                  className="w-full rounded-xl border-2 border-slate-300 px-4 py-3 text-center text-2xl font-bold tracking-[0.5em]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Back'].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (key === 'Clear') setPin('');
                      else if (key === 'Back') setPin((p) => p.slice(0, -1));
                      else if (pin.length < 6) setPin((p) => p + key);
                    }}
                    className="h-12 rounded-xl border border-slate-200 bg-slate-50 text-base font-bold text-slate-800 hover:bg-slate-100 active:scale-[0.98]"
                  >
                    {key === 'Back' ? <Delete className="h-5 w-5 mx-auto" /> : key}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#DB2777] py-3.5 text-base font-bold text-white hover:bg-[#be185d] disabled:opacity-50"
              >
                {busy ? 'Signing in...' : 'Sign In with PIN'}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Username</label>
                <input
                  required
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#172554] py-3.5 text-base font-bold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
              >
                {busy ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
