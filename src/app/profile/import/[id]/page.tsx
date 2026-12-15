import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { extractionFields, extractionSchema } from '@/lib/cv/schemas';
import { reviewProfileImport, reviewProfileImportItem } from '../../import-actions';

const labels: Record<typeof extractionFields[number], string> = {
  full_name: 'Full name',
  headline: 'Headline',
  location: 'Location',
  summary: 'About you',
  skills: 'Skills',
};

type ImportItem = {
  id: string;
  section: 'career_entry' | 'language' | 'license' | 'certification' | 'skill';
  payload: Record<string, unknown>;
  evidence_excerpt: string;
  confidence: number;
  review_state: 'pending' | 'accepted' | 'rejected' | 'duplicate';
  matched_entry_id: string | null;
};

function ImportItemReview({ item, version }: { item: ImportItem; version: string }) {
  const payload = item.payload ?? {};
  const stateLabel = item.review_state === 'duplicate'
    ? 'Already in your profile'
    : item.review_state === 'accepted'
      ? 'Accepted'
      : item.review_state === 'rejected'
        ? 'Rejected'
        : 'Needs your review';

  return (
    <article className="panel review-row">
      <div className="review-header">
        <strong>{item.section === 'career_entry'
          ? String(payload.kind ?? 'Career entry').replaceAll('_', ' ')
          : item.section === 'language'
            ? 'Language'
            : item.section === 'license'
              ? 'Licence'
               : item.section === 'certification'
                ? 'Certification'
                : 'Skill'}</strong>
        <span className={item.review_state === 'pending' ? 'eligibility-badge needs-review' : 'eligibility-badge'}>
          {stateLabel}
        </span>
      </div>

      {item.section === 'career_entry' ? (
        <div className="review-comparison">
          <div>
            <span className="overline">PROPOSED CAREER FACT</span>
            <p><strong>{String(payload.title ?? '')}</strong></p>
            <p>{String(payload.organization ?? '')}</p>
            <p>{String(payload.start_date ?? 'Date not stated')} – {String(payload.end_date ?? 'Present / not stated')}</p>
            <p>{String(payload.description ?? '')}</p>
          </div>
          <div>
            <span className="overline">SOURCE EVIDENCE</span>
            <blockquote>{item.evidence_excerpt}</blockquote>
            <small>Extraction confidence: {Math.round(item.confidence * 100)}% · Not independently verified</small>
          </div>
        </div>
      ) : item.section === 'language' ? (
        <div className="review-comparison">
          <div><span className="overline">PROPOSED LANGUAGE</span><p>{String(payload.language ?? '')} · {String(payload.level ?? '')}</p></div>
          <div><span className="overline">SOURCE EVIDENCE</span><blockquote>{item.evidence_excerpt}</blockquote><small>Extraction confidence: {Math.round(item.confidence * 100)}% · Not independently verified</small></div>
        </div>
      ) : item.section === 'skill' ? (
        <div className="review-comparison">
          <div><span className="overline">PROPOSED SKILL</span><p><strong>{String(payload.skill ?? '')}</strong></p></div>
          <div><span className="overline">SOURCE EVIDENCE</span><blockquote>{item.evidence_excerpt}</blockquote><small>Extraction confidence: {Math.round(item.confidence * 100)}% · Not independently verified</small></div>
        </div>
      ) : (
        <div className="review-comparison">
          <div><span className="overline">PROPOSED QUALIFICATION</span><p><strong>{String(payload.name ?? '')}</strong></p><p>{String(payload.expires_at ?? 'Expiry not stated')}</p></div>
          <div><span className="overline">SOURCE EVIDENCE</span><blockquote>{item.evidence_excerpt}</blockquote><small>Extraction confidence: {Math.round(item.confidence * 100)}% · Not independently verified</small></div>
        </div>
      )}

      {item.review_state === 'pending' && (
        <form action={reviewProfileImportItem} className="review-edit-form">
          <input type="hidden" name="item_id" value={item.id} />
          <input type="hidden" name="version" value={version} />
          {item.section === 'career_entry' ? (
            <>
              <div className="review-form-grid">
                <label>Entry type
                  <select name="kind" defaultValue={String(payload.kind ?? 'experience')}>
                    {['experience','education','project','certification','volunteering','award','publication'].map((kind) =>
                      <option key={kind} value={kind}>{kind.replaceAll('_',' ')}</option>)}
                  </select>
                </label>
                <label>Title / qualification
                  <input name="title" defaultValue={String(payload.title ?? '')} maxLength={200} required />
                </label>
                <label>Employer / institution
                  <input name="organization" defaultValue={String(payload.organization ?? '')} maxLength={200} />
                </label>
                <label>Start date
                  <input type="date" name="start_date" defaultValue={String(payload.start_date ?? '')} />
                </label>
                <label>End date
                  <input type="date" name="end_date" defaultValue={String(payload.end_date ?? '')} />
                </label>
              </div>
              <label>Description / achievements
                <textarea name="description" rows={3} maxLength={4000} defaultValue={String(payload.description ?? '')} />
              </label>
            </>
          ) : item.section === 'language' ? (
            <div className="review-form-grid">
              <label>Language
                <input name="language" maxLength={80} required defaultValue={String(payload.language ?? '')} />
              </label>
              <label>CEFR level
                <select name="level" defaultValue={String(payload.level ?? 'B1')}>
                  {['A1','A2','B1','B2','C1','C2'].map((level) => <option key={level} value={level}>{level}</option>)}
                </select>
              </label>
            </div>
          ) : item.section === 'skill' ? (
            <div className="review-form-grid">
              <label>Skill
                <input name="skill" maxLength={120} required defaultValue={String(payload.skill ?? '')} />
              </label>
            </div>
          ) : (
            <div className="review-form-grid">
              <label>Name
                <input name="name" maxLength={200} required defaultValue={String(payload.name ?? '')} />
              </label>
              <label>Expiry date
                <input type="date" name="expires_at" defaultValue={String(payload.expires_at ?? '')} />
              </label>
            </div>
          )}
          <div className="feed-card-actions">
            <button className="button button-dark" name="action" value="accept" type="submit">Accept fact</button>
            <button className="button button-ghost" name="action" value="reject" type="submit">Reject</button>
          </div>
        </form>
      )}
    </article>
  );
}

export default async function ImportReview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const { db, user } = await requireUser();
  const [record, profile, itemsResult] = await Promise.all([
    db.from('profile_imports')
      .select('id,proposed,status,created_at,provider,model,original_cvs(filename)')
      .eq('id', id).eq('user_id', user.id).maybeSingle(),
    db.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    db.from('profile_import_items')
      .select('id,section,payload,evidence_excerpt,confidence,review_state,matched_entry_id')
      .eq('import_id', id).eq('user_id', user.id)
      .order('created_at', { ascending: true }),
  ]);
  if (!record.data) notFound();

  const query = await searchParams;
  const extracted = extractionSchema.safeParse(record.data.proposed);
  const original = Array.isArray(record.data.original_cvs)
    ? record.data.original_cvs[0]
    : record.data.original_cvs;
  const profileVersion = typeof profile.data?.updated_at === 'string' ? profile.data.updated_at : '';
  const items = (itemsResult.data ?? []) as ImportItem[];
  const pendingItems = items.filter((item) => item.review_state === 'pending');
  const hasScalarSuggestions = extracted.success && extractionFields.some((field) => Boolean(extracted.data[field]));
  const hasErrors = Boolean(profile.error || itemsResult.error);

  return (
    <Shell active="/profile" email={user.email || ''}>
      <div className="topline">YOUR WORKSPACE <span className="slash">/</span> REVIEW IMPORT</div>
      <div className="page-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR STORY, WITH YOUR APPROVAL</div>
        <h1>Review what we found<span>.</span></h1>
        <p>From {original?.filename || 'your original CV'} · {record.data.provider} / {record.data.model}</p>
      </div>
      <Link href="/profile" className="back-link">← Back to profile</Link>
      {query.error && <div className="alert error">{query.error}</div>}
      {query.saved && <div className="alert">Your review decision has been saved.</div>}
      {hasErrors && <div className="alert error">Some review data could not be loaded. Nothing was changed.</div>}

      <div className="studio-note">
        <strong>You are in control.</strong> Every extracted fact is a proposal, not a verified credential.
        Check the source excerpt, correct the value if needed, and accept or reject each fact individually.
        Unselected facts do not change your profile.
      </div>

      {hasScalarSuggestions && extracted.success && (
        <section>
          <h2>Profile details</h2>
          <p>Review the five basic profile fields. Only selected fields will replace your current values.</p>
          <form action={reviewProfileImport}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="version" value={profileVersion} />
            <div className="review-list">
              {extractionFields.map((field) => {
                const proposed = extracted.data[field];
                if (!proposed) return null;
                return (
                  <div className="panel review-row" key={field}>
                    <div className="review-header">
                      <strong>{labels[field]}</strong>
                      <label className="check-label"><input type="checkbox" name="fields" value={field} /> Use suggestion</label>
                    </div>
                    <div className="review-comparison">
                      <div><span className="overline">CURRENT</span><p>{profile.data?.[field] || 'Not provided'}</p></div>
                      <div><span className="overline">SUGGESTED FROM CV</span><p>{proposed}</p></div>
                    </div>
                  </div>
                );
              })}
            </div>
            <button className="button button-dark" disabled={!profileVersion || !!profile.error}>Apply selected profile fields</button>
          </form>
        </section>
      )}

      <section>
        <h2>Structured career facts</h2>
        <p>{pendingItems.length} items awaiting review · {items.length} total proposals</p>
        {!extracted.success && items.length === 0 && <div className="alert error">This extraction could not be validated.</div>}
        {items.length === 0 && extracted.success && <div className="empty-state"><p>No structured facts with source excerpts were extracted from this document.</p></div>}
        {items.length > 0 && (
          <div className="review-list">
            {items.map((item) => <ImportItemReview key={item.id} item={item} version={profileVersion} />)}
          </div>
        )}
        {record.data.status === 'reviewed' && pendingItems.length === 0 && (
          <div className="studio-note"><strong>Import fully reviewed.</strong> Every structured suggestion has been accepted, rejected or identified as a duplicate.</div>
        )}
      </section>
    </Shell>
  );
}
