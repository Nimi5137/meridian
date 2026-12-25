# Product activation telemetry

Meridian records a small set of account-scoped activation events through the existing `app_logs` / `log_event` infrastructure. This is not a new analytics vendor, table, migration, or cookie-based tracking system.

## Events

| Module | Event | Meaning | Safe detail |
|---|---|---|---|
| `activation.profile` | `profile_created` | A user's first profile save was persisted | Number of populated fields |
| `activation.cv` | `original_cv_uploaded` | The scanner returned clean, private storage succeeded, and the metadata row was written | File type and size in bytes |
| `activation.cv` | `profile_extraction_ready` | A structured extraction proposal was saved for user review | Suggested-field count, career-entry count, rejected-evidence counts |
| `activation.profile` | `profile_import_reviewed` | The user successfully applied selected profile suggestions | Selected-field and career-entry counts |
| `activation.matching` | `personal_match_saved` | A personal eligibility assessment was persisted | Verdict, fit score, evidence confidence, requirement count |
| `activation.matching` | `personal_match_feedback` | The user rated a current personal assessment | Feedback category, eligibility verdict, fit score, evidence confidence, requirement count |
| `activation.application` | `application_saved` | A new opportunity was saved to the application workspace | Source category |
| `activation.application` | `application_status_changed` | A valid application status transition was persisted | New status |
| `activation.application` | `application_document_generated` | An AI-generated document version was saved | Document kind and character count |
| `activation.application` | `application_document_saved` | A user-confirmed manual document version was saved | Document kind, character count, attested-claim count |

All events are emitted after the underlying operation succeeds. Logging is best-effort and must never block the customer action. Failed uploads, rejected scans, unsuccessful extractions, failed database writes, and duplicate saves are not recorded as successful milestones.

## Data minimization

Do not add names, email addresses, CV text, document contents, job titles, company names, URLs, application notes, raw identifiers, or profile field values to event details. The authenticated user association is supplied by the existing database RPC; no user ID is copied into JSON detail.

These events are intended to answer product questions such as:
- What proportion of users reach a saved profile, CV extraction and reviewed profile?
- How many reviewed profiles reach a useful personal match?
- How often do matches turn into saved applications and prepared documents?
- Which stage causes the largest drop-off?

## Read-only funnel query

Run this only in the staging project initially. It returns event and unique-account counts, not personal content.

```sql
select
  module,
  event,
  count(*) as events,
  count(distinct user_id) as accounts,
  min(created_at) as first_seen,
  max(created_at) as last_seen
from public.app_logs
where module like 'activation.%'
  and created_at >= now() - interval '30 days'
group by module, event
order by module, event;
```

A useful first cohort funnel is the number of distinct accounts at each stage. The first release intentionally does not emit a signup event because email-confirmation signup can occur before an authenticated user session exists. Signup cohorts can be joined from the account creation timestamp in `auth.users` in a future, access-controlled analytics query.

## Interpretation

These events measure recorded product actions, not satisfaction or outcomes. A saved match is not proof that the user found a job, and a generated document is not proof it improved an application. Pair the event funnel with interviews, explicit match feedback, retention and application outcomes before making growth or quality claims.