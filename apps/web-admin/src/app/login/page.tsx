'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import { AuthScene, GoButton, LineField } from '@/components/AuthScene';
import { getSupabaseBrowserClient } from '@/lib/supabase';

export default function AdminLoginPage() {
  const router = useRouter();
  const supabase = getSupabaseBrowserClient();

  const [identifier, setIdentifier] = useState('Admin');
  const [password, setPassword] = useState('');
  const [setupMode, setSetupMode] = useState(false);
  const [notice, setNotice] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaFactorId, setMfaFactorId] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const openDashboard = () => {
    setLeaving(true);
    setTimeout(() => router.push('/'), 240);
  };

  const resolveOwnerEmail = (input: string) => {
    const clean = input.trim();
    if (clean.toLowerCase() === 'admin') {
      return process.env.NEXT_PUBLIC_OWNER_EMAIL || 'harshapex2003@gmail.com';
    }
    return clean;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setError('Supabase environment variables are not configured.');
      return;
    }
    setError('');
    setNotice('');
    setUnconfirmed(false);
    setBusy(true);
    try {
      const email = resolveOwnerEmail(identifier);
      const { data: authData, error: signErr } = await supabase.auth.signInWithPassword({ email, password });
      if (signErr) {
        if (signErr.code === 'email_not_confirmed') {
          setUnconfirmed(true);
          throw new Error('This email is not confirmed yet. Open the link in the confirmation email, or send a new one.');
        }
        throw signErr;
      }

      if (authData.user) {
        const { data: prof } = await supabase
          .from('admin_profiles')
          .select('id, role, is_active')
          .eq('id', authData.user.id)
          .maybeSingle();
        if (!prof || !prof.is_active) {
          await supabase.auth.signOut();
          throw new Error('Unauthorized account: this account is disabled or lacks Frency World role authorization.');
        }
      }

      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const totp = factors?.totp?.[0];
        if (totp) {
          setMfaFactorId(totp.id);
          setMfaRequired(true);
          return;
        }
      }
      openDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setError('Supabase environment variables are not configured.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const email = resolveOwnerEmail(identifier);
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      });
      if (signUpError) throw signUpError;
      if (data.session) {
        setNotice('Owner account created successfully. Opening dashboard…');
        openDashboard();
      } else {
        setNotice('Account created. Check your email and confirm the verification link, then sign in.');
        setSetupMode(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Owner setup failed');
    } finally {
      setBusy(false);
    }
  };

  const resendConfirmation = async () => {
    if (!supabase) return;
    setBusy(true);
    setError('');
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email: resolveOwnerEmail(identifier),
      options: { emailRedirectTo: `${window.location.origin}/login` },
    });
    setBusy(false);
    if (resendError) setError(resendError.message);
    else {
      setUnconfirmed(false);
      setNotice('A new confirmation email is on its way. Open its link, then sign in here.');
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError('');
    setBusy(true);
    try {
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
      if (chErr) throw chErr;
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId: challenge.id,
        code: mfaCode,
      });
      if (verErr) throw verErr;
      openDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid 2FA code');
    } finally {
      setBusy(false);
    }
  };

  const messages = (
    <>
      {error && (
        <p key={error} role="alert" className="auth-error auth-note">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="auth-note" data-good>
          {notice}
        </p>
      )}
    </>
  );

  return (
    <AuthScene
      mode={mfaRequired ? 'pin' : 'login'}
      logo="/frency-logo.png"
      heading={mfaRequired ? 'One more step' : setupMode ? 'Create the owner account' : 'Welcome back'}
      sub={mfaRequired ? 'Enter the 6-digit code from your authenticator app.' : 'Sales, stock and reports for Frency World.'}
      leaving={leaving}
    >
      {!mfaRequired ? (
        <form onSubmit={setupMode ? handleOwnerSetup : handleLogin} className="auth-stack">
          {messages}
          {unconfirmed && (
            <button type="button" disabled={busy} onClick={() => void resendConfirmation()} className="auth-link justify-self-start">
              Send a new confirmation email
            </button>
          )}
          <LineField icon={UserRound} label="Username or email" required autoComplete="username" autoCapitalize="none" spellCheck={false} value={identifier} onValue={setIdentifier} />
          <LineField icon={LockKeyhole} label="Password" type="password" required autoComplete={setupMode ? 'new-password' : 'current-password'} value={password} onValue={setPassword} />
          <GoButton busy={busy}>{setupMode ? 'Create account' : 'Sign in'}</GoButton>
          <button
            type="button"
            className="auth-link justify-self-center"
            onClick={() => {
              setSetupMode((value) => !value);
              setError('');
              setNotice('');
              setUnconfirmed(false);
            }}
          >
            {setupMode ? 'Already registered? Sign in' : 'First time? Create the owner account'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleMfaVerify} className="auth-stack">
          {messages}
          <LineField icon={ShieldCheck} label="6-digit code" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={mfaCode} onValue={(v) => setMfaCode(v.replace(/\D/g, ''))} />
          <GoButton busy={busy}>Verify</GoButton>
        </form>
      )}
      <p className="auth-foot">Harsh Apex Digital Solutions</p>
    </AuthScene>
  );
}
