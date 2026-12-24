import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ArrowRight, CalendarOff, CheckCircle2, Clock, FileCheck2, FolderLock, Inbox,
  Play, Receipt, ShieldCheck, Sparkles, UserPlus, Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LoadingSpinner } from '../components/UI';
import { PLANS, TRIAL_DAYS, formatPriceGbp, PlanInfo } from '../config/plans';
import { apiFetch } from '../api/client';
import { PRODUCT_NAME } from '../config/brand';
import { TeamwareLogo } from '../components/TeamwareLogo';
import { DemoPlayer } from '../components/DemoPlayer';

const FEATURES = [
  { icon: UserPlus, title: 'Hiring to onboarding', text: 'Track candidates, schedule interviews, send offer letters and invite new starters — all in one flow.' },
  { icon: Clock, title: 'Attendance & timesheets', text: 'Clock in, breaks, rota and timesheet imports with corrections your managers can approve in seconds.' },
  { icon: CalendarOff, title: 'Leave, sorted', text: 'UK bank holidays built in, clear balances, and one approvals inbox for every request.' },
  { icon: FolderLock, title: 'Documents by year', text: 'Contracts, right-to-work checks and policies filed by employee, year and type — including past years.' },
  { icon: Receipt, title: 'Payslips, published', text: 'Upload payslips and your team views them securely in their own space. No email attachments.' },
  { icon: Inbox, title: 'Nothing slips through', text: 'Visa, passport and probation reminders, overdue tasks and pending approvals in one place.' },
];


export function LandingPage() {
  const { user, loading } = useAuth();
  const [interval, setBillingInterval] = useState<'annual' | 'monthly'>('annual');
  const [plans, setPlans] = useState<PlanInfo[]>(PLANS);

  useEffect(() => {
    apiFetch<{ plans?: PlanInfo[] }>('/api/billing/plans')
      .then((res) => { if (res.plans && res.plans.length > 0) setPlans(res.plans); })
      .catch(() => { /* use built-in launch pricing */ });
  }, []);
  if (loading) return <LoadingSpinner label="Loading…" />;
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-900">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5" aria-label={`${PRODUCT_NAME} home`}>
            <TeamwareLogo size={36} />
          </Link>
          <nav aria-label="Public" className="flex items-center gap-2 sm:gap-3">
            <a href="#demo" className="hidden sm:inline text-sm font-medium text-slate-600 hover:text-slate-900 px-2">Demo</a>
            <a href="#features" className="hidden sm:inline text-sm font-medium text-slate-600 hover:text-slate-900 px-2">Features</a>
            <a href="#plans" className="hidden sm:inline text-sm font-medium text-slate-600 hover:text-slate-900 px-2">Plans</a>
            <Link to="/login" className="btn-secondary !py-2">Sign in</Link>
            <Link to="/signup" className="btn-primary !py-2">Create your company</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(60rem_30rem_at_50%_-10%,var(--brand-soft),transparent)]" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-16 pb-14 sm:pt-24 sm:pb-20 text-center">
            <p className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-600 shadow-sm">
              <Sparkles className="w-3.5 h-3.5 text-brand" /> Teamware · Built for UK companies
            </p>
            <h1 className="mt-6 text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.05] max-w-3xl mx-auto">
              Run your whole team from <span className="text-brand">one simple workspace</span>
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
              Hiring, onboarding, attendance, leave, documents and payslips — one login for owners,
              managers and employees. No portal switching, no spreadsheets, no chasing paper.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link to="/signup" className="btn-primary !px-6 !py-3 !text-base w-full sm:w-auto">
                Create your company <ArrowRight className="w-4 h-4" />
              </Link>
              <a href="#demo" className="btn-secondary !px-6 !py-3 !text-base w-full sm:w-auto">
                <Play className="w-4 h-4 text-brand" /> Watch the demo
              </a>
            </div>
            <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-slate-600">
              {['UK bank holidays included', 'Right-to-work tracking', 'Your brand, your colours', 'Set up in minutes'].map((t) => (
                <li key={t} className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-emerald-600" />{t}</li>
              ))}
            </ul>
          </div>
        </section>

        <section id="features" className="max-w-6xl mx-auto px-4 sm:px-6 pb-16 sm:pb-24">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">Everything HR, A to Z</h2>
          <p className="text-slate-600 text-center mt-2 max-w-xl mx-auto">From the first interview to the last payslip, every record lives with the employee it belongs to.</p>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((f) => (
              <article key={f.title} className="card p-6 hover:shadow-[0_12px_32px_-16px_rgba(16,24,40,0.25)] transition">
                <span className="w-11 h-11 rounded-2xl bg-brand-soft flex items-center justify-center" aria-hidden="true">
                  <f.icon className="w-5 h-5 text-brand" />
                </span>
                <h3 className="mt-4 font-bold text-[17px]">{f.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{f.text}</p>
              </article>
            ))}
          </div>
          <div className="mt-6 card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <span className="w-11 h-11 rounded-2xl bg-emerald-50 flex items-center justify-center shrink-0" aria-hidden="true">
              <ShieldCheck className="w-5 h-5 text-emerald-700" />
            </span>
            <div>
              <h3 className="font-bold text-[17px]">Private by design</h3>
              <p className="text-sm text-slate-600 mt-1">
                Each company's data is kept separate. Employees only ever see their own records,
                managers only their team, and every important action is audit-logged.
              </p>
            </div>
          </div>
        </section>

        <section id="demo" className="max-w-6xl mx-auto px-4 sm:px-6 pb-16 sm:pb-24 scroll-mt-20">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">See Teamware in action</h2>
          <p className="text-slate-600 text-center mt-2 max-w-xl mx-auto">
            Watch the 20-second demo — dashboard, hiring, approvals, documents, My space and support.
          </p>
          <div className="mt-10">
            <DemoPlayer />
          </div>
        </section>

        <section id="plans" className="bg-white border-y border-slate-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">Simple pricing, per employee</h2>
            <p className="text-slate-600 text-center mt-2">
              Start with a {TRIAL_DAYS}-day free trial — no card required. Prices are per employee, per month, in GBP.
            </p>
            <div className="mt-7 flex justify-center" role="group" aria-label="Billing period">
              <div className="inline-flex p-1 rounded-full bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  aria-pressed={interval === 'annual'}
                  onClick={() => setBillingInterval('annual')}
                  className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition ${interval === 'annual' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}
                >
                  Annual <span className="text-emerald-600 font-bold">save ~17%</span>
                </button>
                <button
                  type="button"
                  aria-pressed={interval === 'monthly'}
                  onClick={() => setBillingInterval('monthly')}
                  className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition ${interval === 'monthly' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}
                >
                  Monthly
                </button>
              </div>
            </div>
            <div className="mt-10 grid md:grid-cols-3 gap-4 items-stretch">
              {plans.map((plan) => {
                const featured = plan.id === 'growth';
                const price = interval === 'annual' ? plan.annualPriceGbp : plan.monthlyPriceGbp;
                return (
                  <article key={plan.id} className={`rounded-3xl border p-6 flex flex-col ${featured ? 'border-brand shadow-[0_16px_40px_-16px_rgba(16,24,40,0.3)] relative' : 'border-slate-200 bg-white'}`}>
                    {featured && (
                      <span className="absolute -top-3 left-6 px-2.5 py-0.5 rounded-full bg-brand text-white text-[11px] font-bold uppercase tracking-wide">Most popular</span>
                    )}
                    <h3 className="font-bold text-lg">{plan.name}</h3>
                    <p className="text-sm text-slate-500 mt-0.5">{plan.blurb}</p>
                    <p className="mt-5">
                      <span className="text-4xl font-extrabold tracking-tight">{formatPriceGbp(price)}</span>
                      <span className="text-sm text-slate-500"> / employee / month</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {interval === 'annual' ? 'Billed annually' : 'Billed monthly'} ·{' '}
                      {plan.employeeLimit ? `up to ${plan.employeeLimit} employees` : 'unlimited employees'}
                    </p>
                    <ul className="mt-5 space-y-2.5 text-sm text-slate-700 flex-1">
                      {plan.features.map((point) => (
                        <li key={point} className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />{point}</li>
                      ))}
                    </ul>
                    <Link to="/signup" className={`${featured ? 'btn-primary' : 'btn-secondary'} mt-6 w-full`}>
                      Start {TRIAL_DAYS}-day free trial
                    </Link>
                  </article>
                );
              })}
            </div>
            <p className="text-center text-xs text-slate-500 mt-6">
              Trial includes the Growth plan so you can try everything. Change or cancel your plan any time in Company &amp; billing.
            </p>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 text-center">
          <Users className="w-8 h-8 text-brand mx-auto" aria-hidden="true" />
          <h2 className="mt-4 text-2xl sm:text-3xl font-bold tracking-tight">Your team deserves better than spreadsheets</h2>
          <p className="text-slate-600 mt-2">Create your company, invite your team by email, and you're running.</p>
          <Link to="/signup" className="btn-primary !px-6 !py-3 !text-base mt-7">
            Create your company <ArrowRight className="w-4 h-4" />
          </Link>
          <p className="mt-4 text-xs text-slate-500 flex items-center justify-center gap-1.5">
            <FileCheck2 className="w-3.5 h-3.5" /> 14-day free trial · No card required
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-slate-500">
          <TeamwareLogo size={28} wordmarkClassName="text-[15px]" />
          <span>People management, made simple — for UK companies.</span>
          <span className="flex gap-4">
            <Link to="/help" className="hover:text-slate-900">Help & guides</Link>
            <Link to="/login" className="hover:text-slate-900">Sign in</Link>
            <Link to="/signup" className="hover:text-slate-900">Create company</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
