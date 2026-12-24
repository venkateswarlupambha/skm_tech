import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, Lock, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AlertBanner } from '../components/UI';
import { TeamwareLogo } from '../components/TeamwareLogo';
import { companyInitials } from '../api/client';

/** One sign-in for everyone. Your role decides what you see after login. */
export function LoginPage() {
  const { login, loginTwoFactor, publicSettings } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await login(identifier, password);
      if (result.twoFactorChallengeToken) {
        setChallengeToken(result.twoFactorChallengeToken);
        return;
      }
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Please check your details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setError(null);
    setSubmitting(true);
    try {
      await loginTwoFactor(challengeToken, code);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code is not correct. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f7f9] flex flex-col">
      <header className="max-w-6xl w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5" aria-label="Teamware home">
          <TeamwareLogo size={36} />
        </Link>
        <p className="text-sm text-slate-600">
          New company? <Link to="/signup" className="font-semibold text-brand hover:underline">Create your company</Link>
        </p>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl grid lg:grid-cols-[1fr_1.1fr] card overflow-hidden !rounded-3xl">
          <div className="hidden lg:flex flex-col justify-between p-10 bg-[#0a1120] text-white relative overflow-hidden">
            <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(28rem_18rem_at_0%_0%,var(--brand-ring),transparent)]" />
            <div className="relative">
              <div className="flex items-center gap-3 mb-10">
                {publicSettings.hasLogo ? (
                  <img src="/api/admin/logo" alt="" className="w-12 h-12 rounded-2xl object-cover bg-white" />
                ) : (
                  <span className="w-12 h-12 rounded-2xl bg-brand flex items-center justify-center font-bold" aria-hidden="true">
                    {companyInitials(publicSettings.companyName)}
                  </span>
                )}
                <div>
                  <div className="text-lg font-bold tracking-tight leading-tight">{publicSettings.companyName}</div>
                  <div className="text-sm text-slate-300">Teamware workspace</div>
                </div>
              </div>
              <h1 className="text-[34px] font-extrabold leading-tight tracking-tight">One sign-in.<br />Everything in one place.</h1>
              <p className="mt-3 text-slate-300 text-[15px] leading-relaxed max-w-md">
                Owners, managers and employees all use the same workspace. What you see depends on
                your role — your own records are always under “My space”.
              </p>
              <ul className="mt-8 space-y-3 text-sm">
                {['Approvals, attendance and leave at a glance', 'Your payslips and documents, securely yours', 'Reminders before anything expires'].map((t) => (
                  <li key={t} className="flex gap-2.5"><CheckCircle2 className="w-[18px] h-[18px] text-emerald-400 shrink-0" />{t}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="p-6 sm:p-10 flex flex-col justify-center">
            <div className="lg:hidden flex items-center gap-3 mb-8">
              {publicSettings.hasLogo ? (
                <img src="/api/admin/logo" alt="" className="w-10 h-10 rounded-xl object-cover bg-white border border-slate-200" />
              ) : (
                <span className="w-10 h-10 rounded-xl bg-brand text-white flex items-center justify-center font-bold" aria-hidden="true">
                  {companyInitials(publicSettings.companyName)}
                </span>
              )}
              <div>
                <div className="font-bold text-slate-900 leading-tight">{publicSettings.companyName}</div>
                <div className="text-xs text-slate-500">Teamware workspace</div>
              </div>
            </div>

            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              {challengeToken ? 'Two-factor authentication' : 'Welcome back'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {challengeToken
                ? 'Enter the 6-digit code from your authenticator app, or one of your backup codes.'
                : 'Sign in with your work email or username.'}
            </p>

            <div className="mt-6">
              <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
            </div>

            {challengeToken ? (
              <form onSubmit={handleCodeSubmit} className="space-y-4">
                <div>
                  <label htmlFor="two-factor-code" className="label">Authentication code</label>
                  <input
                    id="two-factor-code"
                    type="text"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="000000"
                    className="input text-center text-xl tracking-[0.35em] !py-3"
                  />
                  <p className="text-xs text-slate-500 mt-2">
                    Lost your phone? Enter one of your backup codes instead (for example ABCDE-FGHJK).
                  </p>
                </div>
                <button type="submit" disabled={submitting} className="btn-primary w-full !py-3 !text-[15px]">
                  {submitting ? 'Checking code…' : 'Verify and sign in'}
                </button>
                <button
                  type="button"
                  className="w-full text-sm text-slate-500 hover:text-slate-700 cursor-pointer"
                  onClick={() => { setChallengeToken(null); setCode(''); setError(null); }}
                >
                  Back to sign in
                </button>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="identifier" className="label">Email or username</label>
                <div className="relative">
                  <UserRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="identifier"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@company.co.uk"
                    className="input !pl-10"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="password" className="label">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="input !pl-10 !pr-10"
                  />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button type="submit" disabled={submitting} className="btn-primary w-full !py-3 !text-[15px]">
                {submitting ? 'Signing in…' : 'Sign in'}
              </button>
            </form>

            )}

            <div className="mt-4 text-center text-sm">
              <Link to="/forgot-password" className="text-brand font-semibold hover:underline">Forgot your password?</Link>
            </div>

            <div className="mt-6 flex items-start gap-2.5 text-[13px] text-slate-600 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>Invited by your company? Use the secure link in your invitation email to set your password first.</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
