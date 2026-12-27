import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, CheckCircle2, Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AlertBanner } from '../components/UI';
import { TeamwareLogo } from '../components/TeamwareLogo';
import { TRIAL_DAYS } from '../config/plans';
import { useFreeMode } from '../hooks/useFreeMode';

export function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const free = useFreeMode();
  const [companyName, setCompanyName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signup({ companyName: companyName.trim(), fullName: fullName.trim(), email: email.trim(), password });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your company. Please try again.');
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
          Already have an account? <Link to="/login" className="font-semibold text-brand hover:underline">Sign in</Link>
        </p>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl grid lg:grid-cols-[1fr_1.1fr] card overflow-hidden !rounded-3xl">
          <div className="hidden lg:flex flex-col justify-between p-10 bg-[#0a1120] text-white relative overflow-hidden">
            <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(28rem_18rem_at_0%_0%,var(--brand-ring),transparent)]" />
            <div className="relative">
              <h1 className="text-3xl font-extrabold tracking-tight leading-tight">Create your company workspace</h1>
              <p className="mt-3 text-slate-300 text-[15px] leading-relaxed">
                You'll be the owner. We set up UK defaults — bank holidays, leave types and document
                categories — so you can invite your team straight away.
              </p>
              <ul className="mt-8 space-y-3 text-sm">
                {[
                  'Invite employees by secure email link',
                  'Brand it with your company name, logo and colour',
                  'Import past years of employee history',
                  'Your data stays separate from every other company',
                ].map((t) => (
                  <li key={t} className="flex gap-2.5"><CheckCircle2 className="w-4.5 h-4.5 w-[18px] h-[18px] text-emerald-400 shrink-0" />{t}</li>
                ))}
              </ul>
            </div>
            <p className="relative text-xs text-slate-400">{free ? 'Free to use, with every feature and unlimited employees. No card required.' : <>{TRIAL_DAYS}-day free trial on the Growth plan, no card required. Choose a plan later in Company &amp; billing.</>}</p>
          </div>

          <div className="p-6 sm:p-10">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Create your company</h2>
            <p className="text-sm text-slate-500 mt-1">Takes about a minute. {free ? 'Teamware is free — no card required.' : <>Your {TRIAL_DAYS}-day free trial starts straight away — no card required.</>}</p>

            <div className="mt-6">
              <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="companyName" className="label">Company name</label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input id="companyName" required autoComplete="organization" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="e.g. Acme Care Ltd" className="input !pl-10" />
                </div>
              </div>
              <div>
                <label htmlFor="fullName" className="label">Your full name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input id="fullName" required autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Priya Sharma" className="input !pl-10" />
                </div>
              </div>
              <div>
                <label htmlFor="email" className="label">Work email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.co.uk" className="input !pl-10" />
                </div>
              </div>
              <div>
                <label htmlFor="password" className="label">Create a password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 10 characters, with a number"
                    className="input !pl-10 !pr-10"
                  />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-1.5">At least 10 characters including a letter and a number. You'll use this email and password to sign in.</p>
              </div>
              <button type="submit" disabled={submitting} className="btn-primary w-full !py-3 !text-[15px]">
                {submitting ? 'Creating your company…' : free ? 'Create my company' : 'Create company & start free trial'}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
