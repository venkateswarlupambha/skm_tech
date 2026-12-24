import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Search, BookOpen, ArrowLeft, ArrowRight, Lightbulb, ListChecks,
  PlayCircle, LifeBuoy, ChevronRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { HELP_CATEGORIES, HELP_GUIDES, guideBySlug, guidesForRole, searchGuides } from '../help/guides';
import { START_TOUR_EVENT } from '../components/GuidedTour';

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner', admin: 'Admin', manager: 'Manager', employee: 'Employee', all: 'Everyone',
};

function roleChips(roles: string[]): string {
  if (roles.includes('all')) return 'Everyone';
  return roles.map((r) => ROLE_LABEL[r] || r).join(' · ');
}

export function HelpPage() {
  const { slug } = useParams();
  const guide = slug ? guideBySlug(slug) : undefined;
  if (slug && guide) return <GuideDetail slug={slug} />;
  if (slug && !guide) return <GuideNotFound />;
  return <HelpHome />;
}

function startTour(navigate: ReturnType<typeof useNavigate>, signedIn: boolean) {
  if (!signedIn) {
    navigate('/login');
    return;
  }
  window.dispatchEvent(new Event(START_TOUR_EVENT));
}

function HelpHome() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');

  const ordered = useMemo(() => guidesForRole(user?.roleName), [user?.roleName]);
  const results = useMemo(() => {
    const searched = searchGuides(query, ordered);
    return category === 'All' ? searched : searched.filter((x) => x.category === category);
  }, [query, category, ordered]);

  const forYou = useMemo(
    () => (user ? ordered.filter((x) => x.roles.includes('all') || x.roles.includes(user.roleName as never)).slice(0, 6) : []),
    [ordered, user]
  );

  return (
    <div className="max-w-5xl mx-auto">
      <header className="text-center pt-2 pb-8">
        <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-brand-soft text-brand" aria-hidden="true">
          <BookOpen className="w-6 h-6" />
        </span>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-4">Help Centre</h1>
        <p className="text-slate-600 mt-2 max-w-xl mx-auto">
          Plain step-by-step guides for every feature — what it is, who can use it, and exactly how.
        </p>
        <div className="relative max-w-xl mx-auto mt-6">
          <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search help guides"
            placeholder="Search help… try “visa”, “invite”, “payslip”, “billing”"
            className="input !pl-12 !py-3.5 !rounded-2xl !text-[15px] shadow-sm"
            autoFocus
          />
        </div>
        <button
          type="button"
          onClick={() => startTour(navigate, Boolean(user))}
          className="btn-primary !px-5 !py-2.5 mt-5 inline-flex items-center gap-2"
        >
          <PlayCircle className="w-5 h-5" /> Take the guided tour
        </button>
        <p className="text-xs text-slate-500 mt-2">One minute, highlights the real screens. Replay anytime.</p>
      </header>

      {!query && category === 'All' && forYou.length > 0 && (
        <section aria-label="Guides for you" className="mb-8">
          <h2 className="text-[15px] font-bold text-slate-900 mb-3">
            For you{user ? ` (${ROLE_LABEL[user.roleName] || user.roleName})` : ''}
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {forYou.map((x) => (
              <GuideCard key={x.slug} slug={x.slug} title={x.title} summary={x.summary} meta={roleChips(x.roles)} />
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-wrap gap-2 mb-5" role="tablist" aria-label="Help categories">
        {['All', ...HELP_CATEGORIES].map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={category === c}
            onClick={() => setCategory(c)}
            className={`px-3.5 py-2 rounded-full text-sm font-medium border transition cursor-pointer ${
              category === c
                ? 'bg-brand text-white border-transparent'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <p className="text-sm text-slate-500 mb-3" aria-live="polite">
        {results.length} guide{results.length === 1 ? '' : 's'}
        {query ? <> for “<span className="font-semibold text-slate-700">{query}</span>”</> : ''}
      </p>

      {results.length === 0 ? (
        <div className="card p-8 text-center">
          <LifeBuoy className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
          <h2 className="font-bold text-slate-900 mt-3">No guides match that search</h2>
          <p className="text-sm text-slate-600 mt-1">
            Try a shorter word — for example “leave”, “visa” or “invite” — or browse a category above.
          </p>
          <button type="button" onClick={() => { setQuery(''); setCategory('All'); }} className="btn-secondary mt-4">
            Show all guides
          </button>
        </div>
      ) : (
        HELP_CATEGORIES.filter((c) => category === 'All' || c === category).map((c) => {
          const inCategory = results.filter((x) => x.category === c);
          if (inCategory.length === 0) return null;
          return (
            <section key={c} aria-label={c} className="mb-8">
              <h2 className="text-[15px] font-bold text-slate-900 mb-3">{c}</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                {inCategory.map((x) => (
                  <GuideCard key={x.slug} slug={x.slug} title={x.title} summary={x.summary} meta={roleChips(x.roles)} />
                ))}
              </div>
            </section>
          );
        })
      )}

      <footer className="card p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
        <div>
          <h2 className="font-bold text-slate-900">Still stuck?</h2>
          <p className="text-sm text-slate-600 mt-1">
            Employees can raise a support ticket with “Message your company admin”. Admins see tickets in the Support inbox.
          </p>
        </div>
        <Link to={user ? '/my/support' : '/login'} className="btn-secondary inline-flex items-center gap-2 shrink-0">
          <LifeBuoy className="w-4 h-4" /> Message your company admin
        </Link>
      </footer>
    </div>
  );
}

function GuideCard({ slug, title, summary, meta }: { slug: string; title: string; summary: string; meta: string }) {
  return (
    <Link
      to={`/help/${slug}`}
      className="card p-4 sm:p-5 hover:shadow-md hover:-translate-y-px transition group block"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="font-semibold text-slate-900 leading-snug group-hover:text-brand">{title}</span>
        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand shrink-0 mt-0.5" aria-hidden="true" />
      </span>
      <span className="block text-sm text-slate-600 mt-1.5 leading-relaxed">{summary}</span>
      <span className="inline-block mt-3 px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
        {meta}
      </span>
    </Link>
  );
}

function GuideDetail({ slug }: { slug: string }) {
  const guide = guideBySlug(slug)!;
  const { user } = useAuth();
  const navigate = useNavigate();
  const related = HELP_GUIDES.filter((x) => x.category === guide.category && x.slug !== slug).slice(0, 3);

  return (
    <article className="max-w-3xl mx-auto">
      <Link to="/help" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900">
        <ArrowLeft className="w-4 h-4" /> Help Centre
      </Link>

      <header className="mt-4">
        <p className="text-xs font-bold uppercase tracking-wide text-brand">{guide.category}</p>
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 mt-1.5 leading-tight">{guide.title}</h1>
        <p className="text-slate-600 mt-2 leading-relaxed">{guide.summary}</p>
        <p className="mt-3">
          <span className="px-2.5 py-1 rounded-full bg-brand-soft text-brand text-xs font-bold">
            Who can use this: {roleChips(guide.roles)}
          </span>
        </p>
      </header>

      <section aria-label="Step by step" className="card p-5 sm:p-7 mt-6">
        <h2 className="flex items-center gap-2 font-bold text-slate-900">
          <ListChecks className="w-5 h-5 text-brand" aria-hidden="true" /> Step by step
        </h2>
        <ol className="mt-4 space-y-4">
          {guide.steps.map((step, i) => (
            <li key={i} className="flex gap-3.5">
              <span
                aria-hidden="true"
                className="w-7 h-7 rounded-full bg-brand text-white text-[13px] font-bold flex items-center justify-center shrink-0 mt-px"
              >
                {i + 1}
              </span>
              <p className="text-[15px] text-slate-700 leading-relaxed">{step}</p>
            </li>
          ))}
        </ol>
        {guide.link && (
          <Link to={user ? guide.link.to : '/login'} className="btn-primary !px-5 !py-2.5 mt-6 inline-flex items-center gap-2">
            {guide.link.label} <ArrowRight className="w-4 h-4" />
          </Link>
        )}
      </section>

      {guide.tips.length > 0 && (
        <section aria-label="Tips" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:p-6 mt-4">
          <h2 className="flex items-center gap-2 font-bold text-amber-900">
            <Lightbulb className="w-5 h-5" aria-hidden="true" /> Good to know
          </h2>
          <ul className="mt-3 space-y-2">
            {guide.tips.map((tip, i) => (
              <li key={i} className="flex gap-2.5 text-sm text-amber-950/90 leading-relaxed">
                <span aria-hidden="true" className="mt-2 w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                {tip}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3 mt-6">
        <button
          type="button"
          onClick={() => startTour(navigate, Boolean(user))}
          className="btn-secondary inline-flex items-center gap-2"
        >
          <PlayCircle className="w-4 h-4" /> Take the guided tour
        </button>
        <Link to="/help" className="text-sm font-medium text-slate-500 hover:text-slate-900">
          Browse all guides
        </Link>
      </div>

      {related.length > 0 && (
        <section aria-label="Related guides" className="mt-10 mb-4">
          <h2 className="text-[15px] font-bold text-slate-900 mb-3">Related guides</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            {related.map((x) => (
              <GuideCard key={x.slug} slug={x.slug} title={x.title} summary={x.summary} meta={roleChips(x.roles)} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}

function GuideNotFound() {
  return (
    <div className="max-w-xl mx-auto card p-8 text-center mt-8">
      <BookOpen className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
      <h1 className="font-bold text-slate-900 mt-3">That guide does not exist</h1>
      <p className="text-sm text-slate-600 mt-1">It may have been renamed. Search the Help Centre instead.</p>
      <Link to="/help" className="btn-primary mt-5 inline-flex">Go to Help Centre</Link>
    </div>
  );
}
