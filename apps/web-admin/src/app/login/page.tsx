'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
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
    setBusy(true);
    try {
      const email = resolveOwnerEmail(identifier);
      const { data: authData, error: signErr } = await supabase.auth.signInWithPassword({ email, password });
      if (signErr) throw signErr;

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
      router.push('/');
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
      const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
      if (signUpError) throw signUpError;
      if (data.session) {
        setNotice('Owner account created successfully. Opening dashboard…');
        router.push('/');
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
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid 2FA code');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#172554] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-7 shadow-2xl border-t-4 border-[#DB2777]">
        <div className="flex items-center gap-3 mb-6">
          <img
            src="/frency-logo.png"
            alt="Frency World"
            className="h-12 w-12 rounded-xl object-cover bg-black border-b-4 border-[#DB2777] shadow-sm shrink-0"
          />
          <div>
            <h1 className="text-lg font-extrabold text-[#172554]">Frency World Remote Admin</h1>
            <p className="text-xs text-slate-500">24/7 Cloud Dashboard · Secured with 2FA</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 border border-red-200 p-3 text-xs font-semibold text-[#DC2626]">
            {error}
          </div>
        )}

        {notice && (
          <div className="mb-4 rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs font-semibold text-emerald-700">
            {notice}
          </div>
        )}

        {!mfaRequired ? (
          <form onSubmit={setupMode ? handleOwnerSetup : handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Admin Username or Email</label>
              <input
                required
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Admin"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#DB2777] py-3 text-sm font-bold text-white hover:bg-[#be185d] disabled:opacity-50"
            >
              {busy ? 'Please wait…' : setupMode ? 'Create Secure Owner Account' : 'Sign In to Cloud Admin'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSetupMode((value) => !value);
                setError('');
                setNotice('');
              }}
              className="w-full text-xs font-semibold text-[#172554] hover:text-[#DB2777]"
            >
              {setupMode ? 'Already registered? Sign in' : 'First-time setup? Create owner account'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleMfaVerify} className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#172554]">
              <ShieldCheck className="h-5 w-5 text-[#16A34A]" />
              Two-Factor Authentication Required
            </div>
            <input
              required
              autoFocus
              maxLength={6}
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
              placeholder="6-digit authenticator code"
              className="w-full rounded-lg border border-slate-300 px-3 py-3 text-center text-xl font-bold tracking-widest"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#172554] py-3 text-sm font-bold text-white"
            >
              {busy ? 'Verifying...' : 'Verify & Open Dashboard'}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-[11px] text-slate-400">
          Harsh Apex Digital Solutions · harshapex.com.lk
        </p>
      </div>
    </div>
  );
}
