import React, { useEffect, useState } from 'react';
import { Delete, Lock, LockKeyhole, UserRound } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AuthScene, GoButton, LineField, curtain } from '../components/AuthScene';
import frencyLogo from '../assets/frency-logo.png';

export const LoginPage: React.FC = () => {
  const { settings, setAuthenticatedSession, notify } = useApp();
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fails, setFails] = useState(0);
  const [leaving, setLeaving] = useState(false);

  const enter = async (session: Parameters<typeof setAuthenticatedSession>[0]) => {
    curtain.due = true;
    setLeaving(true);
    await new Promise((resolve) => setTimeout(resolve, 240));
    setAuthenticatedSession(session);
  };
  const fail = (err: unknown, fallback: string) => {
    // Electron wraps the real message: "Error invoking remote method 'x': Error: Invalid PIN"
    setError((err instanceof Error ? err.message : fallback).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''));
    setFails((n) => n + 1);
  };
  const switchMode = (next: 'pin' | 'password') => {
    setMode(next);
    setError('');
    setPin('');
  };
  const press = (key: string) => {
    if (busy) return;
    setError('');
    setPin((p) => (key === 'Back' ? p.slice(0, -1) : p.length < 6 ? p + key : p));
  };

  useEffect(() => {
    if (mode !== 'pin') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('Back');
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) void handlePinSubmit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handlePinSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (pin.length < 4) {
      notify('warning', 'Enter your 4-6 digit staff PIN.');
      return;
    }
    setBusy(true);
    try {
      const session = await window.frencyApi.auth.loginByPin(pin);
      await enter(session);
    } catch (err) {
      fail(err, 'Invalid PIN');
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = await window.frencyApi.auth.login({ username, password });
      await enter(session);
    } catch (err) {
      fail(err, 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  const pinMode = mode === 'pin';
  const dots = Math.max(4, pin.length);

  return (
    <AuthScene
      mode={pinMode ? 'pin' : 'login'}
      logo={settings?.logoDataUrl || frencyLogo}
      heading={pinMode ? 'Enter your PIN' : 'Welcome back'}
      sub={settings?.businessName ? `${settings.businessName} · Smart POS & ERP Pro` : 'Frency World · Smart POS & ERP Pro'}
      leaving={leaving}
    >
      {pinMode ? (
        <form onSubmit={(e) => void handlePinSubmit(e)} className="auth-stack auth-pin" data-state={error ? 'bad' : leaving ? 'open' : busy ? 'busy' : undefined}>
          <div className="auth-avatar">
            <span>
              <Lock className="h-6 w-6" aria-hidden />
            </span>
          </div>
          <div key={fails} role="status" aria-label={`${pin.length} digits entered`} className={`auth-dots ${error ? 'm-shake' : ''}`}>
            {Array.from({ length: dots }, (_, k) => (
              <i key={k} data-on={leaving || k < pin.length || undefined} />
            ))}
          </div>
          <p role="alert" className="min-h-5 text-center text-sm font-medium text-[#c81e1e]">{error}</p>
          <div className="auth-keys">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'Back'].map((key) =>
              key === '' ? (
                <span key="gap" />
              ) : (
                <button key={key} type="button" disabled={busy} aria-label={key === 'Back' ? 'Delete' : key} onClick={() => press(key)}>
                  {key === 'Back' ? <Delete className="h-6 w-6" aria-hidden /> : key}
                </button>
              )
            )}
          </div>
          <div className="mt-2 grid w-full">
            <GoButton busy={busy}>Sign in</GoButton>
          </div>
          <button type="button" className="auth-link" onClick={() => switchMode('password')}>
            Use a password
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void handlePasswordSubmit(e)} className="auth-stack">
          {error && (
            <p key={fails} role="alert" className="auth-error auth-note">
              {error}
            </p>
          )}
          <LineField icon={UserRound} label="Username" required autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onValue={setUsername} />
          <LineField icon={LockKeyhole} label="Password" type="password" required autoComplete="current-password" value={password} onValue={setPassword} />
          <GoButton busy={busy}>Sign in</GoButton>
          <button type="button" className="auth-link justify-self-center" onClick={() => switchMode('pin')}>
            Use a PIN
          </button>
        </form>
      )}
      <p className="auth-foot">Harsh Apex Digital Solutions</p>
    </AuthScene>
  );
};
