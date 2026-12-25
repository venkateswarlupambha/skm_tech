import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import {
  ArrowRight, BadgeCheck, CalendarOff, CheckCircle2, ChevronDown, Clock, Database,
  Download, FileCheck2, FolderLock, Inbox, KeyRound, Landmark, LifeBuoy, Lock,
  Play, Receipt, ScrollText, ShieldCheck, Sparkles, Upload, UserPlus, Users, Moon, Sun,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { LoadingSpinner } from '../components/UI';
import { PLANS, TRIAL_DAYS, formatPriceGbp, PlanInfo } from '../config/plans';
import { apiFetch } from '../api/client';
import { PRODUCT_NAME } from '../config/brand';
import { TeamwareLogo, TeamwareMark } from '../components/TeamwareLogo';
import { DemoPlayer } from '../components/DemoPlayer';

/* Trust on this page comes only from real product facts — nothing invented. */

const TRUST_STRIP = [
  'Built for UK companies',
  'Prices in GBP, per employee',
  `${TRIAL_DAYS}-day free trial — no card`,
  'Cancel any time',
  'Export your data any time',
];

const UK_POINTS = [
  { icon: CalendarOff, title: 'UK bank holidays built in', text: 'Leave balances and calendars already know the bank holidays, so nobody has to check a separate list.' },
  { icon: FileCheck2, title: 'Right-to-work checks on file', text: 'Record each check against the employee, with the documents stored alongside their contract.' },
  { icon: BadgeCheck, title: 'Visa & passport expiry alerts', text: 'Expiring visas, passports and probation dates surface on the dashboard before they become a problem.' },
  { icon: ShieldCheck, title: 'GDPR-minded by design', text: 'Employees see only their own records, managers only their team, and access is role-based throughout.' },
  { icon: Receipt, title: 'Payslips without the email trail', text: 'Upload payslips and employees view them securely in their own space. Teamware does not calculate payroll — your existing payroll process stays as it is.' },
  { icon: Landmark, title: 'GBP pricing, UK date formats', text: 'Everything is priced in pounds and written the UK way, from dates to leave conventions.' },
];

const SECURITY_POINTS = [
  { icon: Database, title: 'Your company data stays separate', text: 'Every company is isolated in the database with row-level security, so one company can never see another company’s records.' },
  { icon: KeyRound, title: 'Two-factor authentication', text: 'Owners, admins and employees can protect sign-in with an authenticator app code, plus backup codes.' },
  { icon: Users, title: 'Role-based access', text: 'Owner, admin, manager and employee roles decide exactly who sees what — managers only ever see their own team.' },
  { icon: ScrollText, title: 'Audit log', text: 'Important actions — approvals, document access, support replies, sign-ins — are recorded so you can see what happened.' },
  { icon: Lock, title: 'Secure invites, no shared passwords', text: 'Employees get a private, expiring email link and set their own password. Nobody shares a login.' },
  { icon: Download, title: 'Your data is yours', text: 'Export your company data when you need it, and cancel any time from Company & billing. No lock-in tricks.' },
];

const FAQS = [
  { q: 'How does the free trial work?', a: `Create your company and you get ${TRIAL_DAYS} days on the Growth plan so you can try everything. No card is required to start, and nothing is charged automatically when the trial ends.` },
  { q: 'Do I need a card to sign up?', a: 'No. You only add payment details if you decide to subscribe after the trial.' },
  { q: 'Can I cancel any time?', a: 'Yes. The owner can change or cancel the plan from Company & billing, including through the secure billing portal. Cancelling never deletes your records without you asking.' },
  { q: 'Can I take my data out?', a: 'Yes. Company owners can export company data from inside Teamware, so you are never locked in.' },
  { q: 'Does Teamware calculate payroll?', a: 'No — and we say that plainly. You keep your existing payroll process, upload the payslips, and employees view them securely in Teamware instead of over email.' },
  { q: 'Can I bring our existing employee history?', a: 'Yes. Import employees from a CSV, including people who joined or left years ago, and file past documents by employee and year so history stays organised.' },
  { q: 'How does support work?', a: 'Employees message their own company admin inside Teamware. Company owners and admins contact Teamware support directly, and can escalate an employee issue to us if it turns out to be an app problem.' },
  { q: 'Is our data separated from other companies?', a: 'Yes. Each company’s data is tenant-isolated with database row-level security, role-based access, optional two-factor authentication and an audit log.' },
];

function MockDashboard() {
  return (
    <div className="relative" aria-hidden="true">
      <div className="rounded-3xl border border-slate-200 bg-white shadow-[0_24px_60px_-24px_rgba(16,24,40,0.35)] overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-100 bg-slate-50">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-300" /><span className="w-2.5 h-2.5 rounded-full bg-amber-300" /><span className="w-2.5 h-2.5 rounded-full bg-emerald-300" />
          <span className="ml-2 text-xs font-semibold text-slate-500">Teamware dashboard</span>
        </div>
        <div className="flex">
          <div className="hidden sm:flex w-32 shrink-0 flex-col gap-1 bg-[#101a2e] p-3 text-[11px] font-medium text-slate-300">
            <span className="flex items-center gap-1.5 text-white font-bold mb-2"><TeamwareMark size={18} /> Teamware</span>
            {['Dashboard', 'People', 'Hiring', 'Approvals', 'Documents', 'My space'].map((n, i) => (
              <span key={n} className={`px-2 py-1.5 rounded-lg ${i === 0 ? 'bg-white/15 text-white' : ''}`}>{n}</span>
            ))}
          </div>
          <div className="flex-1 p-4 sm:p-5 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-sm sm:text-base">Good morning 👋</p>
              <span className="text-[11px] px-2 py-1 rounded-full bg-brand-soft text-brand font-bold">Growth trial</span>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3">
              <p className="text-xs font-bold text-rose-700">Visa, passport &amp; probation expiries</p>
              <p className="text-xs text-rose-600 mt-1">A. Patel — visa expires in 10 days</p>
              <p className="text-xs text-amber-700 mt-0.5">J. Smith — probation ends in 45 days</p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[['24', 'Employees'], ['3', 'Approvals'], ['96%', 'Attendance']].map(([v, l]) => (
                <div key={l} className="rounded-2xl bg-slate-50 border border-slate-100 py-3">
                  <p className="font-extrabold text-base sm:text-lg">{v}</p><p className="text-[11px] text-slate-500">{l}</p>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {[['Leave request approved', 'w-4/5 bg-emerald-400'], ['Offer letter sent', 'w-3/5 bg-indigo-400'], ['Payslips published', 'w-2/3 bg-sky-400']].map(([label, bar]) => (
                <div key={label}>
                  <p className="text-[11px] text-slate-500 mb-1">{label}</p>
                  <div className="h-1.5 rounded-full bg-slate-100"><div className={`h-full rounded-full ${bar}`} /></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="absolute -bottom-4 -left-2 sm:-left-6 flex items-center gap-2 rounded-2xl bg-white border border-slate-200 shadow-lg px-3 py-2">
        <ShieldCheck className="w-4 h-4 text-emerald-600" />
        <span className="text-xs font-semibold">2FA &amp; audit log on</span>
      </div>
      <div className="absolute -top-4 -right-2 sm:-right-4 flex items-center gap-2 rounded-2xl bg-white border border-slate-200 shadow-lg px-3 py-2">
        <CheckCircle2 className="w-4 h-4 text-brand" />
        <span className="text-xs font-semibold">No card to start</span>
      </div>
    </div>
  );
}

function FeatureRow({ icon: Icon, eyebrow, title, text, points, visual, flip = false }: {
  icon: React.ElementType; eyebrow: string; title: string; text: string; points: string[]; visual: React.ReactNode; flip?: boolean;
}) {
  return (
    <div className={`grid lg:grid-cols-2 gap-8 lg:gap-14 items-center ${flip ? 'lg:[&>*:first-child]:order-2' : ''}`}>
      <div>
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand">
          <Icon className="w-4 h-4" /> {eyebrow}
        </p>
        <h3 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight">{title}</h3>
        <p className="mt-3 text-slate-600 leading-relaxed">{text}</p>
        <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
          {points.map((p) => (
            <li key={p} className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />{p}</li>
          ))}
        </ul>
      </div>
      <div aria-hidden="true" className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-[0_16px_40px_-20px_rgba(16,24,40,0.3)]">{visual}</div>
    </div>
  );
}

const pill = 'px-2.5 py-1 rounded-full text-[11px] font-bold';

export function LandingPage() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const [interval, setBillingInterval] = useState<'annual' | 'monthly'>('annual');
  const [plans, setPlans] = useState<PlanInfo[]>(PLANS);

  useEffect(() => {
    apiFetch<{ plans?: PlanInfo[] }>('/api/billing/plans')
      .then((res) => { if (res.plans && res.plans.length > 0) setPlans(res.plans); })
      .catch(() => { /* use built-in launch pricing */ });
  }, []);

  useEffect(() => {
    if (location.pathname === '/pricing') {
      document.getElementById('plans')?.scrollIntoView();
    }
  }, [location.pathname]);

  if (loading) return <LoadingSpinner label="Loading…" />;
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-900">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label={`${PRODUCT_NAME} home`}>
            <TeamwareLogo size={36} />
          </Link>
          <nav aria-label="Public" className="flex items-center gap-1 sm:gap-3">
            {[['#features', 'Features'], ['#uk', 'For UK companies'], ['#security', 'Security'], ['#demo', 'Demo'], ['#plans', 'Pricing'], ['#faq', 'FAQ']].map(([href, label]) => (
              <a key={href} href={href} className="hidden lg:inline text-sm font-medium text-slate-600 hover:text-slate-900 px-2">{label}</a>
            ))}
            <ThemeToggleButton />
            <Link to="/login" className="btn-secondary !py-2">Sign in</Link>
            <Link to="/signup" className="btn-primary !py-2 whitespace-nowrap">Start free trial</Link>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(60rem_30rem_at_50%_-10%,var(--brand-soft),transparent)]" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-16 sm:pt-20 sm:pb-20 grid lg:grid-cols-2 gap-12 items-center">
            <div className="text-center lg:text-left">
              <p className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-600 shadow-sm">
                <Sparkles className="w-3.5 h-3.5 text-brand" /> Teamware · People management, made simple
              </p>
              <h1 className="mt-6 text-4xl sm:text-5xl xl:text-6xl font-extrabold tracking-tight leading-[1.05]">
                Run your whole team from <span className="text-brand">one simple workspace</span>
              </h1>
              <p className="mt-5 text-base sm:text-lg text-slate-600 max-w-xl mx-auto lg:mx-0">
                Hiring, onboarding, attendance, leave, documents and payslips for UK companies —
                one login for owners, managers and employees. No portal switching, no spreadsheets,
                no chasing paper.
              </p>
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3">
                <Link to="/signup" className="btn-primary !px-6 !py-3 !text-base w-full sm:w-auto">
                  Start {TRIAL_DAYS}-day free trial <ArrowRight className="w-4 h-4" />
                </Link>
                <a href="#demo" className="btn-secondary !px-6 !py-3 !text-base w-full sm:w-auto">
                  <Play className="w-4 h-4 text-brand" /> Watch the demo
                </a>
              </div>
              <p className="mt-4 text-sm text-slate-500">No card required · Set up in minutes · Cancel any time</p>
            </div>
            <MockDashboard />
          </div>
          <div className="relative border-y border-slate-200 bg-white">
            <ul className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap justify-center gap-x-7 gap-y-2 text-sm font-medium text-slate-600">
              {TRUST_STRIP.map((t) => (
                <li key={t} className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-emerald-600" />{t}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Built for UK companies */}
        <section id="uk" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 scroll-mt-20">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">Built for UK companies</h2>
          <p className="text-slate-600 text-center mt-2 max-w-2xl mx-auto">
            Not a generic tool with a pound sign added — the details UK employers actually deal with are already in.
          </p>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {UK_POINTS.map((f) => (
              <article key={f.title} className="card p-6 hover:shadow-[0_12px_32px_-16px_rgba(16,24,40,0.25)] transition">
                <span className="w-11 h-11 rounded-2xl bg-brand-soft flex items-center justify-center" aria-hidden="true">
                  <f.icon className="w-5 h-5 text-brand" />
                </span>
                <h3 className="mt-4 font-bold text-[17px]">{f.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{f.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Features with visuals */}
        <section id="features" className="bg-white border-y border-slate-200 scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 space-y-16 sm:space-y-20">
            <div className="text-center">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Everything HR, A to Z</h2>
              <p className="text-slate-600 mt-2 max-w-xl mx-auto">From the first interview to the last payslip, every record lives with the employee it belongs to.</p>
            </div>

            <FeatureRow
              icon={UserPlus} eyebrow="Hiring to onboarding"
              title="From candidate to employee in one click"
              text="Track candidates through screening, interviews and offers. When you hire, Teamware creates the employee record, sends a secure invite, starts onboarding and can file the offer letter — no re-typing the same details three times."
              points={['Interview scheduling with emailed invitations', 'Offer letters generated and filed automatically', 'Secure email invite — employees set their own password']}
              visual={(
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {['Applied', 'Screening', 'Interview', 'Offer', 'Hired'].map((s, i) => (
                      <span key={s} className={`${pill} ${i === 4 ? 'bg-emerald-100 text-emerald-700' : i === 3 ? 'bg-brand-soft text-brand' : 'bg-slate-100 text-slate-600'}`}>{s}</span>
                    ))}
                  </div>
                  {[['Priya K.', 'Interview · Tue 10:30'], ['Tom B.', 'Offer sent'], ['Aisha R.', 'Hired — invite emailed']].map(([n, s]) => (
                    <div key={n} className="flex items-center justify-between rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3">
                      <span className="font-semibold text-sm">{n}</span><span className="text-xs text-slate-500">{s}</span>
                    </div>
                  ))}
                  <p className="text-sm font-bold text-brand">Convert to employee →</p>
                </div>
              )}
            />

            <FeatureRow
              flip
              icon={Inbox} eyebrow="Approvals & reminders"
              title="Nothing slips through"
              text="Leave, timesheet corrections, document checks and tasks land in one approvals inbox. Visa, passport and probation expiries are flagged on the dashboard with clear countdowns, so deadlines never surprise you."
              points={['Approve or reject without leaving the inbox', 'Expiry alerts colour-coded by urgency', 'Managers see only their team’s requests']}
              visual={(
                <div className="space-y-3">
                  {[['Leave · 3 days', 'Approve', 'bg-emerald-600'], ['Timesheet correction', 'Approve', 'bg-emerald-600'], ['Visa expires in 10 days', 'View', 'bg-rose-600']].map(([label, action, colour]) => (
                    <div key={label} className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3">
                      <span className="font-semibold text-sm">{label}</span>
                      <span className={`px-3 py-1.5 rounded-lg text-white text-xs font-bold ${colour}`}>{action}</span>
                    </div>
                  ))}
                  <p className="text-xs text-slate-500 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Reminders go out before dates expire — not after.</p>
                </div>
              )}
            />

            <FeatureRow
              icon={FolderLock} eyebrow="Documents & payslips"
              title="Years of records, filed properly"
              text="Contracts, right-to-work checks, policies and payslips are organised by employee, then year, then type — including past years. Employees view their own payslips securely instead of receiving attachments by email."
              points={['Backdate documents into the right year folder', 'Typed-name acceptance recorded with an audit trail', 'Import historical employees from CSV, leavers included']}
              visual={(
                <div className="space-y-2 text-sm">
                  <p className="font-bold">A. Patel</p>
                  {[['2026', 'Contract · Right-to-work · Payslips'], ['2025', 'Payslips · Policy acceptance'], ['2024', 'Contract · Payslips']].map(([year, items]) => (
                    <div key={year} className="flex items-center gap-3 rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3">
                      <FolderLock className="w-4 h-4 text-brand shrink-0" />
                      <span className="font-bold">{year}</span><span className="text-xs text-slate-500 truncate">{items}</span>
                    </div>
                  ))}
                </div>
              )}
            />

            <FeatureRow
              flip
              icon={LifeBuoy} eyebrow="Support, routed properly"
              title="Help goes to the right place"
              text="An employee’s question goes to their own company admin — not to a stranger. If the owner or admin hits an app problem, they contact Teamware support directly and can escalate an employee issue to us."
              points={['Employees message their company admin in-app', 'Owners contact Teamware support with screenshots attached', 'Ticket status and replies tracked in one place']}
              visual={(
                <div className="space-y-3 text-sm">
                  <div className="rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3">
                    <p className="font-semibold">Employee → Company admin</p>
                    <p className="text-xs text-slate-500 mt-0.5">“My leave balance looks wrong”</p>
                  </div>
                  <div className="rounded-2xl bg-brand-soft border border-indigo-100 px-4 py-3">
                    <p className="font-semibold">Company owner → Teamware support</p>
                    <p className="text-xs text-slate-600 mt-0.5">“Billing page question” · In progress</p>
                  </div>
                </div>
              )}
            />
          </div>
        </section>

        {/* Demo */}
        <section id="demo" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 scroll-mt-20">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">See Teamware in action</h2>
          <p className="text-slate-600 text-center mt-2 max-w-xl mx-auto">
            Watch the 20-second demo — dashboard, hiring, approvals, documents, My space and support.
          </p>
          <div className="mt-10"><DemoPlayer /></div>
        </section>

        {/* How it works */}
        <section className="bg-white border-y border-slate-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">Up and running in three steps</h2>
            <div className="mt-10 grid md:grid-cols-3 gap-4">
              {[
                { n: '1', icon: Sparkles, title: 'Create your company', text: `Sign up, name your company and start your ${TRIAL_DAYS}-day free trial. UK defaults — bank holidays, GBP, date formats — are already set.` },
                { n: '2', icon: Upload, title: 'Add your team', text: 'Invite people by secure email link, or import your existing employees and history from a CSV.' },
                { n: '3', icon: Users, title: 'Run everything in one place', text: 'Hiring, attendance, leave, documents and payslips — with your logo and brand colour in your workspace.' },
              ].map((s) => (
                <article key={s.n} className="card p-6 relative">
                  <span className="absolute top-5 right-6 text-4xl font-extrabold text-slate-100" aria-hidden="true">{s.n}</span>
                  <span className="w-11 h-11 rounded-2xl bg-brand-soft flex items-center justify-center" aria-hidden="true"><s.icon className="w-5 h-5 text-brand" /></span>
                  <h3 className="mt-4 font-bold text-[17px]">{s.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{s.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Security */}
        <section id="security" className="bg-[#101a2e] text-white scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
            <p className="text-center inline-flex w-full justify-center items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-300">
              <ShieldCheck className="w-4 h-4" /> Security &amp; privacy
            </p>
            <h2 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-center">Your people data, protected properly</h2>
            <p className="text-slate-300 text-center mt-2 max-w-2xl mx-auto">
              Employee records are sensitive. Teamware is built so the right people see the right records — and nobody else sees anything.
            </p>
            <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {SECURITY_POINTS.map((f) => (
                <article key={f.title} className="rounded-3xl border border-white/10 bg-white/5 p-6">
                  <span className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center" aria-hidden="true">
                    <f.icon className="w-5 h-5 text-indigo-300" />
                  </span>
                  <h3 className="mt-4 font-bold text-[17px]">{f.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">{f.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="plans" className="bg-white border-b border-slate-200 scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">Simple pricing, per employee</h2>
            <p className="text-slate-600 text-center mt-2">
              Start with a {TRIAL_DAYS}-day free trial — no card required. Prices are per employee, per month, in GBP.
            </p>
            <div className="mt-7 flex justify-center" role="group" aria-label="Billing period">
              <div className="inline-flex p-1 rounded-full bg-slate-100 border border-slate-200">
                <button type="button" aria-pressed={interval === 'annual'} onClick={() => setBillingInterval('annual')}
                  className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition ${interval === 'annual' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>
                  Annual <span className="text-emerald-600 font-bold">save ~17%</span>
                </button>
                <button type="button" aria-pressed={interval === 'monthly'} onClick={() => setBillingInterval('monthly')}
                  className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition ${interval === 'monthly' ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>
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
                      <span className="absolute -top-3 left-6 px-2.5 py-0.5 rounded-full bg-brand text-white text-[11px] font-bold uppercase tracking-wide">Trial plan</span>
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

        {/* FAQ */}
        <section id="faq" className="max-w-3xl mx-auto px-4 sm:px-6 py-16 sm:py-20 scroll-mt-20">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-center">Questions, answered honestly</h2>
          <p className="text-slate-600 text-center mt-2">Including what Teamware does not do.</p>
          <div className="mt-10 space-y-3">
            {FAQS.map((f) => (
              <details key={f.q} className="card group px-5 sm:px-6 py-4">
                <summary className="flex items-center justify-between gap-3 font-bold cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown className="w-5 h-5 text-slate-400 shrink-0 transition group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="text-center text-sm text-slate-500 mt-8">
            Still unsure? Read the <Link to="/help" className="font-semibold text-brand hover:underline">Help &amp; guides</Link> — every feature is documented inside Teamware.
          </p>
        </section>

        {/* Final CTA */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-16 sm:pb-20">
          <div className="rounded-[2rem] bg-[#101a2e] text-white text-center px-6 py-14 sm:py-16 relative overflow-hidden">
            <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(40rem_18rem_at_50%_-20%,rgba(99,102,241,0.45),transparent)]" />
            <div className="relative">
              <Users className="w-8 h-8 text-indigo-300 mx-auto" aria-hidden="true" />
              <h2 className="mt-4 text-2xl sm:text-4xl font-extrabold tracking-tight">Your team deserves better than spreadsheets</h2>
              <p className="text-slate-300 mt-3 max-w-xl mx-auto">
                Create your company, invite your team by email, and you're running — with {TRIAL_DAYS} days free to decide.
              </p>
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Link to="/signup" className="btn-primary !px-6 !py-3 !text-base w-full sm:w-auto">
                  Start {TRIAL_DAYS}-day free trial <ArrowRight className="w-4 h-4" />
                </Link>
                <a href="#demo" className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-[0.625rem] border border-white/25 font-semibold hover:bg-white/10 transition w-full sm:w-auto">
                  <Play className="w-4 h-4" /> Watch the demo
                </a>
              </div>
              <p className="mt-5 text-xs text-slate-400 flex items-center justify-center gap-1.5">
                <FileCheck2 className="w-3.5 h-3.5" /> {TRIAL_DAYS}-day free trial · No card required · Cancel any time
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 grid gap-8 sm:grid-cols-[1fr_auto] items-start">
          <div>
            <TeamwareLogo size={30} wordmarkClassName="text-base" />
            <p className="text-sm text-slate-500 mt-3 max-w-sm">
              People management, made simple — for UK companies. Hiring to payslips in one workspace.
            </p>
            <p className="text-xs text-slate-400 mt-3">
              Company owners and admins can contact Teamware support from inside the app.
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-500">
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#security" className="hover:text-slate-900">Security</a>
            <Link to="/pricing" className="hover:text-slate-900">Pricing</Link>
            <Link to="/help" className="hover:text-slate-900">Help &amp; guides</Link>
            <Link to="/login" className="hover:text-slate-900">Sign in</Link>
            <Link to="/signup" className="hover:text-slate-900">Start free trial</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}


function ThemeToggleButton() {
  const { resolved, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      title={resolved === 'dark' ? 'Light mode' : 'Dark mode'}
      className="p-2.5 rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
    >
      {resolved === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
    </button>
  );
}
