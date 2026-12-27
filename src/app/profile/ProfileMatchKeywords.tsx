import {
  generateProfileMatchKeywords,
  reviewProfileMatchKeyword,
} from './match-keyword-actions';

export interface ProfileMatchKeywordRow {
  id: string;
  keyword: string;
  category: 'skill' | 'tool' | 'domain' | 'responsibility' | 'role';
  evidence_quote: string;
  source_ref: string;
  confidence: number;
  review_state: 'pending' | 'accepted' | 'rejected';
}

const categoryLabels: Record<ProfileMatchKeywordRow['category'], string> = {
  skill: 'Skill',
  tool: 'Tool / technology',
  domain: 'Domain knowledge',
  responsibility: 'Responsibility',
  role: 'Role direction',
};

export function ProfileMatchKeywords({
  keywords,
  status,
  hasConfirmedFacts,
}: {
  keywords: ProfileMatchKeywordRow[];
  status?: string;
  hasConfirmedFacts: boolean;
}) {
  const pending = keywords.filter((keyword) => keyword.review_state === 'pending');
  const accepted = keywords.filter((keyword) => keyword.review_state === 'accepted');
  const rejected = keywords.filter((keyword) => keyword.review_state === 'rejected');

  const statusMessage: Record<string, string> = {
    generated: 'New keyword suggestions are ready for review.',
    reviewed: 'Your keyword decision has been saved.',
    stale: 'Your profile changed after these suggestions were generated. Generate a fresh set before using them.',
    already_generated: 'A keyword set already exists for this profile revision. Review the suggestions below.',
    consent_required: 'Confirm the AI-processing notice before generating suggestions.',
    no_confirmed_facts: 'Confirm some profile or career facts before generating keywords.',
    no_grounded_suggestions: 'The AI could not produce enough keywords with exact source evidence. No suggestions were saved.',
    ai_spend_cap: 'Your monthly AI usage cap has been reached. No suggestions were saved.',
    ai_unavailable: 'The AI keyword service is unavailable. No suggestions were saved.',
    source_unavailable: 'Your confirmed profile sources could not be loaded. No suggestions were saved.',
    save_failed: 'The suggestions could not be saved. Nothing was added to your matching profile.',
    review_failed: 'The keyword decision could not be saved.',
    invalid_review: 'The keyword review request was invalid.',
  };

  return (
    <section className="panel form-section cv-upload">
      <div className="overline">OPPORTUNITY MATCHING PROFILE</div>
      <h3>Keywords for better matches.</h3>
      <p>
        Meridian can extract a compact keyword set from career details you have
        already confirmed. Each suggestion includes the exact source quotation.
        Only keywords you accept are used to rank opportunities; generated
        suggestions never become qualifications automatically.
      </p>
      {status && statusMessage[status] && (
        <div className={status === 'generated' || status === 'reviewed' || status === 'already_generated' ? 'alert' : 'alert error'} role="status">
          {statusMessage[status]}
        </div>
      )}

      <div className="profile-save-status">
        {accepted.length} accepted · {pending.length} awaiting your review
        {rejected.length ? ` · ${rejected.length} excluded` : ''}
      </div>

      <form action={generateProfileMatchKeywords} className="form-section">
        <label className="check-label">
          <input type="checkbox" name="ai_processing_consent" value="yes" required disabled={!hasConfirmedFacts} />
          I agree to send a bounded selection of my confirmed career-profile text to Meridian’s configured AI provider(s) to suggest matching keywords. The original CV file and the separate name, contact and location fields are not sent; the selected text may still contain personal details I included in it. Suggestions remain pending until I review them.
        </label>
        <button className="button button-dark" disabled={!hasConfirmedFacts}>
          Generate keyword suggestions with AI
        </button>
        <p className="disclaimer">
          This uses your existing AI access and monthly usage allowance. Meridian
          generates suggestions once per profile revision, not once per job.
        </p>
      </form>

      {keywords.length > 0 ? (
        <div className="review-list">
          {keywords.map((keyword) => (
            <article className="panel review-row" key={keyword.id}>
              <div className="review-header">
                <div>
                  <strong>{keyword.keyword}</strong>
                  <p>{categoryLabels[keyword.category]}</p>
                </div>
                <span className="label-hint">
                  {keyword.review_state === 'accepted'
                    ? 'Accepted · used for ranking'
                    : keyword.review_state === 'rejected'
                      ? 'Excluded'
                      : 'Pending your review'}
                </span>
              </div>
              <div className="career-evidence">
                <span className="overline">SOURCE EVIDENCE · {keyword.source_ref.startsWith('profile.') ? 'Confirmed profile field' : keyword.source_ref.endsWith(':title') ? 'Confirmed career title' : 'Confirmed career description'}</span>
                <blockquote>{keyword.evidence_quote}</blockquote>
              </div>
              {keyword.review_state === 'pending' && (
                <form action={reviewProfileMatchKeyword} className="keyword-review-actions">
                  <input type="hidden" name="keyword_id" value={keyword.id} />
                  <button className="button button-dark" name="decision" value="accept">
                    Accept for matching
                  </button>
                  <button className="button button-outline" name="decision" value="reject">
                    Exclude
                  </button>
                </form>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          No keyword suggestions have been generated for your current profile revision.
        </div>
      )}
    </section>
  );
}
