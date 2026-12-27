import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CalendarOff, Check, CheckCircle2, ChevronDown, Download,
  FileCheck2, FolderLock, Inbox, KeyRound, Landmark, LifeBuoy, Lock, Minus, Play,
  ReceiptPoundSterling as Receipt, ScrollText, ShieldCheck, Upload, UserPlus, Users, X,
} from 'lucide-react';
import '@fontsource-variable/source-serif-4';
import { useAuth } from '../context/AuthContext';
import { LoadingSpinner } from '../components/UI';
import { PLANS, TRIAL_DAYS, formatPriceGbp, PlanInfo } from '../config/plans';
import { apiFetch } from '../api/client';
import { LEGAL, PRODUCT_NAME } from '../config/brand';
import { TeamwareLogo } from '../components/TeamwareLogo';
import { DemoPlayer } from '../components/DemoPlayer';
import { useFreeMode } from '../hooks/useFreeMode';

/*
 * Public landing page.
 * Trust here comes only from real product facts — nothing invented: no fake
 * customer logos, ratings or user counts.
 *
 * Palette (colour carries meaning, not decoration):
 *   ink      #13213b        text and headings
 *   paper    #f5f7fa        page background, white panels on top
 *   brand    var(--brand)   actions (#4f46e5, matches the logo and app)
 *   verified #157f5b        ticks for things that are checked/true
 *   expiry   amber          only for expiry warnings
 * Headings use Source Serif 4, self-hosted (no third-party font requests).
 */

const serif = { fontFamily: '"Source Serif 4 Variable", Georgia, serif' } as const;
const INK = '#13213b';

const TRUST_FACTS = [
  'Built for UK employers',
  ...(LEGAL.dataRegion ? [`Data stored in ${LEGAL.dataRegion}`] : []),
  'Each company’s data kept separate',
  'Two-factor sign-in',
  'Export your data any time',
];

const DOES = [
  'Keeps every company’s records separate in the database',
  'Shows managers only their own team',
  'Records important actions in an audit log',
  'Lets you export your company data whenever you want',
  'Lets owners cancel from Company & billing',
];

const DOESNT = [
  'Ask for a card to start the trial',
  'Charge you automatically when the trial ends',
  'Calculate payroll — you keep your payroll process',
  'Make staff share logins — everyone sets their own password',
  'Delete your records when you cancel, unless you ask',
];

const DOESNT_FREE = [
  'Ask for a card — Teamware is free right now',
  'Charge you anything unless the owner chooses a paid plan',
  'Calculate payroll — you keep your payroll process',
  'Make staff share logins — everyone sets their own password',
  'Delete your records unless you ask',
];

const FREE_INCLUDES = [
  'Unlimited employees', 'Hiring & onboarding', 'Approvals & reminders', 'Attendance, rota & timesheets',
  'Leave & UK bank holidays', 'Documents & payslips', 'Reports & audit log', 'Historical CSV import',
  'Two-factor sign-in', 'Your logo and colours',
];

type Access = 'yes' | 'no' | 'team';
const ACCESS: { role: string; own: Access; team: Access; all: Access }[] = [
  { role: 'Employee', own: 'yes', team: 'no', all: 'no' },
  { role: 'Manager', own: 'yes', team: 'team', all: 'no' },
  { role: 'Admin', own: 'yes', team: 'yes', all: 'yes' },
  { role: 'Owner', own: 'yes', team: 'yes', all: 'yes' },
];

const UK_POINTS = [
  { icon: CalendarOff, title: 'UK bank holidays built in', text: 'Leave balances and calendars already know the bank holidays.' },
  { icon: FileCheck2, title: 'Right-to-work checks on file', text: 'Record each check against the employee, with the documents beside their contract.' },
  { icon: AlertTriangle, title: 'Visa and passport expiry alerts', text: 'Expiring visas, passports and probation dates show on the dashboard well before the date.' },
  { icon: Receipt, title: 'Payslips without the email trail', text: 'Upload payslips; employees view them in their own space. Your payroll process stays as it is.' },
  { icon: Landmark, title: 'Pounds and UK date formats', text: 'Pounds, UK date formats and UK leave conventions throughout the app.' },
  { icon: ShieldCheck, title: 'GDPR-minded by design', text: 'Role-based access throughout: people see only what their role needs.' },
];

const SECURITY_POINTS = [
  { icon: KeyRound, title: 'Two-factor authentication', text: 'Protect sign-in with an authenticator app code, with backup codes.' },
  { icon: ScrollText, title: 'Audit log', text: 'Approvals, document access, support replies and sign-ins are recorded.' },
  { icon: Lock, title: 'Private, expiring invites', text: 'Employees get their own email link and set their own password.' },
  { icon: Download, title: 'Your data is yours', text: 'Export company data any time. No lock-in.' },
];

const FREE_FAQS_TOP = [
  { q: 'Is Teamware really free?', a: 'Yes. Right now every feature is free, with unlimited employees and no card. Nothing is ever charged unless the company owner chooses a paid plan.' },
];

const FAQS = [
  { q: 'How does the free trial work?', a: `Create your company and you get ${TRIAL_DAYS} days on the Growth plan so you can try everything. No card is required to start, and nothing is charged automatically when the trial ends.` },
  { q: 'Do I need a card to sign up?', a: 'No. You only add payment details if you decide to subscribe after the trial.' },
  { q: 'Can I cancel any time?', a: 'Yes. The owner can change or cancel the plan from Company & billing, including through the secure billing portal. Cancelling never deletes your records without you asking.' },
  { q: 'Can I take my data out?', a: 'Yes. Company owners can export company data from inside Teamware, so you are never locked in.' },
  { q: 'Does Teamware calculate payroll?', a: 'No. You keep your existing payroll process, upload the payslips, and employees view them securely in Teamware instead of over email.' },
  { q: 'Can I bring our existing employee history?', a: 'Yes. Import employees from a CSV, including people who joined or left years ago, and file past documents by employee and year.' },
  { q: 'How does support work?', a: 'Employees message their own company admin inside Teamware. Company owners and admins contact Teamware support directly, and can escalate an employee issue to us if it turns out to be an app problem.' },
  ...(LEGAL.dataRegion ? [{ q: 'Where is our data stored?', a: `Customer data is hosted in ${LEGAL.dataRegion}.` }] : []),
  { q: 'Is our data separated from other companies?', a: 'Yes. Each company’s data is isolated with database row-level security, role-based access, optional two-factor authentication and an audit log.' },
];

/* ---------- Hero visual: one realistic employee record ---------- */

function RecordCard() {
  return (
    <figure aria-label="Example employee record in Teamware" className="relative" style={{ color: INK }}>
      <div className="rounded-xl bg-white ring-1 ring-white/10 shadow-[0_40px_80px_-24px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-[#dfe4ec]">
          <span className="w-11 h-11 rounded-full bg-[#e8eaff] text-[#3730a3] font-bold flex items-center justify-center shrink-0" aria-hidden="true">AP</span>
          <div className="min-w-0">
            <p className="font-semibold" style={{ color: INK }}>Aisha Patel</p>
            <p className="text-sm text-slate-500">Care Assistant, Operations</p>
          </div>
          <span className="ml-auto text-xs font-semibold px-2 py-1 rounded-md bg-[#e7f4ee] text-[#157f5b]">Active</span>
        </div>
        <ul className="divide-y divide-[#eef1f5] text-sm">
          <li className="flex items-start gap-3 px-5 py-3.5">
            <CheckCircle2 className="w-5 h-5 text-[#157f5b] shrink-0 mt-px" aria-hidden="true" />
            <div><p className="font-medium" style={{ color: INK }}>Right-to-work check recorded</p><p className="text-slate-500">Document on file with her contract</p></div>
          </li>
          <li className="flex items-start gap-3 px-5 py-3.5 bg-[#fffbeb]">
            <AlertTriangle className="w-5 h-5 text-[#b45309] shrink-0 mt-px" aria-hidden="true" />
            <div><p className="font-medium text-[#92400e]">Visa expires in 10 days</p><p className="text-[#a16207]">Flagged on the dashboard and in Approvals</p></div>
          </li>
          <li className="flex items-start gap-3 px-5 py-3.5">
            <CheckCircle2 className="w-5 h-5 text-[#157f5b] shrink-0 mt-px" aria-hidden="true" />
            <div><p className="font-medium" style={{ color: INK }}>Contract accepted</p><p className="text-slate-500">Typed-name acceptance in the audit log</p></div>
          </li>
          <li className="flex items-start gap-3 px-5 py-3.5">
            <Receipt className="w-5 h-5 text-slate-400 shrink-0 mt-px" aria-hidden="true" />
            <div><p className="font-medium" style={{ color: INK }}>December payslip published</p><p className="text-slate-500">She views it in her own space</p></div>
          </li>
        </ul>
      </div>
      <div className="relative z-10 -mt-3 ml-4 sm:ml-8 inline-flex items-center gap-2.5 rounded-lg bg-white px-4 py-3 shadow-[0_20px_40px_-12px_rgba(0,0,0,0.5)] border border-[#dfe4ec] text-sm">
        <span className="w-7 h-7 rounded-full bg-[#e7f4ee] flex items-center justify-center shrink-0" aria-hidden="true"><Lock className="w-3.5 h-3.5 text-[#157f5b]" /></span>
        <span className="font-medium">Visible to Aisha, her manager and your admins only</span>
      </div>
      <figcaption className="sr-only">Example data for illustration.</figcaption>
    </figure>
  );
}

/* ---------- Feature row ---------- */

function FeatureRow({ icon: Icon, title, text, points, visual, flip = false }: {
  icon: React.ElementType; title: string; text: string; points: string[]; visual: React.ReactNode; flip?: boolean;
}) {
  return (
    <div className={`grid lg:grid-cols-2 gap-8 lg:gap-16 items-center [&>*]:min-w-0 ${flip ? 'lg:[&>*:first-child]:order-2' : ''}`}>
      <div>
        <span className="w-10 h-10 rounded-lg bg-[#eef0ff] flex items-center justify-center" aria-hidden="true">
          <Icon className="w-5 h-5 text-brand" />
        </span>
        <h3 className="mt-4 text-[26px] sm:text-3xl font-semibold leading-tight" style={{ ...serif, color: INK }}>{title}</h3>
        <p className="mt-3 text-[17px] text-slate-600 leading-relaxed max-w-[34rem]">{text}</p>
        <ul className="mt-5 space-y-2.5 text-[15px] text-slate-700">
          {points.map((p) => (
            <li key={p} className="flex gap-2.5"><Check className="w-4 h-4 text-[#157f5b] mt-1 shrink-0" aria-hidden="true" />{p}</li>
          ))}
        </ul>
      </div>
      <div aria-hidden="true" className="rounded-2xl bg-[#e9edf6] p-4 sm:p-8">
        <div className="rounded-xl bg-white p-5 sm:p-6 shadow-[0_20px_40px_-20px_rgba(19,33,59,0.35)]">{visual}</div>
      </div>
    </div>
  );
}

function AccessCell({ value }: { value: Access }) {
  if (value === 'yes') return <span className="inline-flex items-center gap-1.5 text-[#157f5b] font-medium"><Check className="w-4 h-4" aria-hidden="true" />Yes</span>;
  if (value === 'team') return <span className="inline-flex items-center gap-1.5 text-[#157f5b] font-medium"><Check className="w-4 h-4" aria-hidden="true" />Own team</span>;
  return <span className="inline-flex items-center gap-1.5 text-slate-400"><Minus className="w-4 h-4" aria-hidden="true" />No</span>;
}

/** Registered company details — each part shows only once it is filled in (config/brand.ts). */
function LegalLine() {
  const parts = [
    LEGAL.companyName && `${PRODUCT_NAME} is operated by ${LEGAL.companyName}`,
    LEGAL.companyNumber && `Company no. ${LEGAL.companyNumber}`,
    LEGAL.registeredAddress && `Registered office: ${LEGAL.registeredAddress}`,
    LEGAL.icoNumber && `ICO registration ${LEGAL.icoNumber}`,
  ].filter(Boolean) as string[];
  if (parts.length === 0) return null;
  return (
    <ul className="text-xs text-slate-400 mt-3 max-w-xl space-y-0.5">
      {parts.map((p) => <li key={p}>{p}</li>)}
    </ul>
  );
}

const sectionTitle = 'text-[30px] sm:text-[38px] font-semibold leading-[1.15] tracking-[-0.01em]';
const btnBase = 'inline-flex items-center justify-center gap-2 font-semibold text-sm rounded-[0.625rem] min-h-10 py-[0.5625rem] px-4 whitespace-nowrap transition-colors';
/** Primary action on navy: white button, navy text. */
const lightBtn = `${btnBase} bg-white text-[#0b1a33] hover:bg-[#e8ecf5] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.5)]`;
/** Secondary action on navy: outline. */
const darkGhostBtn = `${btnBase} text-white border border-white/25 hover:bg-white/10`;

export function LandingPage() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const [interval, setBillingInterval] = useState<'annual' | 'monthly'>('annual');
  const [plans, setPlans] = useState<PlanInfo[]>(PLANS);
  const free = useFreeMode();
  const faqs = free ? [...FREE_FAQS_TOP, ...FAQS.slice(3)] : FAQS;
  const ctaLabel = free ? 'Create your free account' : `Start ${TRIAL_DAYS}-day free trial`;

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
    <div className="min-h-screen bg-[#f5f7fa]" style={{ color: INK }}>
      <header className="sticky top-0 z-30 bg-[#0b1a33]/95 backdrop-blur border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center shrink-0" aria-label={`${PRODUCT_NAME} home`}>
            <TeamwareLogo size={34} dark />
          </Link>
          <nav aria-label="Public" className="flex items-center gap-1 sm:gap-2">
            {[['#features', 'Features'], ['#trust', 'Security'], ['#plans', 'Pricing'], ['#faq', 'FAQ']].map(([href, label]) => (
              <a key={href} href={href} className="hidden md:inline text-[15px] font-medium text-slate-300 hover:text-white px-3 py-2 rounded-md">{label}</a>
            ))}
            <Link to="/login" className={`${darkGhostBtn} !py-2 !px-3 sm:!px-4`}>Sign in</Link>
            <Link to="/signup" className={`${lightBtn} !py-2 !px-3 sm:!px-4`}>{free ? 'Get started free' : 'Start free trial'}</Link>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero — dark navy */}
        <section className="relative overflow-hidden bg-[#0b1a33] text-white">
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              backgroundImage: 'radial-gradient(rgba(148,163,184,0.18) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
              maskImage: 'linear-gradient(to bottom, #000 30%, transparent 95%)',
              WebkitMaskImage: 'linear-gradient(to bottom, #000 30%, transparent 95%)',
            }}
          />
          <div aria-hidden="true" className="absolute right-[-10%] top-[8%] w-[560px] h-[560px] rounded-full bg-[#4f46e5] opacity-30 blur-[130px]" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-14 sm:pt-24 sm:pb-20 grid lg:grid-cols-[1.05fr_1fr] gap-12 lg:gap-16 items-center">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-sm text-slate-200">
                <ShieldCheck className="w-4 h-4 text-[#5eead4]" aria-hidden="true" /> HR records for UK employers
              </p>
              <h1 className="mt-6 text-[40px] sm:text-[54px] xl:text-[62px] font-semibold leading-[1.05] tracking-[-0.015em]" style={serif}>
                Your staff records, kept right and kept private.
              </h1>
              <p className="mt-6 text-lg sm:text-xl text-slate-300 leading-relaxed max-w-[36rem]">
                Hiring, right-to-work checks, leave, documents and payslips in one secure workspace
                for owners, managers and staff.
              </p>
              <div className="mt-9 flex flex-col sm:flex-row gap-3">
                <Link to="/signup" className={`${lightBtn} !px-6 !py-3 !text-base`}>
                  {ctaLabel} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <a href="#demo" className={`${darkGhostBtn} !px-6 !py-3 !text-base`}>
                  <Play className="w-4 h-4" aria-hidden="true" /> Watch the 20-second demo
                </a>
              </div>
              <p className="mt-4 text-[15px] text-slate-400">{free ? 'Free to use. No card needed.' : 'No card needed to start. Cancel any time.'}</p>
            </div>
            <RecordCard />
          </div>

          {/* Trust facts */}
          <div className="relative border-t border-white/10">
            <ul aria-label="Key facts" className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap gap-x-8 gap-y-3 text-[15px] font-medium text-slate-200">
              {TRUST_FACTS.map((t) => (
                <li key={t} className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-[#5eead4]" aria-hidden="true" />{t}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Plain facts: does / doesn't */}
        <section id="trust" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 scroll-mt-20">
          <div className="max-w-2xl">
            <h2 className={sectionTitle} style={serif}>The plain facts, before you sign up</h2>
            <p className="mt-4 text-[17px] text-slate-600 leading-relaxed">
              Employee records are sensitive. Here is exactly what Teamware does with yours, and what it doesn’t.
            </p>
          </div>
          <div className="mt-10 grid md:grid-cols-2 rounded-xl border border-[#dfe4ec] bg-white overflow-hidden">
            <div className="p-6 sm:p-8">
              <h3 className="text-lg font-semibold flex items-center gap-2.5"><span className="w-7 h-7 rounded-full bg-[#e7f4ee] flex items-center justify-center"><Check className="w-4 h-4 text-[#157f5b]" aria-hidden="true" /></span>Teamware does</h3>
              <ul className="mt-5 space-y-3.5 text-[16px] text-slate-700">
                {DOES.map((d) => <li key={d} className="flex gap-3"><Check className="w-4 h-4 text-[#157f5b] mt-1 shrink-0" aria-hidden="true" />{d}</li>)}
              </ul>
            </div>
            <div className="p-6 sm:p-8 border-t md:border-t-0 md:border-l border-[#dfe4ec] bg-[#fafbfc]">
              <h3 className="text-lg font-semibold flex items-center gap-2.5"><span className="w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center"><X className="w-4 h-4 text-slate-600" aria-hidden="true" /></span>Teamware doesn’t</h3>
              <ul className="mt-5 space-y-3.5 text-[16px] text-slate-700">
                {(free ? DOESNT_FREE : DOESNT).map((d) => <li key={d} className="flex gap-3"><X className="w-4 h-4 text-slate-400 mt-1 shrink-0" aria-hidden="true" />{d}</li>)}
              </ul>
            </div>
          </div>

        </section>

        {/* Who can see what — dark band */}
        <section aria-labelledby="access-title" className="bg-[#0b1a33] text-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 grid lg:grid-cols-[1fr_1.4fr] gap-10 lg:gap-14 items-start">
            <div>
              <h2 id="access-title" className={sectionTitle} style={serif}>Who can see what</h2>
              <p className="mt-4 text-[17px] text-slate-300 leading-relaxed">
                Access follows each person’s role. Nobody outside your company can see your records,
                and every company is kept separate with database row-level security.
              </p>
              <ul className="mt-8 grid sm:grid-cols-2 gap-x-6 gap-y-6">
                {SECURITY_POINTS.map((s) => (
                  <li key={s.title} className="flex gap-3">
                    <span className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0" aria-hidden="true"><s.icon className="w-[18px] h-[18px] text-[#a5b4fc]" /></span>
                    <div><p className="font-semibold text-[15px]">{s.title}</p><p className="text-sm text-slate-400 mt-0.5 leading-relaxed">{s.text}</p></div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl bg-white overflow-x-auto shadow-[0_30px_60px_-20px_rgba(0,0,0,0.5)]" style={{ color: INK }}>
              <table className="w-full text-[15px]">
                <caption className="sr-only">Which roles can see which employee records</caption>
                <thead>
                  <tr className="text-left text-sm text-slate-500 border-b border-[#dfe4ec] bg-[#f8fafc]">
                    <th scope="col" className="font-medium px-3 sm:px-5 py-3.5">Role</th>
                    <th scope="col" className="font-medium px-3 sm:px-5 py-3.5">Their own record</th>
                    <th scope="col" className="font-medium px-3 sm:px-5 py-3.5">Their team</th>
                    <th scope="col" className="font-medium px-3 sm:px-5 py-3.5">Everyone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef1f5]">
                  {ACCESS.map((a) => (
                    <tr key={a.role}>
                      <th scope="row" className="text-left font-semibold px-3 sm:px-5 py-4">{a.role}</th>
                      <td className="px-3 sm:px-5 py-4"><AccessCell value={a.own} /></td>
                      <td className="px-3 sm:px-5 py-4"><AccessCell value={a.team} /></td>
                      <td className="px-3 sm:px-5 py-4"><AccessCell value={a.all} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="bg-white border-y border-[#dfe4ec] scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 space-y-20">
            <div className="max-w-2xl">
              <h2 className={sectionTitle} style={serif}>From the first interview to the last payslip</h2>
              <p className="mt-4 text-[17px] text-slate-600 leading-relaxed">Every record lives with the employee it belongs to, so nothing is typed twice or lost in email.</p>
            </div>

            <FeatureRow
              icon={UserPlus}
              title="Hire someone, and their record is ready"
              text="Track candidates through screening, interviews and offers. When you hire, Teamware creates the employee record, sends a secure invite and starts onboarding."
              points={['Interview scheduling with emailed invitations', 'Offer letters generated and filed', 'Employees set their own password from a private link']}
              visual={(
                <div className="space-y-3">
                  <ol className="flex flex-wrap gap-2 text-xs font-semibold" aria-label="Hiring stages">
                    {['Applied', 'Screening', 'Interview', 'Offer', 'Hired'].map((s, i) => (
                      <li key={s} className={`px-2.5 py-1 rounded-md ${i === 4 ? 'bg-[#e7f4ee] text-[#157f5b]' : i === 3 ? 'bg-[#eef0ff] text-[#3730a3]' : 'bg-slate-100 text-slate-600'}`}>{s}</li>
                    ))}
                  </ol>
                  {[['Priya K.', 'Interview on Tuesday, 10:30'], ['Tom B.', 'Offer sent'], ['Aisha R.', 'Hired, invite emailed']].map(([n, s]) => (
                    <div key={n} className="flex items-center justify-between gap-3 rounded-lg bg-[#f8fafc] border border-[#eef1f5] px-4 py-3">
                      <span className="font-semibold text-sm">{n}</span><span className="text-sm text-slate-500">{s}</span>
                    </div>
                  ))}
                </div>
              )}
            />

            <FeatureRow
              flip
              icon={Inbox}
              title="One inbox for everything waiting on you"
              text="Leave, timesheet corrections, document checks and tasks land in one approvals inbox. Expiry dates are flagged with clear countdowns, so deadlines don’t surprise you."
              points={['Approve or reject without leaving the inbox', 'Expiry alerts coloured by urgency', 'Managers see only their team’s requests']}
              visual={(
                <div className="space-y-3">
                  {([['Leave request, 3 days', 'Approve', false], ['Timesheet correction', 'Approve', false], ['Visa expires in 10 days', 'Open record', true]] as const).map(([label, action, warn]) => (
                    <div key={label} className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 ${warn ? 'bg-[#fffbeb] border-[#fde68a]' : 'bg-[#f8fafc] border-[#eef1f5]'}`}>
                      <span className={`font-semibold text-sm ${warn ? 'text-[#92400e]' : ''}`}>{label}</span>
                      <span className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${warn ? 'bg-white border border-[#fcd34d] text-[#92400e]' : 'bg-brand text-white'}`}>{action}</span>
                    </div>
                  ))}
                </div>
              )}
            />

            <FeatureRow
              icon={FolderLock}
              title="Years of records, filed properly"
              text="Contracts, right-to-work checks, policies and payslips are organised by employee, then year, then type, including past years."
              points={['File older documents into the right year', 'Import past and current employees from CSV', 'Employees see their own payslips, not attachments']}
              visual={(
                <div className="space-y-2 text-sm">
                  <p className="font-semibold mb-1">Aisha Patel</p>
                  {[['2026', 'Contract, right-to-work, payslips'], ['2025', 'Payslips, policy acceptance'], ['2024', 'Contract, payslips']].map(([year, items]) => (
                    <div key={year} className="flex items-center gap-3 rounded-lg bg-[#f8fafc] border border-[#eef1f5] px-4 py-3">
                      <FolderLock className="w-4 h-4 text-brand shrink-0" />
                      <span className="font-semibold tabular-nums">{year}</span><span className="text-slate-500 truncate">{items}</span>
                    </div>
                  ))}
                </div>
              )}
            />

            <FeatureRow
              flip
              icon={LifeBuoy}
              title="Questions go to the right person"
              text="An employee’s question goes to their own company admin. If an owner or admin hits a problem with the app, they contact Teamware support directly."
              points={['Employees message their company admin in the app', 'Owners attach screenshots when contacting support', 'Every reply tracked in one place']}
              visual={(
                <div className="space-y-3 text-sm">
                  <div className="rounded-lg bg-[#f8fafc] border border-[#eef1f5] px-4 py-3">
                    <p className="font-semibold">Employee to company admin</p>
                    <p className="text-slate-500 mt-0.5">“My leave balance looks wrong”</p>
                  </div>
                  <div className="rounded-lg bg-[#eef0ff] border border-[#dfe2ff] px-4 py-3">
                    <p className="font-semibold">Company owner to Teamware support</p>
                    <p className="text-slate-600 mt-0.5">“Question about our invoice”, in progress</p>
                  </div>
                </div>
              )}
            />
          </div>
        </section>

        {/* UK details */}
        <section id="uk" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 scroll-mt-20">
          <div className="max-w-2xl">
            <h2 className={sectionTitle} style={serif}>Made for how UK employers work</h2>
            <p className="mt-4 text-[17px] text-slate-600 leading-relaxed">The details you deal with every week are already set up.</p>
          </div>
          <ul className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8">
            {UK_POINTS.map((f) => (
              <li key={f.title} className="flex gap-4">
                <f.icon className="w-6 h-6 text-brand shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-semibold text-[17px]">{f.title}</h3>
                  <p className="mt-1 text-[15px] text-slate-600 leading-relaxed">{f.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* Demo */}
        <section id="demo" className="bg-white border-y border-[#dfe4ec] scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24">
            <div className="max-w-2xl">
              <h2 className={sectionTitle} style={serif}>See it working in 20 seconds</h2>
              <p className="mt-4 text-[17px] text-slate-600 leading-relaxed">Dashboard, hiring, approvals, documents, an employee’s own space and support.</p>
            </div>
            <div className="mt-10"><DemoPlayer /></div>
          </div>
        </section>

        {/* Pricing */}
        {free ? (
          <section id="plans" className="bg-white border-y border-[#dfe4ec] scroll-mt-20">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 grid lg:grid-cols-[1fr_1.2fr] gap-10 lg:gap-14 items-center">
              <div>
                <h2 className={sectionTitle} style={serif}>Free, with every feature</h2>
                <p className="mt-4 text-[17px] text-slate-600 leading-relaxed">
                  Teamware is free right now: unlimited employees, no card, no charges.
                  Nothing is ever charged unless your company owner chooses a paid plan.
                </p>
                <Link to="/signup" className="btn-primary !px-6 !py-3 !text-base mt-8">
                  Create your free account <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
              <article className="rounded-2xl bg-[#0b1a33] text-white p-7 sm:p-9 shadow-[0_30px_60px_-24px_rgba(11,26,51,0.6)]">
                <div className="flex items-baseline gap-3">
                  <span className="text-[48px] font-semibold tracking-tight">£0</span>
                  <span className="text-slate-300">for your whole team</span>
                </div>
                <ul className="mt-6 grid sm:grid-cols-2 gap-x-6 gap-y-3 text-[15px] text-slate-200">
                  {FREE_INCLUDES.map((f) => (
                    <li key={f} className="flex gap-2.5"><Check className="w-4 h-4 mt-1 shrink-0 text-[#5eead4]" aria-hidden="true" />{f}</li>
                  ))}
                </ul>
              </article>
            </div>
          </section>
        ) : (
        <section id="plans" className="bg-white border-y border-[#dfe4ec] scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
              <div className="max-w-2xl">
                <h2 className={sectionTitle} style={serif}>Simple pricing, per employee</h2>
                <p className="mt-4 text-[17px] text-slate-600">Per employee, per month, in GBP. Pay monthly, or annually to save.</p>
              </div>
              <div role="group" aria-label="Billing period" className="inline-flex p-1 rounded-lg bg-slate-100 border border-[#dfe4ec] self-start md:self-auto">
                <button type="button" aria-pressed={interval === 'annual'} onClick={() => setBillingInterval('annual')}
                  className={`px-4 py-2 rounded-md text-sm font-semibold cursor-pointer ${interval === 'annual' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'}`}>
                  Annual <span className="text-[#157f5b]">save about 17%</span>
                </button>
                <button type="button" aria-pressed={interval === 'monthly'} onClick={() => setBillingInterval('monthly')}
                  className={`px-4 py-2 rounded-md text-sm font-semibold cursor-pointer ${interval === 'monthly' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'}`}>
                  Monthly
                </button>
              </div>
            </div>
            <div className="mt-10 grid md:grid-cols-3 gap-5 items-stretch">
              {plans.map((plan) => {
                const featured = plan.id === 'growth';
                const price = interval === 'annual' ? plan.annualPriceGbp : plan.monthlyPriceGbp;
                return (
                  <article key={plan.id} className={`rounded-xl border p-6 sm:p-7 flex flex-col ${featured ? 'bg-[#0b1a33] text-white border-[#0b1a33] shadow-[0_30px_60px_-24px_rgba(11,26,51,0.6)] md:-my-3' : 'bg-white border-[#dfe4ec]'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-xl" style={serif}>{plan.name}</h3>
                      {featured && <span className="text-xs font-semibold px-2 py-1 rounded-md bg-white/10 text-[#c7d2fe]">Included in the trial</span>}
                    </div>
                    <p className={`text-[15px] mt-1 ${featured ? 'text-slate-300' : 'text-slate-500'}`}>{plan.blurb}</p>
                    <p className="mt-6">
                      <span className="text-[40px] font-semibold tracking-tight tabular-nums">{formatPriceGbp(price)}</span>
                      <span className={`text-[15px] ${featured ? 'text-slate-300' : 'text-slate-500'}`}> per employee a month</span>
                    </p>
                    <p className={`text-sm mt-1 ${featured ? 'text-slate-400' : 'text-slate-500'}`}>
                      {interval === 'annual' ? 'Billed annually' : 'Billed monthly'}, {plan.employeeLimit ? `up to ${plan.employeeLimit} employees` : 'unlimited employees'}
                    </p>
                    <ul className={`mt-6 space-y-2.5 text-[15px] flex-1 ${featured ? 'text-slate-200' : 'text-slate-700'}`}>
                      {plan.features.map((point) => (
                        <li key={point} className="flex gap-2.5"><Check className={`w-4 h-4 mt-1 shrink-0 ${featured ? 'text-[#5eead4]' : 'text-[#157f5b]'}`} aria-hidden="true" />{point}</li>
                      ))}
                    </ul>
                    <Link to="/signup" className={`${featured ? lightBtn : 'btn-secondary'} mt-7 w-full !py-3`}>
                      Start free trial
                    </Link>
                  </article>
                );
              })}
            </div>
            <p className="text-[15px] text-slate-500 mt-6">
              Every plan starts with a {TRIAL_DAYS}-day free trial of Growth. No card required. Change or cancel any time in Company &amp; billing.
            </p>
          </div>
        </section>
        )}

        {/* FAQ */}
        <section id="faq" className="max-w-3xl mx-auto px-4 sm:px-6 py-16 sm:py-24 scroll-mt-20">
          <h2 className={sectionTitle} style={serif}>Questions, answered honestly</h2>
          <p className="mt-4 text-[17px] text-slate-600">Including what Teamware doesn’t do.</p>
          <div className="mt-10 border-t border-[#dfe4ec]">
            {faqs.map((f) => (
              <details key={f.q} className="group border-b border-[#dfe4ec] py-5">
                <summary className="flex items-center justify-between gap-4 text-[17px] font-semibold cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown className="w-5 h-5 text-slate-400 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-3 text-[16px] text-slate-600 leading-relaxed max-w-[40rem]">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="text-[15px] text-slate-500 mt-8">
            Still unsure? Read the <Link to="/help" className="font-semibold text-brand hover:underline">help guides</Link>. Every feature is documented.
          </p>
        </section>

        {/* Final CTA */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
          <div className="relative overflow-hidden rounded-2xl bg-[#0b1a33] text-white px-6 py-12 sm:px-12 sm:py-14">
            <div aria-hidden="true" className="absolute -left-24 -bottom-32 w-[420px] h-[420px] rounded-full bg-[#4f46e5] opacity-30 blur-[110px]" />
            <div className="relative grid md:grid-cols-[1fr_auto] gap-10 items-center">
              <div>
                <h2 className="text-[28px] sm:text-[38px] font-semibold leading-tight" style={serif}>Move your team off spreadsheets this week</h2>
                <ol className="mt-6 grid sm:grid-cols-3 gap-5 text-[15px]">
                  {[
                    ['Create your company', 'Bank holidays, GBP and UK dates already set.'],
                    ['Add your team', 'Invite by email or import from a CSV.'],
                    ['Run it in one place', free ? 'Free, with every feature included.' : `Take ${TRIAL_DAYS} days to decide.`],
                  ].map(([t, d], i) => (
                    <li key={t} className="border-t border-white/20 pt-3">
                      <p className="text-slate-400 text-sm">Step {i + 1}</p>
                      <p className="font-semibold mt-0.5">{t}</p>
                      <p className="text-slate-300 mt-1 leading-relaxed">{d}</p>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="flex flex-col sm:flex-row md:flex-col gap-3">
                <Link to="/signup" className={`${lightBtn} !px-6 !py-3 !text-base`}>
                  {ctaLabel} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <a href="#demo" className={`${darkGhostBtn} !px-6 !py-3 !text-base`}><Play className="w-4 h-4" aria-hidden="true" /> Watch the demo</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#0b1a33] text-slate-300">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid gap-8 sm:grid-cols-[1fr_auto] items-start">
          <div>
            <TeamwareLogo size={30} wordmarkClassName="text-base" dark />
            <p className="text-[15px] text-slate-300 mt-3 max-w-sm">
              People management for UK employers. Hiring to payslips in one workspace.
            </p>
            <p className="text-sm text-slate-400 mt-3">
              Company owners and admins can contact Teamware support from inside the app
              {LEGAL.contactEmail && <>, or email <a href={`mailto:${LEGAL.contactEmail}`} className="font-semibold text-white hover:underline">{LEGAL.contactEmail}</a></>}.
            </p>
            <LegalLine />
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-slate-300">
            <a href="#features" className="hover:text-white">Features</a>
            <a href="#trust" className="hover:text-white">Security</a>
            <Link to="/pricing" className="hover:text-white">Pricing</Link>
            <Link to="/help" className="hover:text-white">Help guides</Link>
            <Link to="/login" className="hover:text-white">Sign in</Link>
            {LEGAL.privacyUrl && <a href={LEGAL.privacyUrl} className="hover:text-white">Privacy policy</a>}
            {LEGAL.termsUrl && <a href={LEGAL.termsUrl} className="hover:text-white">Terms</a>}
            {LEGAL.dpaUrl && <a href={LEGAL.dpaUrl} className="hover:text-white">Data processing agreement</a>}
          </nav>
        </div>
      </footer>
    </div>
  );
}
