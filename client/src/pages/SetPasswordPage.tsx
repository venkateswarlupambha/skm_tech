import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { apiFetch, companyInitials } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, LoadingSpinner } from '../components/UI';

interface InviteInfo {
  valid: boolean;
  purpose: 'invite' | 'password_reset';
  username: string;
  fullName: string | null;
  companyName: string;
  expiresAt: string;
}

export function SetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { publicSettings } = useAuth();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<InviteInfo>(`/api/auth/invite/validate?token=${encodeURIComponent(token)}`);
        setInfo(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'This link is invalid or has expired.');
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setSubmitting(true);
    try {
      await apiFetch('/api/auth/invite/accept', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword: password }),
      });
      setDone(true);
      setTimeout(() => navigate('/login', { replace: true }), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set your password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          {publicSettings.hasLogo ? (
            <img src="/api/admin/logo" alt="" className="w-10 h-10 rounded-xl object-cover border border-slate-200" />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-brand text-white flex items-center justify-center font-bold" aria-hidden="true">
              {companyInitials(publicSettings.companyName)}
            </div>
          )}
          <div>
            <div className="font-bold text-slate-900">{publicSettings.companyName}</div>
            <div className="text-xs text-slate-500">Teamware · People management, made simple</div>
          </div>
        </div>

        {loading ? <LoadingSpinner label="Checking your link..." /> : done ? (
          <div className="text-center py-6">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-3" />
            <h1 className="text-xl font-bold text-slate-900">Password set</h1>
            <p className="text-sm text-slate-500 mt-1">Taking you to sign in…</p>
          </div>
        ) : !info ? (
          <div>
            <h1 className="text-xl font-bold text-slate-900 mb-2">Link not valid</h1>
            <AlertBanner type="error" message={error} />
            <p className="text-sm text-slate-500">
              Invite and reset links expire and can only be used once. Ask your administrator to send a new
              invite, or use <Link to="/forgot-password" className="text-brand font-medium hover:underline">forgot password</Link>.
            </p>
            <Link to="/login" className="inline-block mt-4 text-sm font-medium text-brand hover:underline">Back to sign in</Link>
          </div>
        ) : (
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium mb-3">
              <KeyRound className="w-3.5 h-3.5" /> {info.purpose === 'invite' ? 'Welcome — set your password' : 'Reset your password'}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">
              {info.fullName ? `Hello, ${info.fullName.split(' ')[0]}` : 'Set your password'}
            </h1>
            <p className="text-sm text-slate-500 mt-1 mb-5">
              Choose a password for your {info.companyName} account. Your username is{' '}
              <strong className="text-slate-700">{info.username}</strong>.
            </p>
            <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
            <form onSubmit={submit} className="space-y-4">
              <div>
                <label htmlFor="new-password" className="block text-sm font-medium text-slate-700 mb-1.5">New password (min 8 characters)</label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={show ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2.5 pr-10 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600">
                    {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="confirm-password" className="block text-sm font-medium text-slate-700 mb-1.5">Confirm password</label>
                <input
                  id="confirm-password"
                  type={show ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <button type="submit" disabled={submitting} className="w-full py-3 px-4 rounded-xl btn-brand disabled:opacity-60 text-sm font-semibold shadow-sm cursor-pointer disabled:cursor-not-allowed">
                {submitting ? 'Saving…' : 'Set password and continue'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const { publicSettings } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier }),
      });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          {publicSettings.hasLogo ? (
            <img src="/api/admin/logo" alt="" className="w-10 h-10 rounded-xl object-cover border border-slate-200" />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-brand text-white flex items-center justify-center font-bold" aria-hidden="true">
              {companyInitials(publicSettings.companyName)}
            </div>
          )}
          <div>
            <div className="font-bold text-slate-900">{publicSettings.companyName}</div>
            <div className="text-xs text-slate-500">Teamware · People management, made simple</div>
          </div>
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Forgot your password?</h1>
        <p className="text-sm text-slate-500 mt-1 mb-5">
          Enter your username or email and we will email you a secure link to set a new password.
        </p>
        <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
        {sent ? (
          <AlertBanner type="success" message="If an account exists for those details, a password reset link has been emailed. It expires in 1 hour." />
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label htmlFor="identifier" className="block text-sm font-medium text-slate-700 mb-1.5">Username or email</label>
              <input
                id="identifier"
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button type="submit" disabled={submitting} className="w-full py-3 px-4 rounded-xl btn-brand disabled:opacity-60 text-sm font-semibold shadow-sm cursor-pointer disabled:cursor-not-allowed">
              {submitting ? 'Sending…' : 'Email me a reset link'}
            </button>
          </form>
        )}
        <Link to="/login" className="inline-block mt-4 text-sm font-medium text-brand hover:underline">Back to sign in</Link>
      </div>
    </div>
  );
}
