import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X, ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

/** Fire this event anywhere to (re)start the tour. */
export const START_TOUR_EVENT = 'teamware:start-tour';

interface TourStep {
  /** CSS selector for the element to spotlight; omit for a centred card. */
  selector?: string;
  title: string;
  body: string;
}

function stepsFor(canManage: boolean, isOwnerOrAdmin: boolean, hasEmployee: boolean): TourStep[] {
  const steps: TourStep[] = [
    {
      title: 'Welcome to Teamware 👋',
      body: 'Teamware is people management, made simple. One login, one workspace — what you see depends on your role. This one-minute tour shows the essentials. You can replay it anytime from Help.',
    },
    {
      selector: '[data-tour="search"]',
      title: 'Search anything',
      body: 'Type a person’s name, a document or a task here and jump straight to it. On a phone, open the menu (☰) to find everything.',
    },
  ];
  if (canManage) {
    steps.push(
      {
        selector: '[data-tour-nav="/approvals"]',
        title: 'Approvals Centre',
        body: 'Leave, documents, shift swaps, support and visa/passport expiries — everything waiting on you, approved inline in one place.',
      },
      {
        selector: '[data-tour-nav="/people"]',
        title: 'People',
        body: 'Every employee record: job, right-to-work dates, documents by year, payslips and a full timeline. Invite people by email from here.',
      },
      {
        selector: '[data-tour-nav="/hiring"]',
        title: 'Hiring & onboarding',
        body: 'Job openings and candidates from Applied to Hired. Convert a successful candidate to an employee in one click — offer letter and invite email included.',
      }
    );
  }
  if (hasEmployee) {
    steps.push({
      selector: '[data-tour-nav="/my/leave"]',
      title: 'My space',
      body: 'Your own attendance, rota, tasks, leave, documents and payslips live here — even for admins and the owner. No switching accounts.',
    });
  }
  steps.push({
    selector: '[data-tour="notifications"]',
    title: 'Notifications',
    body: 'Approvals, reminders, payslips and announcements land here. The red badge means something needs you.',
  });
  if (isOwnerOrAdmin) {
    steps.push({
      selector: '[data-tour-nav="/billing"]',
      title: 'Company & billing',
      body: 'Your trial, plan, seats and invoices. Payments are handled securely by Stripe; upgrade, update your card or cancel from here.',
    });
  }
  steps.push(
    {
      selector: '[data-tour-nav="/help"]',
      title: 'Help Centre',
      body: 'Plain step-by-step guides for every feature, searchable. If you ever get stuck, start here.',
    },
    {
      title: 'You’re ready 🎉',
      body: canManage
        ? 'Start with Approvals each morning, and keep visa/passport dates filled in — the dashboard will warn you before anything expires.'
        : 'Clock in from My attendance, book leave from My leave, and find payslips and documents in My space.',
    }
  );
  return steps;
}

interface Rect { top: number; left: number; width: number; height: number }

/**
 * Lightweight coachmark tour — no dependency. Spotlights real UI elements
 * (data-tour / data-tour-nav attributes), falls back to a centred card when a
 * target is not visible (e.g. sidebar hidden on mobile). Keyboard accessible:
 * ←/→ to move, Esc to skip. Completion is stored per user on the server so
 * the tour shows once, and can be replayed from Help / profile menu.
 */
export function GuidedTour() {
  const { user, canManagePeople, isOwnerOrAdmin, refreshUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardHeight, setCardHeight] = useState(260);
  const [viewport, setViewport] = useState({ w: typeof window !== 'undefined' ? window.innerWidth : 1024, h: typeof window !== 'undefined' ? window.innerHeight : 768 });
  const cardRef = useRef<HTMLDivElement>(null);
  const autoStartedFor = useRef<number | null>(null);

  const steps = useMemo(
    () => stepsFor(canManagePeople, isOwnerOrAdmin, Boolean(user?.employeeId)),
    [canManagePeople, isOwnerOrAdmin, user?.employeeId]
  );
  const step = steps[Math.min(index, steps.length - 1)];

  const start = useCallback(() => {
    setIndex(0);
    setOpen(true);
  }, []);

  const finish = useCallback(async () => {
    setOpen(false);
    try {
      await apiFetch('/api/auth/tour-complete', { method: 'POST', body: JSON.stringify({}) });
      await refreshUser();
    } catch {
      // Non-fatal: tour will simply offer again next sign-in.
    }
  }, [refreshUser]);

  // Replay from Help / profile menu (navigate to dashboard first so targets exist).
  useEffect(() => {
    const onStart = () => {
      if (location.pathname !== '/dashboard') {
        navigate('/dashboard');
        window.setTimeout(start, 450);
      } else {
        start();
      }
    };
    window.addEventListener(START_TOUR_EVENT, onStart);
    return () => window.removeEventListener(START_TOUR_EVENT, onStart);
  }, [location.pathname, navigate, start]);

  // First login: show once (server-stored), on the dashboard.
  useEffect(() => {
    if (!user || user.tourCompletedAt) return;
    if (location.pathname !== '/dashboard') return;
    if (autoStartedFor.current === user.userId) return;
    // Mark as started only when the timer fires: the user object refreshes
    // shortly after login, which would otherwise cancel the timer and the
    // guard would block rescheduling, so the tour would never appear.
    const t = window.setTimeout(() => {
      autoStartedFor.current = user.userId;
      start();
    }, 700);
    return () => window.clearTimeout(t);
  }, [user, location.pathname, start]);

  // Track the spotlight target.
  useEffect(() => {
    if (!open || !step?.selector) {
      setRect(null);
      return;
    }
    const measure = () => {
      const el = document.querySelector(step.selector as string);
      if (!el) { setRect(null); return; }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) { setRect(null); return; }
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    // Bring the target on screen first (e.g. Help at the bottom of a long
    // sidebar), otherwise the spotlight and card land off-screen.
    const target = document.querySelector(step.selector as string);
    if (target) {
      const r = target.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) {
        target.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
    }
    measure();
    const t = window.setTimeout(measure, 120);
    const t2 = window.setTimeout(measure, 400);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step]);

  // Measure the card's real height so it can always be kept inside the screen.
  useLayoutEffect(() => {
    if (!open) return;
    const el = cardRef.current;
    if (!el) return;
    const update = () => setCardHeight(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, index]);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Focus the card and support keyboard navigation.
  useEffect(() => {
    if (!open) return;
    cardRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void finish();
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, steps.length - 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, finish, steps.length]);

  if (!open || !user || !step) return null;

  const isLast = index >= steps.length - 1;
  const vw = viewport.w;
  const vh = viewport.h;
  const margin = 16;
  const gap = 14;
  const cardWidth = Math.min(360, vw - margin * 2);
  const h = Math.min(cardHeight, vh - margin * 2);
  const clampTop = (top: number) => Math.max(margin, Math.min(top, vh - h - margin));
  const clampLeft = (left: number) => Math.max(margin, Math.min(left, vw - cardWidth - margin));

  let cardStyle: React.CSSProperties;
  if (rect) {
    const spaceRight = vw - (rect.left + rect.width) - gap - margin;
    const spaceBelow = vh - (rect.top + rect.height) - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    let top: number;
    let left: number;
    if (spaceRight >= cardWidth && rect.width < vw / 3) {
      // Narrow targets such as sidebar links: card to the right, level with it.
      left = rect.left + rect.width + gap;
      top = rect.top + rect.height / 2 - h / 2;
    } else if (spaceBelow >= h) {
      left = rect.left;
      top = rect.top + rect.height + gap;
    } else if (spaceAbove >= h) {
      left = rect.left;
      top = rect.top - gap - h;
    } else {
      left = rect.left;
      top = vh - h - margin;
    }
    cardStyle = { width: cardWidth, left: clampLeft(left), top: clampTop(top), maxHeight: vh - margin * 2 };
  } else {
    cardStyle = { width: cardWidth, left: (vw - cardWidth) / 2, top: clampTop(vh / 2 - h / 2), maxHeight: vh - margin * 2 };
  }

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Guided tour">
      {/* Dim layer; when spotlighting, the cut-out is made with a huge shadow. */}
      {rect ? (
        <div
          aria-hidden="true"
          className="absolute rounded-2xl border-2 border-white/90 pointer-events-none transition-all duration-300"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: '0 0 0 9999px rgba(8, 15, 30, 0.62)',
          }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-[rgba(8,15,30,0.62)]" />
      )}

      <div
        ref={cardRef}
        tabIndex={-1}
        className="absolute bg-white rounded-2xl shadow-2xl p-5 outline-none transition-all duration-300 overflow-y-auto"
        style={cardStyle}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[16px] font-bold text-slate-900 leading-snug">{step.title}</h2>
          <button
            type="button"
            onClick={() => void finish()}
            aria-label="Skip tour"
            className="p-1.5 -m-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">{step.body}</p>

        <div className="flex items-center gap-1.5 mt-4" aria-hidden="true">
          {steps.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-6 bg-brand' : 'w-1.5 bg-slate-200'}`}
            />
          ))}
        </div>
        <p className="sr-only" aria-live="polite">
          Step {index + 1} of {steps.length}: {step.title}
        </p>

        <div className="flex items-center justify-between mt-4">
          <button
            type="button"
            onClick={() => void finish()}
            className="text-sm font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Skip tour
          </button>
          <div className="flex items-center gap-2">
            {index > 0 && (
              <button
                type="button"
                onClick={() => setIndex((i) => Math.max(i - 1, 0))}
                className="btn-secondary !px-3 !py-2 inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-4 h-4" /> Back
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                onClick={() => void finish()}
                className="btn-primary !px-4 !py-2 inline-flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" /> Finish
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIndex((i) => Math.min(i + 1, steps.length - 1))}
                className="btn-primary !px-4 !py-2 inline-flex items-center gap-1.5"
              >
                Next <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
