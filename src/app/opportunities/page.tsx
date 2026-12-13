import Link from 'next/link';
import {
  Search,
  ArrowUpRight,
  MapPin,
  BookmarkPlus,
  TrendingUp,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Filter,
  CircleDot,
} from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { saveJob } from '@/app/actions';
import { ELIGIBILITY_LABELS, type Eligibility } from '@/lib/jobs/eligibility';
import type { EligibilityResult } from '@/lib/jobs/eligibility';
import {
  primaryCategory,
  applicationFeedRole,
  FEED_CATEGORY_META,
  type FeedCategory,
} from '@/lib/jobs/feed-consistency';

type EligibilityStatus = Eligibility;

/** Build a /opportunities href preserving the current filters and category. */
function feedHref(opts: {
  q?: string;
  sort?: string;
  category?: string;
  page?: number;
}): string {
  const params = new URLSearchParams();
  if (opts.q) params.set('q', opts.q);
  if (opts.sort && opts.sort !== 'fit') params.set('sort', opts.sort);
  if (opts.category && opts.category !== 'best') params.set('category', opts.category);
  if (opts.page && opts.page > 1) params.set('page', String(opts.page));
  const query = params.toString();
  return `/opportunities${query ? `?${query}` : ''}`;
}

interface FeedCard {
  id: string;
  job_id: string;
  title: string;
  company: string;
  location: string;
  source: string;
  listing_url: string;
  published_at: string | null;
  last_verified_at: string | null;
  eligibility: EligibilityResult | null;
  match_created_at: string;
  saved: boolean;
}

/** Local icon map for feed categories (labels/overlines come from the shared
 *  feed-consistency module to keep the categorization logic single-sourced). */
const CATEGORY_ICONS: Record<FeedCategory, React.ReactNode> = {
  best: <TrendingUp size={18} />,
  needs_review: <ShieldQuestion size={18} />,
  not_qualified: <ShieldAlert size={18} />,
  recent: <CircleDot size={18} />,
  saved: <BookmarkPlus size={18} />,
  applied: <ShieldCheck size={18} />,
};

function StatusBadge({ status }: { status: EligibilityStatus | null }) {
  if (!status) {
    return (
      <span className="eligibility-badge unknown">
        <ShieldQuestion size={13} /> Not assessed
      </span>
    );
  }
  const cls =
    status === 'QUALIFIED' ? 'qualified' : status === 'NOT_QUALIFIED' ? 'not-qualified' : 'needs-review';
  const icon =
    status === 'QUALIFIED' ? (
      <ShieldCheck size={13} />
    ) : status === 'NOT_QUALIFIED' ? (
      <ShieldAlert size={13} />
    ) : (
      <ShieldQuestion size={13} />
    );
  return (
    <span className={`eligibility-badge ${cls}`}>
      {icon} {ELIGIBILITY_LABELS[status]}
    </span>
  );
}

function MatchedQualifications({ result }: { result: EligibilityResult }) {
  const satisfied = result.requirements.filter((r) => r.state === 'SATISFIED');
  const missing = result.requirements.filter(
    (r) => r.state === 'NOT_SATISFIED' || r.state === 'UNKNOWN' || r.state === 'UNASSESSED',
  );
  const conflicts = result.requirements.filter((r) => r.state === 'CONFLICTED');
  return (
    <div className="feed-qualifications">
      {satisfied.length > 0 && (
        <div className="qual-group">
          <span className="qual-label satisfied">Matching qualifications</span>
          <ul>
            {satisfied.slice(0, 4).map((r, i) => (
              <li key={i}>{r.text}</li>
            ))}
          </ul>
        </div>
      )}
      {missing.length > 0 && (
        <div className="qual-group">
          <span className="qual-label missing">Missing or uncertain</span>
          <ul>
            {missing.slice(0, 4).map((r, i) => (
              <li key={i}>{r.text}</li>
            ))}
          </ul>
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="qual-group">
          <span className="qual-label conflict">Conflicting</span>
          <ul>
            {conflicts.slice(0, 4).map((r, i) => (
              <li key={i}>{r.text}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function FitBreakdown({ result }: { result: EligibilityResult }) {
  return (
    <div className="fit-breakdown">
      <div className="fit-score-line">
        <span className="fit-score">{result.fitScore}</span>
        <span className="fit-max">/ 100 fit</span>
        {typeof result.confidenceScore === 'number' && (
          <span className="fit-max"> · {result.confidenceScore}% evidence confidence</span>
        )}
      </div>
      <div className="fit-components">
        {result.components.map((c) => (
          <div className="fit-component" key={c.name}>
            <div className="fit-component-head">
              <span>{c.name}</span>
              <span>
                {c.value}/{c.max}
              </span>
            </div>
            <div className="fit-bar" role="img" aria-label={`${c.name}: ${c.value} of ${c.max}`}>
              <div className="fit-bar-fill" style={{ width: `${c.value}%` }} />
            </div>
            <small>{c.note}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function RecommendationPreview({ result }: { result: EligibilityResult }) {
  const rec = result.recommendation;
  if (!rec.attractive.length && !rec.disadvantages.length && !rec.uncertainties.length) return null;
  return (
    <div className="feed-recommendation">
      {rec.attractive.length > 0 && (
        <div className="rec-group">
          <span className="qual-label satisfied">Why it fits</span>
          <ul>
            {rec.attractive.slice(0, 2).map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      {rec.disadvantages.length > 0 && (
        <div className="rec-group">
          <span className="qual-label conflict">Watch out</span>
          <ul>
            {rec.disadvantages.slice(0, 2).map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      {rec.uncertainties.length > 0 && (
        <div className="rec-group">
          <span className="qual-label missing">Uncertain</span>
          <ul>
            {rec.uncertainties.slice(0, 2).map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function FeedCardView({ card }: { card: FeedCard }) {
  return (
    <article className="feed-card">
      <div className="feed-card-head">
        <div>
          <h3>
            <Link href={`/jobs/${card.job_id}`}>{card.title}</Link>
          </h3>
          <div className="feed-card-meta">
            {card.company} · {card.source}
            {card.location ? (
              <>
                {' · '}
                <MapPin size={13} /> {card.location}
              </>
            ) : null}
          </div>
        </div>
        <StatusBadge status={card.eligibility?.eligibility ?? null} />
      </div>
      {card.eligibility ? (
        <>
          <FitBreakdown result={card.eligibility} />
          <MatchedQualifications result={card.eligibility} />
          <RecommendationPreview result={card.eligibility} />
          <div className="feed-card-foot">
            <span className="feed-discovery">
              Discovered {new Date(card.match_created_at).toLocaleDateString()}
              {card.last_verified_at
                ? ` · source verified ${new Date(card.last_verified_at).toLocaleDateString()}`
                : ''}
            </span>
          </div>
        </>
      ) : (
        <p className="feed-unassessed">
          Not assessed yet. Open the listing to run a deterministic match and eligibility assessment.
        </p>
      )}
      <div className="feed-card-actions">
        <Link href={`/jobs/${card.job_id}`} className="button button-small button-dark">
          View details & match
        </Link>
        <a
          href={card.listing_url}
          target="_blank"
          rel="noopener noreferrer"
          className="button button-small button-ghost"
        >
          Original listing <ArrowUpRight size={14} />
        </a>
        {!card.saved && (
          <form action={saveJob}>
            <input type="hidden" name="job_id" value={card.job_id} />
            <button className="button button-small button-ghost" aria-label={`Save ${card.title}`}>
              <BookmarkPlus size={15} /> Save
            </button>
          </form>
        )}
      </div>
    </article>
  );
}

export default async function Opportunities({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    sort?: string;
    category?: string;
    page?: string;
    error?: string;
  }>;
}) {
  const { db, user } = await requireUser();
  const p = await searchParams;
  const q = (p.q ?? '').trim();
  const sort = p.sort === 'fit' ? 'fit' : p.sort === 'date' ? 'date' : 'fit';
  const category = (p.category ?? 'best').replace(/[^a-z_]/g, '') as FeedCategory;
  const page = Math.max(1, Number.parseInt(p.page ?? '1', 10) || 1);
  const size = 12;

  // Feed sources:
  //  - job_matches: analyzed opportunities with stored eligibility results.
  //  - applications: saved/applied jobs.
  //  - jobs: active listings not yet analyzed (recently discovered).
  const [matches, applications, jobs] = await Promise.all([
    db
      .from('job_matches')
      .select('job_id,eligibility,created_at,jobs(id,title,company,location,source,listing_url,published_at,last_verified_at)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(200),
    db
      .from('applications')
      .select('job_id,status,created_at,jobs(id,title,company,location,source,listing_url,published_at,last_verified_at)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(200),
    db
      .from('jobs')
      .select('id,title,company,location,source,listing_url,published_at,last_verified_at')
      .eq('active', true)
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(100),
  ]);

  const analyzedIds = new Set((matches.data ?? []).map((m) => m.job_id));
  // Distinguish saved (bookmarked, not submitted) from applied (submitted).
  // The feed-consistency module derives the role from the actual application
  // status so a saved-but-not-applied job is never shown as 'applied'.
  const appliedIds = new Set(
    (applications.data ?? [])
      .filter((a) => applicationFeedRole((a as { status?: string }).status) === 'applied')
      .map((a) => a.job_id),
  );
  const savedIds = new Set(
    (applications.data ?? [])
      .filter((a) => applicationFeedRole((a as { status?: string }).status) === 'saved')
      .map((a) => a.job_id),
  );

  const cards: FeedCard[] = [];
  for (const m of matches.data ?? []) {
    const job = Array.isArray(m.jobs) ? m.jobs[0] : m.jobs;
    if (!job) continue;
    cards.push({
      id: m.job_id,
      job_id: job.id,
      title: job.title,
      company: job.company,
      location: job.location ?? '',
      source: job.source,
      listing_url: job.listing_url,
      published_at: job.published_at,
      last_verified_at: job.last_verified_at,
      eligibility: (m.eligibility as EligibilityResult | null) ?? null,
      match_created_at: m.created_at,
      saved: savedIds.has(job.id),
    });
  }
  for (const a of applications.data ?? []) {
    const job = Array.isArray(a.jobs) ? a.jobs[0] : a.jobs;
    if (!job || analyzedIds.has(job.id)) continue;
    cards.push({
      id: a.job_id,
      job_id: job.id,
      title: job.title,
      company: job.company,
      location: job.location ?? '',
      source: job.source,
      listing_url: job.listing_url,
      published_at: job.published_at,
      last_verified_at: job.last_verified_at,
      eligibility: null,
      match_created_at: a.created_at,
      saved: true,
    });
  }
  for (const job of jobs.data ?? []) {
    if (analyzedIds.has(job.id) || appliedIds.has(job.id)) continue;
    cards.push({
      id: job.id,
      job_id: job.id,
      title: job.title,
      company: job.company,
      location: job.location ?? '',
      source: job.source,
      listing_url: job.listing_url,
      published_at: job.published_at,
      last_verified_at: job.last_verified_at,
      eligibility: null,
      match_created_at: job.published_at ?? new Date().toISOString(),
      saved: false,
    });
  }

  // Categorize, filter by search, sort, and paginate.
  const categorized = cards.map((card) => ({
    card,
    category: primaryCategory(
      card.eligibility?.eligibility ?? null,
      card.saved,
      appliedIds.has(card.job_id),
    ),
  }));
  const filtered = q
    ? categorized.filter(
        (entry) =>
          `${entry.card.title} ${entry.card.company} ${entry.card.location}`
            .toLowerCase()
            .includes(q.toLowerCase()),
      )
    : categorized;
  const bucket = category === 'recent' || category === 'saved' ? filtered : filtered;
  const inCategory = bucket.filter((entry) => entry.category === category);
  const sorted = [...inCategory].sort((a, b) => {
    if (sort === 'date') {
      return (
        new Date(b.card.match_created_at).getTime() - new Date(a.card.match_created_at).getTime()
      );
    }
    const aScore = a.card.eligibility?.fitScore ?? -1;
    const bScore = b.card.eligibility?.fitScore ?? -1;
    return bScore - aScore;
  });
  const pageCards = sorted.slice((page - 1) * size, page * size);

  const categories: Array<[FeedCategory, number]> = [
    ['best', categorized.filter((e) => e.category === 'best').length],
    ['needs_review', categorized.filter((e) => e.category === 'needs_review').length],
    ['not_qualified', categorized.filter((e) => e.category === 'not_qualified').length],
    ['recent', categorized.filter((e) => e.category === 'recent').length],
    ['saved', categorized.filter((e) => e.category === 'saved').length],
    ['applied', categorized.filter((e) => e.category === 'applied').length],
  ];

  const totalCount = inCategory.length;
  const morePages = totalCount > page * size;

  return (
    <Shell active="/opportunities" email={user.email || ''}>
      <div className="topline">
        YOUR WORKSPACE <span className="slash">/</span> OPPORTUNITIES
      </div>
      <div className="page-heading">
        <div className="eyebrow">
          <span className="eyebrow-dot" /> THE OPPORTUNITIES AHEAD
        </div>
        <h1>
          Your personalized <span>feed.</span>
        </h1>
        <p>
          Every opportunity is assessed using AI-assisted requirement interpretation and evidence-checked scoring. Fit scores are
          transparent estimates, never a promise of an interview or offer.
        </p>
      </div>

      <form className="feed-controls" action="/opportunities" method="get">
        <div className="feed-search">
          <Search size={16} />
          <input name="q" maxLength={100} defaultValue={q} placeholder="Search title, company or location" />
        </div>
        <select name="sort" defaultValue={sort} aria-label="Sort">
          <option value="fit">Sort by fit</option>
          <option value="date">Sort by discovery</option>
        </select>
        <button className="button button-dark" type="submit">
          <Filter size={15} /> Filter
        </button>
      </form>

      {typeof p.error === 'string' && <div className="alert error">{p.error}</div>}

      <nav className="feed-categories" aria-label="Feed categories">
        {categories.map(([key, count]) => (
          <Link
            key={key}
            href={feedHref({ q, sort, category: key })}
            className={`feed-category ${category === key ? 'active' : ''}`}
            aria-current={category === key ? 'page' : undefined}
          >
            {CATEGORY_ICONS[key]}
            {FEED_CATEGORY_META[key].label}
            <span className="feed-category-count">{count}</span>
          </Link>
        ))}
      </nav>

      <div className="results-heading">
        <div>
          <div className="overline">{FEED_CATEGORY_META[category].overline}</div>
          <h3>{FEED_CATEGORY_META[category].label}</h3>
        </div>
        <span>{totalCount} {totalCount === 1 ? 'opportunity' : 'opportunities'}</span>
      </div>

      {pageCards.length > 0 ? (
        <div className="feed-grid">
          {pageCards.map((entry) => (
            <FeedCardView key={entry.card.id} card={entry.card} />
          ))}
        </div>
      ) : (
        <div className="panel empty-state big-empty">
          <div className="empty-orbit">✳</div>
          <h3>
            {q ? 'No opportunities match your search.' : 'Nothing in this category yet.'}
          </h3>
          <p>
            {q
              ? 'Try a different search term or another category.'
              : 'Analyze jobs from Discover to see them here. Your feed updates as matches are assessed.'}
          </p>
          {q ? (
            <Link href="/opportunities" className="button button-small button-ghost">
              Clear filters
            </Link>
          ) : (
            <Link href="/jobs" className="button button-small button-ghost">
              Discover jobs
            </Link>
          )}
        </div>
      )}

      {morePages && (
        <nav className="pagination" aria-label="Feed pages">
          {page > 1 && (
            <Link href={feedHref({ q, sort, category, page: page - 1 })}>← Previous</Link>
          )}
          <span>Page {page}</span>
          <Link href={feedHref({ q, sort, category, page: page + 1 })}>Next →</Link>
        </nav>
      )}

      <p className="disclaimer">
        Eligibility verdicts are deterministic and based only on the requirements extracted from the listing
        and the facts in your profile. A QUALIFIED verdict means your profile satisfies every mandatory
        requirement we could verify — it is not a guarantee of hiring.
      </p>
    </Shell>
  );
}
