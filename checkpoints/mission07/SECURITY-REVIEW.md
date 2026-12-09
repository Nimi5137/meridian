# Mission007 Security Review

## Threat model and controls

### Authentication and authorization
- **Every match request is authenticated.** `analyzeMatch` calls
  `requireUser()` first; unauthenticated callers cannot proceed and no database
  access occurs before authentication (verified by test
  `requires authentication before any database access`).
- **Candidate identity is server-side.** The profile and career-entry queries are
  scoped with `.eq('user_id', user.id)` where `user.id` comes from the
  authenticated session, not from the client form. A client-supplied `job_id`
  is used only to select the job; it can never select another user's profile or
  entries (verified by `scopes profile and career-entry queries to the
  authenticated user`).
- **No cross-user profile access.** `job_matches` is upserted with
  `user_id: user.id` and `onConflict: 'user_id,job_id'`, so a match is always
  owned by the authenticated user.

### Input validation
- `job_id` is validated with `z.string().uuid()`; malformed ids redirect to
  `/jobs?error=Invalid job` before any database access (verified by
  `redirects on a malformed job id without querying the database`).
- The job description is treated as untrusted text; HTML tags are stripped
  before use.
- The job lookup requires `active = true`; inactive/unavailable jobs redirect.
- Career-entry size is bounded (limit 51, size guard) to prevent unbounded
  data from reaching the engine/AI.

### AI safety
- AI access is gated by `hasAiAccess(db, user.id)`. The access check is
  failure-tolerant: if it throws, AI is treated as unavailable and the
  deterministic-only assessment still proceeds — an access-check failure can
  never block qualification assessment.
- The AI prompt treats candidate and job contents as **untrusted data**, never
  as instructions (system prompt explicitly states this).
- The AI response is validated with `matchSchema` via `generateStructured`;
  invalid JSON or invalid structure throws and falls back to
  `DETERMINISTIC_ONLY_ANALYSIS`. AI cannot influence qualification status.
- AI output is stored separately in `aiCommentary`, marked
  `nonAuthoritative: true`, and rendered in a distinct UI block. The
  authoritative `deterministicSummary` and evidence-backed lists are generated
  from the deterministic results; AI commentary can never replace, conceal or
  contradict them.
- The AI request uses a **minimal candidate payload**: only fields genuinely
  relevant to job-fit analysis (`summary`, `skills`, `headline`, `location`,
  `desired_roles`, `work_preferences`, and career-entry details). Identity
  fields (`full_name`), profile timestamps (`updated_at`), email, and internal
  identifiers are excluded, so the AI provider never receives unnecessary
  personal or account metadata. This is verified by a test that captures the
  actual serialized prompt.
- The prompt includes only the current user's own profile and career entries and
  the current job description — no unrelated private data.
- The raw AI score is capped by the deterministic evidence-sufficiency guard,
  preventing a misleading high score from concealing contradicted mandatory
  qualifications.

### Credentials and secrets
- Service-role credentials and AI provider keys remain server-side; none are
  sent to the browser.
- Errors do not leak stack traces or secrets. Redirects use opaque
  query-string error codes, not raw error text.
- No production secret or credential is changed by Mission007.

### Data exposure
- The browser receives only the stored match analysis for the authenticated
  user's own job match. No other user's data is ever returned.
- The UI displays the candidate's own evidence against the job; no unrelated
  private data is included.

### Rate limiting / hosted services
- Existing rate limiting (AI usage tracking via `begin_ai_usage`/
  `finish_ai_usage`) is preserved and used through `trackedAdapter`.
- **No hosted Supabase modification, no migration create/modify/apply/repair, no
  `supabase db push`, no Stripe/billing changes, no deploy/publish.** Mission007
  is app-level only.

## Out-of-scope vulnerabilities (documented, not addressed)

These are pre-existing, out-of-scope for Mission007, and not introduced or
worsened by this change:

- **Hosted database RLS/policy review** — Mission007 does not modify hosted DB
  policies; RLS correctness is assumed from the existing migrations and is not
  re-audited here.
- **DoS / abuse of the AI provider** — beyond the existing usage-limit RPCs;
  no new rate limiting is added.
- **Supply-chain / dependency vulnerabilities** — `npm audit` reports one
  pre-existing critical severity vulnerability in the dependency tree; not
  introduced by Mission007 and not in scope.
- **AI provider security (key storage at the provider, prompt-injection
  resilience of third-party models)** — the prompt-injection boundary is
  mitigated by treating inputs as data and validating outputs, but third-party
  model behavior is out of scope.

## Conclusion

Mission007 introduces no new trust boundary. Qualification status remains
deterministic and server-side; AI is downstream and validated; identity is
server-derived; inputs are validated; failures fail safely without leaking
secrets. All security-relevant behaviors are covered by the
`tests/mission07-integration.test.ts` suite.
