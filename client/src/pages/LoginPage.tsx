import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Eye, EyeOff, Lock, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AlertBanner } from '../components/UI';
import { companyInitials } from '../api/client';
import { Link } from 'react-router-dom';

export function LoginPage() {
  const { login, publicSettings } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [portal, setPortal] = useState<'employee' | 'admin'>('employee');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const loggedIn = await login(identifier, password);
      if (loggedIn.roleName === 'admin' || loggedIn.roleName === 'manager') {
        navigate('/admin/dashboard', { replace: true });
      } else {
        navigate('/employee/dashboard', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-100 via-slate-50 to-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid lg:grid-cols-2 bg-white/80 backdrop-blur rounded-3xl shadow-2xl border border-white overflow-hidden">
        <div className="hidden lg:flex flex-col justify-between p-10 bg-slate-900 text-white relative overflow-hidden">
          <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(37,99,235,.35),transparent_45%,rgba(14,165,233,.2))]" />
          <div className="relative">
            <div className="flex items-center gap-3 mb-10">
              {publicSettings.hasLogo ? (
                <img src="/api/admin/logo" alt="Company Logo" className="w-12 h-12 rounded-2xl object-cover bg-white" />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-brand flex items-center justify-center font-bold" aria-hidden="true">{companyInitials(publicSettings.companyName)}</div>
              )}
              <div>
                <div className="text-lg font-bold tracking-tight">{publicSettings.companyName}</div>
                <div className="text-sm text-slate-300">Employee Management System</div>
              </div>
            </div>
            <h1 className="text-4xl font-bold leading-tight mb-4">One place for<br />Admin & Employees.</h1>
            <p className="text-slate-300 max-w-md">Admins manage operations, shifts, approvals, and reports. Employees access their rota, attendance, documents, and requests securely.</p>
          </div>
          <div className="relative grid grid-cols-2 gap-3 text-sm">
            {[['Admin Portal', 'Manage people, shifts, approvals'], ['Employee Portal', 'View rota, attendance, documents'], ['Secure Access', 'Role-based permissions'], ['Live Insights', 'Dashboards and reports']].map(([t, d]) => (
              <div key={t} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="font-semibold">{t}</div>
                <div className="text-slate-300 text-xs mt-0.5">{d}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 sm:p-10 flex flex-col justify-center">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            {publicSettings.hasLogo ? (
              <img src="/api/admin/logo" alt="Company Logo" className="w-10 h-10 rounded-xl object-cover bg-white border border-slate-200" />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-brand text-white flex items-center justify-center font-bold" aria-hidden="true">{companyInitials(publicSettings.companyName)}</div>
            )}
            <div>
              <div className="font-bold text-slate-900">{publicSettings.companyName}</div>
              <div className="text-xs text-slate-500">Employee Management System</div>
            </div>
          </div>

          <div className="mb-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium mb-3">
              <Building2 className="w-3.5 h-3.5" /> Secure Company Login
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Welcome back</h2>
            <p className="text-sm text-slate-500 mt-1">Choose your portal and sign in.</p>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-5 p-1 bg-slate-100 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setPortal('employee')}
              aria-pressed={portal === 'employee'}
              className={`py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 cursor-pointer border ${portal === 'employee' ? 'bg-blue-600 text-white shadow-sm border-blue-600' : 'bg-transparent text-slate-600 border-transparent hover:bg-white hover:text-blue-700 hover:border-blue-200'}`}
            >
              Employee
            </button>
            <button
              type="button"
              onClick={() => setPortal('admin')}
              aria-pressed={portal === 'admin'}
              className={`py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 cursor-pointer border ${portal === 'admin' ? 'bg-slate-900 text-white shadow-sm border-slate-900' : 'bg-transparent text-slate-600 border-transparent hover:bg-white hover:text-slate-900 hover:border-slate-300'}`}
            >
              Admin
            </button>
          </div>

          <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="identifier" className="block text-sm font-medium text-slate-700 mb-1.5">Username or Email</label>
              <div className="relative">
                <UserRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  id="identifier"
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter username or email"
                  className="w-full pl-10 pr-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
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
                  className="w-full pl-10 pr-10 py-2.5 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
                <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl btn-brand disabled:opacity-60 text-sm font-semibold transition shadow-sm cursor-pointer disabled:cursor-not-allowed"
            >
              {submitting ? 'Signing in...' : `Sign In as ${portal === 'admin' ? 'Admin' : 'Employee'}`}
            </button>
          </form>

          <div className="mt-4 text-center text-sm">
            <Link to="/forgot-password" className="text-brand font-medium hover:underline">Forgot your password?</Link>
          </div>

          <div className="mt-6 flex items-start gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>Access is managed by administrators. Contact your administrator if you need account or password help.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
