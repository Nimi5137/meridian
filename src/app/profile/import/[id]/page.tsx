import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { extractionFields, storedExtractionSchema } from '@/lib/cv/schemas';
import { formatCareerDate } from '@/lib/cv/date-precision';
import { reviewProfileImport } from '../../import-actions';

const labels: Record<(typeof extractionFields)[number], string> = {
  full_name: 'Full name',
  headline: 'Headline',
  location: 'Location',
  summary: 'About you',
  skills: 'Skills',
};

const kindLabels: Record<string, string> = {
  experience: 'Work experience',
  education: 'Education',
  project: 'Project',
  certification: 'Certification',
  volunteering: 'Volunteering',
  award: 'Award',
  publication: 'Publication',
  presentation: 'Conference presentation',
  membership: 'Professional membership',
};

export default async function ImportReview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const { db, user } = await requireUser();
  const [record, profile] = await Promise.all([
    db
      .from('profile_imports')
      .select('id,proposed,status,created_at,provider,model,original_cvs(filename)')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle(),
    db.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
  ]);

  if (!record.data) notFound();

  const query = await searchParams;
  const extracted = storedExtractionSchema.safeParse(record.data.proposed);
  const original = Array.isArray(record.data.original_cvs)
    ? record.data.original_cvs[0]
    : record.data.original_cvs;
  const hasScalarSuggestions =
    extracted.success && extractionFields.some((field) => extracted.data[field].trim().length > 0);
  const hasCareerEntries = extracted.success && extracted.data.career_entries.length > 0;

  return (
    <Shell active="/profile" email={user.email || ''}>
      <div className="topline">
        YOUR WORKSPACE <span className="slash">/</span> REVIEW IMPORT
      </div>
      <div className="page-heading">
        <div className="eyebrow">
          <span className="eyebrow-dot" /> YOUR STORY, WITH YOUR APPROVAL
        </div>
        <h1>Review what we found<span>.</span></h1>
        <p>
          From {original?.filename || 'your original CV'} · {record.data.provider} / {record.data.model}
        </p>
      </div>

      <Link href="/profile" className="back-link">← Back to profile</Link>
      {query.error && <div className="alert error">{query.error}</div>}
      {profile.error && <div className="alert error">Could not load your current profile. Please try again.</div>}

      <div className="studio-note">
        <strong>You are in control.</strong> AI may omit details or make mistakes. Compare each suggestion
        against your original CV. Only checked suggestions will be applied; unselected fields and entries
        are preserved. Accepting an extracted fact means you confirmed it, not that Meridian independently
        verified it.
      </div>

      {!extracted.success ? (
        <div className="alert error">This extraction could not be validated.</div>
      ) : record.data.status === 'reviewed' ? (
        <div className="alert">This import has already been reviewed.</div>
      ) : (
        <form action={reviewProfileImport}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="version" value={profile.data?.updated_at || ''} />

          {extracted.data.evidence_rejected_count > 0 && (
            <div className="alert">
              {extracted.data.evidence_rejected_count} career item
              {extracted.data.evidence_rejected_count === 1 ? ' was' : 's were'} left out because its
              supporting quotation could not be found in the parsed CV text.
            </div>
          )}
          {extracted.data.normalization_rejected_count > 0 && (
            <div className="alert">
              {extracted.data.normalization_rejected_count} career item
              {extracted.data.normalization_rejected_count === 1 ? ' was' : 's were'} omitted because
              its category or required fields could not be safely normalized.
            </div>
          )}

          <section className="review-list">
            <div className="overline">PROFILE DETAILS</div>
            {extractionFields.map((field) => {
              const proposed = extracted.data[field];
              return (
                <div className="panel review-row" key={field}>
                  <div className="review-header">
                    <strong>{labels[field]}</strong>
                    {proposed.trim().length > 0 && (
                      <label className="check-label">
                        <input type="checkbox" name="fields" value={field} />
                        Use suggestion
                      </label>
                    )}
                  </div>
                  <div className="review-comparison">
                    <div>
                      <span className="overline">CURRENT</span>
                      <p>{profile.data?.[field] || 'Not provided'}</p>
                    </div>
                    <div>
                      <span className="overline">SUGGESTED FROM CV</span>
                      <p>{proposed || 'Not found in document'}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>

          <section className="review-list">
            <div className="section-title">
              <div>
                <div className="overline">CAREER HISTORY</div>
                <h3>Structured entries</h3>
                <p>Select the entries you want to add to your career profile.</p>
              </div>
              <span>{extracted.data.career_entries.length}</span>
            </div>

            {hasCareerEntries ? (
              extracted.data.career_entries.map((entry, index) => (
                <div className="panel review-row" key={index}>
                  <div className="review-header">
                    <div>
                      <strong>{entry.title}</strong>
                      <p>
                        {kindLabels[entry.kind]}{entry.organization ? ' · ' + entry.organization : ''}
                      </p>
                    </div>
                    <label className="check-label">
                      <input type="checkbox" name="career_entry_indices" value={index} />
                      Add entry
                    </label>
                  </div>

                  <div className="review-comparison">
                    <div>
                      <span className="overline">DATES</span>
                      <p>
                        {[
                          formatCareerDate(entry.start_date, entry.start_date_precision),
                          formatCareerDate(entry.end_date, entry.end_date_precision),
                        ].filter(Boolean).join(' — ') || 'Not stated'}
                      </p>
                    </div>
                    <div>
                      <span className="overline">DESCRIPTION</span>
                      <p>{entry.description || 'No description provided'}</p>
                    </div>
                  </div>

                  <div className="career-evidence">
                    <span className="overline">QUOTED FROM YOUR CV · DATE PRECISION IS PRESERVED</span>
                    <blockquote>{entry.evidence_excerpt}</blockquote>
                  </div>
                </div>
              ))
            ) : (
              <div className="panel review-row">
                No structured career entries with supporting quotations were found in this import.
              </div>
            )}
          </section>

          {!hasScalarSuggestions && !hasCareerEntries && (
            <div className="alert">
              No usable profile suggestions were found. Your existing profile has not been changed.
            </div>
          )}

          <button
            className="button button-dark"
            disabled={!!profile.error || (!hasScalarSuggestions && !hasCareerEntries)}
          >
            Apply selected suggestions
          </button>
        </form>
      )}
    </Shell>
  );
}
