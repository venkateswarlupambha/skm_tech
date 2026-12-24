import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRight, Bell, Briefcase, CalendarOff, Check, CheckCircle2,
  ChevronLeft, ChevronRight, Clock, FileText, Folder, HeartHandshake, Inbox,
  LayoutDashboard, LifeBuoy, Pause, Play, Receipt, ShieldCheck, UserPlus, Users,
} from 'lucide-react';
import { TeamwareMark } from './TeamwareLogo';

/**
 * Animated product demo for the landing page — a short "video" built with
 * React/CSS instead of a video file, so it stays light, crisp at any size,
 * and needs no binary assets. Auto-plays through six scenes; visitors can
 * pause, jump between scenes, or use the keyboard. Visitors who prefer
 * reduced motion get a still player they control themselves.
 */

export const DEMO_SCENES = [
  { id: 'dashboard', title: 'Your whole company at a glance', caption: 'Headcount, who is away, and visa or passport expiries — flagged before they become a problem.' },
  { id: 'hiring', title: 'Hiring, without the spreadsheets', caption: 'Move candidates from application to offer, then convert them to an employee in one click.' },
  { id: 'approvals', title: 'Approvals in one inbox', caption: 'Leave, timesheets and corrections wait in one place — approve or decline in seconds.' },
  { id: 'documents', title: 'Documents filed by year', caption: 'Contracts, right-to-work checks and payslips, organised by employee, year and type.' },
  { id: 'my-space', title: 'Every employee gets My space', caption: 'Clock in, book leave, see payslips and tasks — employees only ever see their own records.' },
  { id: 'support', title: 'Support that goes to the right place', caption: 'Employees message their company admin; company owners reach Teamware support directly.' },
] as const;

const SCENE_MS = 3500;
const TICK_MS = 50;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Small animated building blocks shared by the scenes. */
function Bar({ width, delay = 0, className = 'bg-indigo-200' }: { width: string; delay?: number; className?: string }) {
  return (
    <span className="block h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
      <span className={`demo-bar block h-full rounded-full ${className}`} style={{ width, animationDelay: `${delay}ms` }} />
    </span>
  );
}

function Avatar({ initials, className = 'bg-indigo-100 text-indigo-700' }: { initials: string; className?: string }) {
  return (
    <span className={`inline-flex w-7 h-7 rounded-full items-center justify-center text-[10px] font-bold shrink-0 ${className}`} aria-hidden="true">
      {initials}
    </span>
  );
}

function SceneShell({ active, children }: { active: string; children: React.ReactNode }) {
  const nav = [
    { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { id: 'hiring', icon: Briefcase, label: 'Hiring' },
    { id: 'approvals', icon: Inbox, label: 'Approvals' },
    { id: 'documents', icon: Folder, label: 'Documents' },
    { id: 'my-space', icon: Users, label: 'My space' },
    { id: 'support', icon: LifeBuoy, label: 'Support' },
  ];
  return (
    <div className="flex h-full text-left">
      <div className="hidden sm:flex w-36 shrink-0 flex-col gap-1 bg-[#101c3a] p-3" aria-hidden="true">
        <span className="flex items-center gap-2 px-1 pb-3">
          <TeamwareMark size={22} />
          <span className="text-white text-[13px] font-extrabold tracking-tight">Team<span className="text-indigo-300">ware</span></span>
        </span>
        {nav.map((item) => (
          <span
            key={item.id}
            className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
              item.id === active ? 'bg-white/15 text-white' : 'text-slate-400'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />{item.label}
          </span>
        ))}
        <span className="mt-auto flex items-center gap-2 px-1 text-[10px] text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Your company, private
        </span>
      </div>
      <div className="flex-1 min-w-0 bg-[#f6f7f9] p-3 sm:p-5 overflow-hidden flex flex-col justify-center">{children}</div>
    </div>
  );
}

function SceneDashboard() {
  const stats = [
    { label: 'Employees', value: '42', icon: Users },
    { label: 'On leave today', value: '3', icon: CalendarOff },
    { label: 'Waiting approval', value: '5', icon: Inbox },
  ];
  return (
    <SceneShell active="dashboard">
      <p className="demo-rise text-sm sm:text-base font-extrabold text-slate-900">Good morning, Priya</p>
      <p className="demo-rise text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '80ms' }}>Here is your company today.</p>
      <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
        {stats.map((s, i) => (
          <div key={s.label} className="demo-rise rounded-xl bg-white border border-slate-200 p-2.5 sm:p-3.5" style={{ animationDelay: `${140 + i * 120}ms` }}>
            <s.icon className="w-4 h-4 text-indigo-600" aria-hidden="true" />
            <p className="mt-1.5 text-lg sm:text-2xl font-extrabold leading-none">{s.value}</p>
            <p className="mt-1 text-[10px] sm:text-[11px] text-slate-500 font-medium">{s.label}</p>
          </div>
        ))}
      </div>
      <div className="demo-rise mt-2 sm:mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3" style={{ animationDelay: '520ms' }}>
        <p className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-amber-800">
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> Visa, passport &amp; probation expiries
        </p>
        <div className="mt-2 space-y-1.5 text-[11px] sm:text-xs">
          <p className="flex items-center gap-2"><Avatar initials="AK" className="bg-red-100 text-red-700" /><span className="font-semibold">Amara Khan</span><span className="text-slate-500">passport</span><span className="ml-auto font-bold text-red-600">14 days overdue</span></p>
          <p className="flex items-center gap-2"><Avatar initials="JM" className="bg-amber-100 text-amber-800" /><span className="font-semibold">James Miller</span><span className="text-slate-500">work visa</span><span className="ml-auto font-bold text-amber-700">In 10 days</span></p>
        </div>
      </div>
      <div className="demo-rise mt-2 sm:mt-3 hidden sm:block rounded-xl bg-white border border-slate-200 p-3" style={{ animationDelay: '680ms' }}>
        <p className="text-[11px] font-bold text-slate-500">ATTENDANCE THIS WEEK</p>
        <div className="mt-2 space-y-1.5"><Bar width="92%" delay={750} /><Bar width="84%" delay={850} className="bg-blue-300" /><Bar width="96%" delay={950} className="bg-emerald-300" /></div>
      </div>
    </SceneShell>
  );
}

function SceneHiring() {
  const stages = ['Applied', 'Interview', 'Offer', 'Hired'];
  return (
    <SceneShell active="hiring">
      <p className="demo-rise text-sm sm:text-base font-extrabold text-slate-900">Hiring pipeline</p>
      <p className="demo-rise text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '80ms' }}>Care Assistant · 12 candidates</p>
      <div className="mt-3 flex items-center gap-1 sm:gap-2" aria-hidden="true">
        {stages.map((stage, i) => (
          <React.Fragment key={stage}>
            <span
              className={`demo-pop flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-bold ${
                i < 3 ? 'bg-indigo-600 text-white' : 'bg-emerald-600 text-white'
              }`}
              style={{ animationDelay: `${200 + i * 350}ms` }}
            >
              {i < 3 ? stage : <><Check className="w-3 h-3" />{stage}</>}
            </span>
            {i < stages.length - 1 && <span className="demo-bar h-0.5 flex-1 rounded bg-indigo-300" style={{ width: '100%', animationDelay: `${350 + i * 350}ms` }} />}
          </React.Fragment>
        ))}
      </div>
      <div className="demo-rise mt-3 rounded-xl bg-white border border-slate-200 p-3 sm:p-4" style={{ animationDelay: '500ms' }}>
        <div className="flex items-center gap-2.5">
          <Avatar initials="SO" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold truncate">Sarah Osei</p>
            <p className="text-[11px] text-slate-500">Interview passed · right-to-work checked</p>
          </div>
          <span className="ml-auto rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold px-2 py-1">Offer sent</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="demo-pulse inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white text-[11px] sm:text-xs font-bold px-3 py-2">
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" /> Convert to employee
          </span>
          <span className="demo-rise inline-flex items-center gap-1 text-[11px] text-slate-500" style={{ animationDelay: '1500ms' }}>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /> Invite email + onboarding started
          </span>
        </div>
      </div>
      <div className="mt-2 hidden sm:grid grid-cols-2 gap-2">
        {['Interview · Tue 10:00', 'Offer letter filed'].map((t, i) => (
          <p key={t} className="demo-rise flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-3 py-2 text-[11px] font-medium text-slate-600" style={{ animationDelay: `${900 + i * 200}ms` }}>
            <Clock className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />{t}
          </p>
        ))}
      </div>
    </SceneShell>
  );
}

function SceneApprovals() {
  const rows = [
    { initials: 'DL', name: 'David Lee', detail: 'Annual leave · 3 days', approved: true },
    { initials: 'RP', name: 'Rina Patel', detail: 'Timesheet · week 51', approved: false },
    { initials: 'TB', name: 'Tom Baker', detail: 'Clock-in correction', approved: false },
  ];
  return (
    <SceneShell active="approvals">
      <p className="demo-rise text-sm sm:text-base font-extrabold text-slate-900">Approvals centre</p>
      <p className="demo-rise text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '80ms' }}>Everything waiting on you, in one inbox.</p>
      <div className="mt-3 space-y-2">
        {rows.map((row, i) => (
          <div key={row.name} className="demo-rise relative flex items-center gap-2.5 rounded-xl bg-white border border-slate-200 p-3" style={{ animationDelay: `${200 + i * 250}ms` }}>
            <Avatar initials={row.initials} />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">{row.name}</p>
              <p className="text-[11px] text-slate-500 truncate">{row.detail}</p>
            </div>
            {row.approved ? (
              <span className="demo-stamp ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1.5" style={{ animationDelay: '1100ms' }}>
                <Check className="w-3.5 h-3.5" aria-hidden="true" /> Approved
              </span>
            ) : (
              <span className="ml-auto flex gap-1.5" aria-hidden="true">
                <span className="rounded-lg bg-indigo-600 text-white text-[11px] font-bold px-2.5 py-1.5">Approve</span>
                <span className="hidden sm:inline rounded-lg border border-slate-300 text-slate-600 text-[11px] font-bold px-2.5 py-1.5">Decline</span>
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="demo-rise mt-3 flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '1600ms' }}>
        <Bell className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" /> David is notified straight away — no chasing.
      </p>
    </SceneShell>
  );
}

function SceneDocuments() {
  const years = [
    { year: '2026', files: ['Contract.pdf', 'Payslip — December.pdf'], open: true },
    { year: '2025', files: [], open: false },
    { year: '2024', files: [], open: false },
  ];
  return (
    <SceneShell active="documents">
      <p className="demo-rise text-sm sm:text-base font-extrabold text-slate-900">Amara Khan · Documents</p>
      <p className="demo-rise text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '80ms' }}>Employee → year → type. Past years included.</p>
      <div className="mt-3 space-y-2">
        {years.map((y, i) => (
          <div key={y.year} className="demo-rise rounded-xl bg-white border border-slate-200 p-3" style={{ animationDelay: `${200 + i * 250}ms` }}>
            <p className="flex items-center gap-2 text-xs sm:text-sm font-bold">
              <Folder className={`w-4 h-4 ${y.open ? 'text-indigo-600' : 'text-slate-400'}`} aria-hidden="true" />
              {y.year}
              <span className="ml-auto text-[10px] font-semibold text-slate-400">{y.open ? '8 files' : i === 1 ? '24 files' : '19 files'}</span>
            </p>
            {y.open && (
              <div className="mt-2 space-y-1.5 pl-6">
                {y.files.map((file, j) => (
                  <p key={file} className="demo-rise flex items-center gap-2 text-[11px] sm:text-xs text-slate-600" style={{ animationDelay: `${700 + j * 300}ms` }}>
                    {file.startsWith('Payslip')
                      ? <Receipt className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      : <FileText className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />}
                    <span className="font-medium">{file}</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 ml-auto" aria-hidden="true" />
                  </p>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="demo-rise mt-3 text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '1500ms' }}>
        Payslips are uploaded by admin and viewed securely by the employee.
      </p>
    </SceneShell>
  );
}

function SceneMySpace() {
  return (
    <SceneShell active="my-space">
      <p className="demo-rise text-sm sm:text-base font-extrabold text-slate-900">My space</p>
      <p className="demo-rise text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '80ms' }}>Hello, James — your day at a glance.</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:gap-3">
        <div className="demo-rise rounded-xl bg-white border border-slate-200 p-3" style={{ animationDelay: '200ms' }}>
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500"><Clock className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" /> TODAY</p>
          <p className="mt-1.5 text-base sm:text-lg font-extrabold">09:00 – 17:30</p>
          <span className="demo-pulse mt-2 inline-flex rounded-lg bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1.5">Clocked in ✓</span>
        </div>
        <div className="demo-rise rounded-xl bg-white border border-slate-200 p-3" style={{ animationDelay: '380ms' }}>
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500"><CalendarOff className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" /> LEAVE LEFT</p>
          <p className="mt-1.5 text-base sm:text-lg font-extrabold">12.5 days</p>
          <div className="mt-2"><Bar width="62%" delay={600} className="bg-indigo-500" /></div>
        </div>
      </div>
      <div className="mt-2 sm:mt-3 space-y-2">
        <p className="demo-rise flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2.5 text-[11px] sm:text-xs font-medium" style={{ animationDelay: '700ms' }}>
          <Receipt className="w-4 h-4 text-emerald-600" aria-hidden="true" /> Payslip — December is ready
          <span className="ml-auto font-bold text-indigo-600">View</span>
        </p>
        <p className="demo-rise flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2.5 text-[11px] sm:text-xs font-medium" style={{ animationDelay: '950ms' }}>
          <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" /> Task done: update emergency contact
        </p>
        <p className="demo-rise hidden sm:flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800" style={{ animationDelay: '1200ms' }}>
          <AlertTriangle className="w-4 h-4" aria-hidden="true" /> Your work visa expires in 10 days
        </p>
      </div>
    </SceneShell>
  );
}

function SceneSupport() {
  return (
    <SceneShell active="support">
      <p className="demo-rise text-sm sm:text-base font-extrabold text-slate-900">Support, routed correctly</p>
      <p className="demo-rise text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '80ms' }}>Problems go to the people who can actually fix them.</p>
      <div className="mt-3 space-y-2 sm:space-y-3">
        <div className="demo-rise flex items-center gap-2 sm:gap-3 rounded-xl bg-white border border-slate-200 p-3" style={{ animationDelay: '250ms' }}>
          <Avatar initials="JM" />
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-bold truncate">Employee has a problem</p>
            <p className="text-[10px] sm:text-[11px] text-slate-500 truncate">“My rota looks wrong”</p>
          </div>
          <ArrowRight className="demo-nudge w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] sm:text-[11px] font-bold px-2.5 py-1.5">
            <Users className="w-3.5 h-3.5" aria-hidden="true" /> Their company admin
          </span>
        </div>
        <div className="demo-rise flex items-center gap-2 sm:gap-3 rounded-xl bg-white border border-slate-200 p-3" style={{ animationDelay: '700ms' }}>
          <Avatar initials="PK" className="bg-blue-100 text-blue-700" />
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-bold truncate">Company owner needs help</p>
            <p className="text-[10px] sm:text-[11px] text-slate-500 truncate">“How do I import last year?”</p>
          </div>
          <ArrowRight className="demo-nudge w-4 h-4 text-indigo-600 shrink-0" style={{ animationDelay: '400ms' }} aria-hidden="true" />
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] sm:text-[11px] font-bold px-2.5 py-1.5">
            <HeartHandshake className="w-3.5 h-3.5" aria-hidden="true" /> Teamware support
          </span>
        </div>
      </div>
      <p className="demo-rise mt-3 flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500" style={{ animationDelay: '1300ms' }}>
        <LifeBuoy className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
        Admins can escalate an app issue to Teamware in one click.
      </p>
    </SceneShell>
  );
}

const SCENE_VIEWS: Record<string, () => React.ReactElement> = {
  dashboard: SceneDashboard,
  hiring: SceneHiring,
  approvals: SceneApprovals,
  documents: SceneDocuments,
  'my-space': SceneMySpace,
  support: SceneSupport,
};

export function DemoPlayer() {
  const [index, setIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [visible, setVisible] = useState(true);
  const frameRef = useRef<HTMLDivElement>(null);

  const scene = DEMO_SCENES[index];
  const SceneView = SCENE_VIEWS[scene.id];

  // Only auto-advance while the player is on screen.
  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => setVisible(entries[0]?.isIntersecting ?? true),
      { threshold: 0.35 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || !visible) return;
    const timer = window.setInterval(() => {
      setElapsed((prev) => {
        if (prev + TICK_MS >= SCENE_MS) {
          setIndex((i) => (i + 1) % DEMO_SCENES.length);
          return 0;
        }
        return prev + TICK_MS;
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [playing, visible]);

  const goTo = (next: number) => {
    setIndex(((next % DEMO_SCENES.length) + DEMO_SCENES.length) % DEMO_SCENES.length);
    setElapsed(0);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); goTo(index + 1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(index - 1); }
    else if (event.key === ' ' && event.target === event.currentTarget) {
      event.preventDefault();
      setPlaying((p) => !p);
    }
  };

  const progress = Math.min(100, (elapsed / SCENE_MS) * 100);
  const secondsLeft = Math.ceil(((DEMO_SCENES.length - index) * SCENE_MS - elapsed) / 1000);

  return (
    <div className="mx-auto max-w-4xl">
      <div
        ref={frameRef}
        role="region"
        aria-roledescription="carousel"
        aria-label="Teamware product demo"
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_24px_60px_-24px_rgba(16,24,40,0.35)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        {/* Player chrome */}
        <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2.5" aria-hidden="true">
          <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
          <span className="ml-2 hidden sm:inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-500">
            <TeamwareMark size={14} /> Teamware demo · 20 seconds
          </span>
          <span className="ml-auto text-[11px] font-semibold text-slate-400">
            {index + 1} / {DEMO_SCENES.length} · {secondsLeft}s left
          </span>
        </div>

        {/* 16:9 stage; key remounts the scene so its animations replay */}
        <div className="relative aspect-video">
          <div key={scene.id} className="demo-scene absolute inset-0">
            <SceneView />
          </div>
          {!playing && (
            <button
              type="button"
              onClick={() => setPlaying(true)}
              aria-label="Play the Teamware demo"
              className="absolute inset-0 flex items-center justify-center bg-slate-900/25 cursor-pointer"
            >
              <span className="demo-pulse flex w-16 h-16 items-center justify-center rounded-full bg-white shadow-xl">
                <Play className="w-7 h-7 text-indigo-600 ml-1" aria-hidden="true" />
              </span>
            </button>
          )}
        </div>

        {/* Caption */}
        <div className="border-t border-slate-200 bg-white px-4 sm:px-6 py-4" aria-live="polite">
          <p className="font-bold text-[15px] sm:text-base">{scene.title}</p>
          <p className="mt-0.5 text-sm text-slate-600">{scene.caption}</p>
        </div>

        {/* Controls + progress */}
        <div className="flex items-center gap-2 sm:gap-3 border-t border-slate-100 bg-white px-4 sm:px-6 pb-4 pt-1">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause demo' : 'Play demo'}
            className="flex w-9 h-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white cursor-pointer hover:bg-indigo-700"
          >
            {playing ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            aria-label="Previous scene"
            className="flex w-9 h-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-600 cursor-pointer hover:bg-slate-50"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <div className="flex flex-1 items-center gap-1.5" role="group" aria-label="Demo scenes">
            {DEMO_SCENES.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Scene ${i + 1}: ${s.title}`}
                aria-current={i === index ? 'true' : undefined}
                className="group flex-1 py-2 cursor-pointer"
              >
                <span className="block h-1.5 overflow-hidden rounded-full bg-slate-200 group-hover:bg-slate-300">
                  <span
                    className="block h-full rounded-full bg-indigo-600"
                    style={{ width: i < index ? '100%' : i === index ? `${progress}%` : '0%' }}
                  />
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            aria-label="Next scene"
            className="flex w-9 h-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-600 cursor-pointer hover:bg-slate-50"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-slate-500">
        Use the arrows or tap a scene to jump around. This demo is animated in your browser — no video download.
      </p>
    </div>
  );
}
