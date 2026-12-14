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
  Layers,
} from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { adminClient } from '@/lib/supabase/admin';
import { Shell } from '@/components/Shell';
import { saveJob } from '@/app/actions';
import { assessEligibility, ELIGIBILITY_LABELS, type Eligibility, type EligibilityResult } from '@/lib/jobs/eligibility';
import { buildCandidateEvidence } from '@/lib/jobs/match';
import { profileFromRaw } from '@/lib/jobs/profile-model';
import { ensureCentralJobIntelligence, readCentralJobIntelligence, toEligibilityRequirements, type CentralJobIntelligence } from '@/lib/jobs/central-job-intelligence';
import {
  primaryCategory,
  applicationFeedRole,
  FEED_CATEGORY_META,
  type FeedCategory,
} from '@/lib/jobs/feed-consistency';

type EligibilityStatus = Eligibility;
type PersonalEligibility = EligibilityResult & {
  scoringMethod: 'central_ai_personal_v1';
  centralJobEvaluation: {
    status: 'ready';
    requirementCount: number;
    confidence: number;
    jobFamily: string;
    industryTags: string[];
    seniority: string;
    workplaceArrangement: string;
    employmentType: string;
    skills: string[];
  };
};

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
  description: string;
  match_created_at: string;
  saved: boolean;
  eligibility: PersonalEligibility | null;
  centralIntelligence: CentralJobIntelligence | null;
}

/** Preserve every active filter when changing tabs, pages or sort order. */
function feedHref(opts: {
  q?: string;
  sort?: string;
  category?: string;
  page?: number;
  role?: string;
  seniority?: string;
  workplace?: string;
  employment?: string;
  skill?: string;
  industry?: string;
  location?: string;
  min_fit?: string;
  max_fit?: string;
  requirement_category?: string;
  requirement?: string;
  requirement_kind?: string;
  company?: string;
  source?: string;
}): string {
  const params = new URLSearchParams();
  for (const key of ['q', 'role', 'seniority', 'workplace', 'employment', 'industry', 'skill', 'location', 'min_fit', 'max_fit', 'requirement_category', 'requirement', 'requirement_kind', 'company', 'source'] as const) {
    const value = opts[key]?.trim();
    if (value) params.set(key, value);
  }
  if (opts.sort && opts.sort !== 'fit') params.set('sort', opts.sort);
  if (opts.category && opts.category !== 'all') params.set('category', opts.category);
  if (opts.page && opts.page > 1) params.set('page', String(opts.page));
  const query = params.toString();
  return `/opportunities${query ? `?${query}` : ''}`;
}

const CATEGORY_ICONS: Record<FeedCategory, React.ReactNode> = {
  all: <Layers size={18} />,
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
        <CircleDot size={13} /> Awaiting match
      </span>
    );
  }
  const cls =
    status === 'QUALIFIED' ? 'qualified' : status === 'NOT_QUALIFIED' ? 'not-qualified' : 'needs-review';
  const icon =
    status === 'QUALIFIED' ? <ShieldCheck size={13} /> :
    status === 'NOT_QUALIFIED' ? <ShieldAlert size={13} /> :
    <ShieldQuestion size={13} />;
  return (
    <span className={`eligibility-badge ${cls}`}>
      {icon} {ELIGIBILITY_LABELS[status]}
    </span>
  );
}

function FitBreakdown({ result }: { result: PersonalEligibility }) {
  return (
    <div className="fit-breakdown">
      <div className="fit-score-line">
        <span className="fit-score">{result.fitScore}</span>
        <span className="fit-max">/ 100 personal fit</span>
        <span className="fit-max"> · {result.confidenceScore}% evidence confidence</span>
      </div>
      <div className="fit-components">
        {result.components.map((component) => (
          <div className="fit-component" key={component.name}>
            <div className="fit-component-head">
              <span>{component.name}</span>
              <span>{component.value}/{component.max}</span>
            </div>
            <div className="fit-bar" role="img" aria-label={`${component.name}: ${component.value} of ${component.max}`}>
              <div className="fit-bar-fill" style={{ width: `${component.value}%` }} />
            </div>
            <small>{component.note}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function PersonalEvidence({ result }: { result: PersonalEligibility }) {
  const satisfied = result.requirements.filter((item) => item.state === 'SATISFIED');
  const uncertain = result.requirements.filter((item) => item.state === 'UNKNOWN' || item.state === 'UNASSESSED');
  const missing = result.requirements.filter((item) => item.state === 'NOT_SATISFIED' || item.state === 'CONFLICTED');
  return (
    <div className="feed-qualifications">
      {satisfied.length > 0 && (
        <div className="qual-group">
          <span className="qual-label satisfied">Matching qualifications</span>
          <ul>{satisfied.slice(0, 3).map((item, index) => <li key={index}>{item.text}</li>)}</ul>
        </div>
      )}
      {missing.length > 0 && (
        <div className="qual-group">
          <span className="qual-label conflict">Gaps to consider</span>
          <ul>{missing.slice(0, 3).map((item, index) => <li key={index}>{item.text}</li>)}</ul>
        </div>
      )}
      {uncertain.length > 0 && (
        <div className="qual-group">
          <span className="qual-label missing">Not confirmed in your profile</span>
          <ul>{uncertain.slice(0, 3).map((item, index) => <li key={index}>{item.text}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function CentralJobTags({ intelligence }: { intelligence: CentralJobIntelligence }) {
  const tags = [
    intelligence.job_family,
    intelligence.seniority === 'unknown' ? '' : intelligence.seniority.replaceAll('_', ' '),
    intelligence.workplace_arrangement === 'unknown' ? '' : intelligence.workplace_arrangement.replaceAll('_', ' '),
    intelligence.employment_type === 'unknown' ? '' : intelligence.employment_type.replaceAll('_', ' '),
    ...intelligence.industry_tags.slice(0, 2),
  ].filter(Boolean);
  return (
    <div className="feed-ai-tags" aria-label="AI-extracted job attributes">
      {tags.map((tag, index) => <span className="feed-ai-tag" key={`${tag}-${index}`}>{tag}</span>)}
      {intelligence.skills.length > 0 && (
        <span className="feed-ai-skills">Skills: {intelligence.skills.slice(0, 5).join(' · ')}</span>
      )}
    </div>
  );
}

function FeedScoreBadge({ card }: { card: FeedCard }) {
  if (card.eligibility && card.eligibility.centralJobEvaluation.requirementCount > 0) {
    const provisional = card.eligibility.centralJobEvaluation.confidence < 0.85;
    return (
      <span className={`feed-score-chip${provisional ? ' provisional' : ''}`}
        aria-label={`Personal fit score ${card.eligibility.fitScore} out of 100${provisional ? ', provisional central extraction' : ''}`}>
        <strong>{card.eligibility.fitScore}</strong><span>/100 fit</span>
        {provisional && <small>Provisional</small>}
      </span>
    );
  }
  if (!card.centralIntelligence) {
    return <span className="feed-score-chip pending">AI evaluation pending</span>;
  }
  if (card.centralIntelligence.requirements.length === 0) {
    return <span className="feed-score-chip pending">Insufficient job data</span>;
  }
  return <span className="feed-score-chip pending">Complete profile to score</span>;
}

function FeedCardView({ card }: { card: FeedCard }) {
  const hasPersonalScore = !!card.eligibility &&
    card.eligibility.centralJobEvaluation.requirementCount > 0;
  return (
    <article className="feed-card">
      <div className="feed-card-head">
        <div>
          <div className="feed-card-title-row">
            <h3><Link href={`/jobs/${card.job_id}`}>{card.title}</Link></h3>
            <FeedScoreBadge card={card} />
          </div>
          <div className="feed-card-meta">
            {card.company} · {card.source}
            {card.location ? <> · <MapPin size={13} /> {card.location}</> : null}
          </div>
        </div>
        <StatusBadge status={hasPersonalScore ? card.eligibility?.eligibility ?? null : null} />
      </div>

      {card.centralIntelligence && <CentralJobTags intelligence={card.centralIntelligence} />}

      {hasPersonalScore && card.eligibility ? (
        <>
          <FitBreakdown result={card.eligibility} />
          <PersonalEvidence result={card.eligibility} />
        </>
      ) : (
        <p className="feed-unassessed">
          {card.centralIntelligence
            ? card.centralIntelligence.requirements.length === 0
              ? 'The central AI evaluation found no assessable requirements, so Meridian will not invent a personal fit score.'
              : 'The central AI evaluation is not yet sufficiently complete to produce a reliable personal fit score. This stays in All opportunities.'
            : 'Central AI job evaluation is pending. This opportunity remains visible in All opportunities; no unsupported fit score is shown.'}
        </p>
      )}

      <div className="feed-card-foot">
        <span className="feed-discovery">
          Discovered {new Date(card.match_created_at).toLocaleDateString()}
          {card.last_verified_at ? ` · source verified ${new Date(card.last_verified_at).toLocaleDateString()}` : ''}
        </span>
        {card.centralIntelligence && (
          <span className="feed-discovery">Shared job analysis · {Math.round(card.centralIntelligence.jobCoverageConfidence * 100)}% extraction confidence</span>
        )}
      </div>
      <div className="feed-card-actions">
        <Link href={`/jobs/${card.job_id}`} className="button button-small button-dark">
          View opportunity
        </Link>
        <a href={card.listing_url} target="_blank" rel="noopener noreferrer" className="button button-small button-ghost">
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

function uniqueValues(cards: FeedCard[], getValue: (item: CentralJobIntelligence) => string): string[] {
  return [...new Set(cards
    .map((card) => card.centralIntelligence ? getValue(card.centralIntelligence).trim() : '')
    .filter((value) => value && value.toLowerCase() !== 'unknown'))]
    .sort((a, b) => a.localeCompare(b));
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
    role?: string;
    max_fit?: string;
    requirement_category?: string;
    requirement?: string;
    requirement_kind?: string;
    company?: string;
    source?: string;
    seniority?: string;
    workplace?: string;
    employment?: string;
    skill?: string;
    industry?: string;
    location?: string;
    min_fit?: string;
  }>;
}) {
  const { db, user } = await requireUser();
  const p = await searchParams;
  const q = (p.q ?? '').trim().slice(0, 100);
  const sort = p.sort === 'date' ? 'date' : 'fit';
  const validCategories: FeedCategory[] = ['all', 'best', 'needs_review', 'not_qualified', 'recent', 'saved', 'applied'];
  const requestedCategory = (p.category ?? 'all') as FeedCategory;
  const category = validCategories.includes(requestedCategory) ? requestedCategory : 'all';
  const page = Math.max(1, Number.parseInt(p.page ?? '1', 10) || 1);
  const size = 12;
  const filters = {
    role: (p.role ?? '').slice(0, 120),
    seniority: (p.seniority ?? '').slice(0, 40),
    workplace: (p.workplace ?? '').slice(0, 40),
    employment: (p.employment ?? '').slice(0, 40),
    skill: (p.skill ?? '').slice(0, 100),
    industry: (p.industry ?? '').slice(0, 80),
    location: (p.location ?? '').slice(0, 100),
    min_fit: ['50', '60', '70', '80', '90'].includes(p.min_fit ?? '') ? p.min_fit ?? '' : '',
    max_fit: ['50', '60', '70', '80', '90', '100'].includes(p.max_fit ?? '') ? p.max_fit ?? '' : '',
    requirement_category: ['skill', 'experience', 'responsibility', 'education', 'license', 'language', 'location', 'work_preference', 'employment_type', 'compensation', 'industry', 'seniority', 'constraint', 'other'].includes(p.requirement_category ?? '') ? p.requirement_category ?? '' : '',
    requirement: (p.requirement ?? '').slice(0, 100),
    requirement_kind: ['mandatory', 'preferred'].includes(p.requirement_kind ?? '') ? p.requirement_kind ?? '' : '',
    company: (p.company ?? '').slice(0, 100),
    source: (p.source ?? '').slice(0, 80),
  };

  // Load the complete active opportunity inventory in stable, bounded pages.
  // Search, AI facets, category counts and fit ranking all operate on this same
  // complete set rather than a newest-250 preview.
  const loadAllActiveJobs = async (): Promise<unknown[]> => {
    const all: unknown[] = [];
    const batchSize = 500;
    let offset = 0;
    while (true) {
      const { data, error } = await db.from('jobs')
        .select('id,title,company,location,source,listing_url,published_at,last_verified_at,description,active')
        .eq('active', true)
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: true })
        .range(offset, offset + batchSize - 1);
      if (error) throw new Error('Could not load the complete opportunity inventory.');
      const batch = data ?? [];
      all.push(...batch);
      if (batch.length < batchSize) break;
      offset += batchSize;
    }
    return all;
  };
  const allActiveJobsPromise = loadAllActiveJobs();

  const profileQuery = db.from('profiles')
    .select('headline,location,summary,skills,desired_roles,work_preferences,languages,licenses,certifications,work_authorization,employment_preferences,salary_expectations,career_goals,additional_qualifications')
    .eq('user_id', user.id)
    .maybeSingle();

  const [matches, applications, jobs, profileResult, entriesResult] = await Promise.all([
    db.from('job_matches')
      .select('job_id,created_at,jobs(id,title,company,location,source,listing_url,published_at,last_verified_at,description,active)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(250),
    db.from('applications')
      .select('job_id,status,created_at,jobs(id,title,company,location,source,listing_url,published_at,last_verified_at,description,active)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(250),
    allActiveJobsPromise,
    profileQuery,
    db.from('career_entries')
      .select('kind,title,organization,start_date,end_date,description')
      .eq('user_id', user.id)
      .order('start_date', { ascending: false, nullsFirst: false })
      .limit(51),
  ]);

  const savedIds = new Set(
    (applications.data ?? [])
      .filter((item) => applicationFeedRole((item as { status?: string }).status) === 'saved')
      .map((item) => item.job_id),
  );
  const appliedIds = new Set(
    (applications.data ?? [])
      .filter((item) => applicationFeedRole((item as { status?: string }).status) === 'applied')
      .map((item) => item.job_id),
  );

  const cardsById = new Map<string, FeedCard>();
  const addJob = (rawJob: unknown, timestamp: string | null, saved = false) => {
    const job = Array.isArray(rawJob) ? rawJob[0] : rawJob;
    if (!job || typeof job !== 'object') return;
    const value = job as Record<string, unknown>;
    if (typeof value.id !== 'string' || value.active === false) return;
    const id = value.id;
    const existing = cardsById.get(id);
    cardsById.set(id, {
      id,
      job_id: id,
      title: String(value.title ?? ''),
      company: String(value.company ?? ''),
      location: String(value.location ?? ''),
      source: String(value.source ?? ''),
      listing_url: String(value.listing_url ?? ''),
      published_at: typeof value.published_at === 'string' ? value.published_at : null,
      last_verified_at: typeof value.last_verified_at === 'string' ? value.last_verified_at : null,
      description: String(value.description ?? ''),
      match_created_at: existing?.match_created_at ?? timestamp ?? String(value.published_at ?? new Date().toISOString()),
      saved: existing?.saved ?? saved,
      eligibility: null,
      centralIntelligence: null,
    });
  };

  for (const match of matches.data ?? []) addJob(match.jobs, match.created_at, savedIds.has(match.job_id));
  for (const application of applications.data ?? []) addJob(application.jobs, application.created_at, savedIds.has(application.job_id));
  for (const job of jobs) {
    const value = job as Record<string, unknown>;
    addJob(job, typeof value.published_at === 'string' ? value.published_at : null, savedIds.has(String(value.id ?? '')));
  }

  const cards = [...cardsById.values()].map((card) => ({
    ...card,
    saved: savedIds.has(card.job_id),
  }));

  const descriptions = new Map(cards.map((card) => [card.job_id, card.description]));
  // Central job intelligence is platform-level data shared by every user.
  // Read it through the server-only admin client so a session/RLS mismatch
  // cannot silently turn all evaluated jobs into "pending" cards.
  const centralAdmin = adminClient();
  const centralByJob = await readCentralJobIntelligence(centralAdmin, cards.map((card) => card.job_id), descriptions);

  // The ingestion worker performs this centrally for new listings. This
  // bounded lazy catch-up covers older/imported records and never sends a
  // candidate profile to AI. A job is evaluated once per description version.
  const searchNeedle = q.toLowerCase();
  const pendingCentralJobs = cards
    .filter((card) => !centralByJob.has(card.job_id) && card.description.trim().length >= 40)
    // When a person searches for a specific opportunity, prioritize evaluating
    // those matching listings so their personal scores can appear immediately.
    .filter((card) => !searchNeedle || [
      card.title, card.company, card.location, card.description.replace(/<[^>]*>/g, ' '),
    ].join(' ').toLowerCase().includes(searchNeedle))
    .sort((a, b) => new Date(b.match_created_at).getTime() - new Date(a.match_created_at).getTime())
    // A targeted search evaluates its matching listing first. The default feed
    // evaluates only two jobs per request so provider RPM limits are respected.
    .slice(0, searchNeedle ? 1 : 2);
  for (const card of pendingCentralJobs) {
    const outcome = await ensureCentralJobIntelligence(centralAdmin, {
      id: card.job_id,
      title: card.title,
      company: card.company,
      location: card.location,
      source: card.source,
      description: card.description,
    });
    if (outcome.status === 'ready') centralByJob.set(card.job_id, outcome.value);
  }

  const entries = entriesResult.data ?? [];
  const profile = profileResult.data;
  // A sparse or temporarily unavailable profile must not suppress the score
  // for every job. Missing facts remain UNKNOWN inside assessEligibility,
  // reduce evidence confidence, and never count as satisfied requirements.
  // Cap the evidence input at 50 entries (the same bound as the profile UI),
  // rather than making an entire feed unscorable.
  const scoringEntries = entries.slice(0, 50);
  const candidateEvidence = buildCandidateEvidence({
    profile: { summary: profile?.summary ?? '', skills: profile?.skills ?? '' },
    careerEntries: scoringEntries,
  });
  const candidateProfile = profileFromRaw({
    ...(profile ?? {}),
    experience: scoringEntries.filter((entry) => entry.kind === 'experience').map((entry) => ({
      kind: 'experience' as const,
      title: entry.title,
      organization: entry.organization,
      start_date: entry.start_date,
      end_date: entry.end_date,
      description: entry.description,
      verified: true,
    })),
    education: scoringEntries.filter((entry) => entry.kind === 'education').map((entry) => ({
      kind: 'education' as const,
      title: entry.title,
      organization: entry.organization,
      start_date: entry.start_date,
      end_date: entry.end_date,
      description: entry.description,
      verified: true,
    })),
  });

  candidateProfile.certifications = [
    ...candidateProfile.certifications,
    ...scoringEntries.filter((entry) => entry.kind === 'certification').map((entry) => ({
      name: entry.title,
      expires_at: null,
      verified: true,
    })),
  ];

  const personalizedCards = cards.map((card): FeedCard => {
    const centralIntelligence = centralByJob.get(card.job_id) ?? null;
    if (!centralIntelligence) {
      return { ...card, centralIntelligence, eligibility: null };
    }
    const requirements = toEligibilityRequirements(centralIntelligence);
    const personal = assessEligibility({
      description: card.description.replace(/<[^>]*>/g, ' '),
      candidateEvidence,
      profile: candidateProfile,
      requirements,
      centralExtractionConfidence: centralIntelligence.jobCoverageConfidence,
      job: {
        location: card.location,
        workplace_type: centralIntelligence.workplace_arrangement,
        employment_type: centralIntelligence.employment_type,
      },
    });
    return {
      ...card,
      centralIntelligence,
      eligibility: {
        ...personal,
        scoringMethod: 'central_ai_personal_v1',
        centralJobEvaluation: {
          status: 'ready',
          requirementCount: centralIntelligence.requirements.length,
          confidence: centralIntelligence.jobCoverageConfidence,
          jobFamily: centralIntelligence.job_family,
          industryTags: centralIntelligence.industry_tags,
          seniority: centralIntelligence.seniority,
          workplaceArrangement: centralIntelligence.workplace_arrangement,
          employmentType: centralIntelligence.employment_type,
          skills: centralIntelligence.skills,
        },
      },
    };
  });

  const withCategory = personalizedCards.map((card) => ({
    card,
    category: primaryCategory(
      card.eligibility?.eligibility ?? null,
      card.saved,
      appliedIds.has(card.job_id),
      Boolean(card.centralIntelligence &&
        card.centralIntelligence.requirements.length > 0 &&
        card.centralIntelligence.jobCoverageConfidence >= 0.85),
    ),
  }));

  const matchesFilters = (card: FeedCard) => {
    const intelligence = card.centralIntelligence;
    const searchable = [
      card.title, card.company, card.location, card.source,
      intelligence?.job_family ?? '',
      ...(intelligence?.industry_tags ?? []),
      ...(intelligence?.skills ?? []),
      ...(intelligence?.requirements.flatMap((item) => [item.text, item.context, item.quote]) ?? []),
    ].concat(card.description.replace(/<[^>]*>/g, ' ')).join(' ').toLowerCase();
    if (q && !searchable.includes(q.toLowerCase())) return false;
    if (filters.location && !card.location.toLowerCase().includes(filters.location.toLowerCase())) return false;
    if (filters.company && !card.company.toLowerCase().includes(filters.company.toLowerCase())) return false;
    if (filters.source && !card.source.toLowerCase().includes(filters.source.toLowerCase())) return false;
    if (filters.role && intelligence?.job_family.toLowerCase() !== filters.role.toLowerCase()) return false;
    if (filters.seniority && intelligence?.seniority !== filters.seniority) return false;
    if (filters.workplace && intelligence?.workplace_arrangement !== filters.workplace) return false;
    if (filters.employment && intelligence?.employment_type !== filters.employment) return false;
    if (filters.industry && !intelligence?.industry_tags.some((item) => item.toLowerCase() === filters.industry.toLowerCase())) return false;
    if (filters.requirement_category && !intelligence?.requirements.some((item) => item.category === filters.requirement_category)) return false;
    if (filters.requirement) {
      const requirementSearch = (intelligence?.requirements ?? [])
        .map((item) => [item.text, item.context, item.quote].join(' '))
        .join(' ')
        .toLowerCase();
      if (!requirementSearch.includes(filters.requirement.toLowerCase())) return false;
    }
    if (filters.requirement_kind && !intelligence?.requirements.some((item) =>
      filters.requirement_kind === 'mandatory' ? item.mandatory : !item.mandatory)) return false;
    if (filters.skill) {
      const haystack = [
        ...(intelligence?.skills ?? []),
        ...(intelligence?.requirements.map((item) => item.text) ?? []),
      ].join(' ').toLowerCase();
      if (!haystack.includes(filters.skill.toLowerCase())) return false;
    }
    if (filters.min_fit) {
      if (!card.eligibility || card.eligibility.requirements.length === 0 ||
          card.eligibility.fitScore < Number(filters.min_fit)) return false;
    }
    if (filters.max_fit) {
      if (!card.eligibility || card.eligibility.requirements.length === 0 ||
          card.eligibility.fitScore > Number(filters.max_fit)) return false;
    }
    return true;
  };

  const filtered = withCategory.filter((entry) =>
    (category === 'all' || entry.category === category) && matchesFilters(entry.card),
  );
  const sorted = [...filtered].sort((a, b) => {
    if (sort === 'date') {
      return new Date(b.card.match_created_at).getTime() - new Date(a.card.match_created_at).getTime();
    }
    return (b.card.eligibility?.fitScore ?? -1) - (a.card.eligibility?.fitScore ?? -1);
  });
  const pageCards = sorted.slice((page - 1) * size, page * size);
  const totalCount = sorted.length;
  const morePages = totalCount > page * size;

  const filterCounts = (candidate: FeedCard) => matchesFilters(candidate);
  const categoryCounts: Array<[FeedCategory, number]> = [
    ['all', personalizedCards.filter(filterCounts).length],
    ['best', withCategory.filter((entry) => entry.category === 'best' && filterCounts(entry.card)).length],
    ['needs_review', withCategory.filter((entry) => entry.category === 'needs_review' && filterCounts(entry.card)).length],
    ['not_qualified', withCategory.filter((entry) => entry.category === 'not_qualified' && filterCounts(entry.card)).length],
    ['recent', withCategory.filter((entry) => entry.category === 'recent' && filterCounts(entry.card)).length],
    ['saved', withCategory.filter((entry) => entry.category === 'saved' && filterCounts(entry.card)).length],
    ['applied', withCategory.filter((entry) => entry.category === 'applied' && filterCounts(entry.card)).length],
  ];

  const roleOptions = uniqueValues(personalizedCards, (item) => item.job_family);
  const seniorityOptions = uniqueValues(personalizedCards, (item) => item.seniority);
  const workplaceOptions = uniqueValues(personalizedCards, (item) => item.workplace_arrangement);
  const employmentOptions = uniqueValues(personalizedCards, (item) => item.employment_type);
  const industryOptions = [...new Set(personalizedCards.flatMap((card) => card.centralIntelligence?.industry_tags ?? []))]
    .sort((a, b) => a.localeCompare(b));
  const currentHrefOptions = { q, sort, category, ...filters };

  return (
    <Shell active="/opportunities" email={user.email || ''}>
      <div className="topline">YOUR WORKSPACE <span className="slash">/</span> OPPORTUNITIES</div>
      <div className="page-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> THE OPPORTUNITIES AHEAD</div>
        <h1>Your personalized <span>feed.</span></h1>
        <p>
          Every opportunity is evaluated once at job level. Your personal fit is then calculated
          against that shared evaluation and your own profile.
        </p>
      </div>

      <form className="feed-controls" action="/opportunities" method="get">
        <input type="hidden" name="category" value={category} />
        <div className="feed-filter-heading">Search the complete active job inventory</div>
        <div className="feed-search">
          <Search size={16} />
          <input name="q" maxLength={100} defaultValue={q} placeholder="Search role, company, skill or industry" />
        </div>
        <input name="location" maxLength={100} defaultValue={filters.location} placeholder="Location" aria-label="Location" />
        <input name="company" maxLength={100} defaultValue={filters.company} placeholder="Company" aria-label="Company" />
        <input name="source" maxLength={80} defaultValue={filters.source} placeholder="Job source" aria-label="Job source" />
        <select name="role" defaultValue={filters.role} aria-label="AI job family">
          <option value="">All role families</option>
          {roleOptions.map((item) => <option value={item} key={item}>{item}</option>)}
        </select>
        <select name="seniority" defaultValue={filters.seniority} aria-label="Seniority">
          <option value="">Any seniority</option>
          {seniorityOptions.map((item) => <option value={item} key={item}>{item.replaceAll('_', ' ')}</option>)}
        </select>
        <select name="workplace" defaultValue={filters.workplace} aria-label="Work arrangement">
          <option value="">Any work arrangement</option>
          {workplaceOptions.map((item) => <option value={item} key={item}>{item.replaceAll('_', ' ')}</option>)}
        </select>
        <select name="employment" defaultValue={filters.employment} aria-label="Employment type">
          <option value="">Any employment type</option>
          {employmentOptions.map((item) => <option value={item} key={item}>{item.replaceAll('_', ' ')}</option>)}
        </select>
        <select name="industry" defaultValue={filters.industry} aria-label="Industry">
          <option value="">Any industry</option>
          {industryOptions.map((item) => <option value={item} key={item}>{item}</option>)}
        </select>
        <input name="skill" maxLength={100} defaultValue={filters.skill} placeholder="Skill or technology" aria-label="Skill or technology" />
        <select name="requirement_category" defaultValue={filters.requirement_category} aria-label="AI requirement category">
          <option value="">Any requirement category</option>
          <option value="skill">Skills</option>
          <option value="experience">Experience</option>
          <option value="responsibility">Responsibilities</option>
          <option value="education">Education</option>
          <option value="license">Licences and certifications</option>
          <option value="language">Languages</option>
          <option value="location">Location requirements</option>
          <option value="work_preference">Work preferences</option>
          <option value="employment_type">Employment type</option>
          <option value="compensation">Compensation</option>
          <option value="industry">Industry</option>
          <option value="seniority">Seniority</option>
          <option value="constraint">Other constraints</option>
          <option value="other">Other</option>
        </select>
        <input name="requirement" maxLength={100} defaultValue={filters.requirement} placeholder="Specific AI-extracted requirement" aria-label="Specific AI-extracted requirement" />
        <select name="requirement_kind" defaultValue={filters.requirement_kind} aria-label="Requirement importance">
          <option value="">Mandatory and preferred</option>
          <option value="mandatory">Mandatory requirements</option>
          <option value="preferred">Preferred requirements</option>
        </select>
        <select name="min_fit" defaultValue={filters.min_fit} aria-label="Minimum personal fit">
          <option value="">Any personal fit</option>
          <option value="50">50+ personal fit</option>
          <option value="60">60+ personal fit</option>
          <option value="70">70+ personal fit</option>
          <option value="80">80+ personal fit</option>
          <option value="90">90+ personal fit</option>
        </select>
        <select name="max_fit" defaultValue={filters.max_fit} aria-label="Maximum personal fit">
          <option value="">No maximum fit</option>
          <option value="50">Up to 50</option>
          <option value="60">Up to 60</option>
          <option value="70">Up to 70</option>
          <option value="80">Up to 80</option>
          <option value="90">Up to 90</option>
          <option value="100">Up to 100</option>
        </select>
        <select name="sort" defaultValue={sort} aria-label="Sort">
          <option value="fit">Highest personal fit</option>
          <option value="date">Most recently discovered</option>
        </select>
        <button className="button button-dark" type="submit"><Filter size={15} /> Apply filters</button>
        <Link className="button button-outline" href="/opportunities">Clear filters</Link>
      </form>

      {typeof p.error === 'string' && <div className="alert error">{p.error}</div>}

      <nav className="feed-categories" aria-label="Opportunity categories">
        {categoryCounts.map(([key, count]) => (
          <Link
            key={key}
            href={feedHref({ ...currentHrefOptions, category: key })}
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
          <span className="overline">{FEED_CATEGORY_META[category].overline}</span>
          <h2>{totalCount.toLocaleString()} opportunities</h2>
        </div>
        <span className="results-note">Search and filters cover all active listings. Every result shows its personal fit score or an explicit evaluation status.</span>
      </div>

      {pageCards.length ? (
        <div className="feed-grid">{pageCards.map(({ card }) => <FeedCardView key={card.job_id} card={card} />)}</div>
      ) : (
        <div className="empty-state">
          <h3>No opportunities match these filters.</h3>
          <p>Try widening the role, location, seniority or personal-fit filters.</p>
          <Link href="/opportunities" className="button button-dark">Clear filters</Link>
        </div>
      )}

      {(page > 1 || morePages) && (
        <nav className="pagination" aria-label="Opportunity pages">
          {page > 1 && <Link href={feedHref({ ...currentHrefOptions, category, page: page - 1 })}>Previous</Link>}
          <span>Page {page}</span>
          {morePages && <Link href={feedHref({ ...currentHrefOptions, category, page: page + 1 })}>Next</Link>}
        </nav>
      )}
    </Shell>
  );
}
