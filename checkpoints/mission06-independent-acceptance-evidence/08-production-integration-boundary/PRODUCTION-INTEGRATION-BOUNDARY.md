# Production Integration Boundary

Mission06 has **deliberately not been integrated into production**. This section
establishes, from source, how the engine *would* interact with the application
without changing anything.

## 1. Explicit verification: does any production code import or invoke the engine?

**Search scope:** the entire repository (`src/`, `tests/`), not just
`match-actions.ts`.

**Finding:** Production code imports **only the two compatibility exports**
`matchSchema` and `matchInstruction` from `src/lib/jobs/match.ts`. **No production
code imports or invokes the deterministic engine functions**
(`assessClaim`, `buildCandidateEvidence`, `extractRequirements`,
`assessRequirement`, `applyEvidenceSufficiencyGuard`).

Production import sites of `match.ts`:

| File | Imported symbols | Role |
|------|------------------|------|
| `src/app/jobs/match-actions.ts` | `matchInstruction`, `matchSchema` | server action that calls the **AI** matcher |
| `src/app/jobs/page.tsx` | `matchSchema` | validates stored `job_matches.analysis` for the "recent matches" list |
| `src/app/jobs/[id]/page.tsx` | `matchSchema` | validates stored `job_matches.analysis` for the detail page |

A repository-wide grep for `assessClaim|buildCandidateEvidence|extractRequirements|assessRequirement|applyEvidenceSufficiencyGuard` outside `src/lib/jobs/match.ts` returns **no production hits** (only test files).

## 2. Call graph (production matching flow)

```
production entry point
  └─ src/app/jobs/[id]/page.tsx  (form action)
       └─ analyzeMatch(form)   [src/app/jobs/match-actions.ts, 'use server']
            ├─ requireUser()            [src/lib/auth.ts]            ─ ACTIVE
            ├─ hasAiAccess(db, userId)  [src/lib/billing/access.ts]  ─ ACTIVE (billing gate)
            ├─ load job / profile / career_entries from Supabase     ─ ACTIVE
            ├─ aiForTask('matching')    [src/lib/ai/config.ts]       ─ ACTIVE
            ├─ trackedAdapter(...)      [src/lib/ai/usage.ts]        ─ ACTIVE
            ├─ generateStructured(adapter, { system: matchInstruction, ... }, matchSchema)
            │    └─ [src/lib/ai/service.ts] → AI provider            ─ ACTIVE (AI matcher)
            │         └─ output validated against matchSchema        ─ ACTIVE (compat export only)
            └─ upsert into job_matches                              ─ ACTIVE

deterministic engine (NOT connected):
  assessClaim / buildCandidateEvidence / extractRequirements /
  assessRequirement / applyEvidenceSufficiencyGuard
  └─ src/lib/jobs/match.ts  ─ NOT imported by any production module ─ INACTIVE
```

**Active:** the AI-based matcher (`analyzeMatch` → `generateStructured` with
`matchInstruction` + `matchSchema`).
**Not connected:** the deterministic engine functions. They are exported but have no
production call site.

## 3. Input normalization feeding the matcher

- **Job:** `db.from('jobs')` → `id, title, company, location, description,
  last_verified_at`; description HTML-stripped and sliced to 12000 chars.
- **Candidate profile:** `db.from('profiles')` → `full_name, headline, location,
  summary, skills, desired_roles, work_preferences, updated_at`.
- **Career entries:** `db.from('career_entries')` → `kind, title, organization,
  start_date, end_date, description`, ordered by `start_date` desc, limited to 51,
  with a 20000-char JSON size guard.
- The AI matcher receives `{ profile, career_entries }` and `{ ...job }` as JSON.

## 4. Output types and consumers

- `matchSchema` defines the structured analysis: `score`, `explanation`,
  `strengths`, `gaps`, `eligibility_concerns`, `opportunities`.
- Stored in `job_matches` (`analysis`, `provider`, `model`, `profile_updated_at`,
  `job_verified_at`).
- Consumers: `src/app/jobs/page.tsx` (recent-matches score),
  `src/app/jobs/[id]/page.tsx` (detailed analysis + staleness check against
  `profiles.updated_at` / `jobs.last_verified_at`).

## 5. Authorization and server/client boundaries

- `analyzeMatch` is a **server action** (`'use server'`) — runs on the server.
- `requireUser()` enforces authentication before any matching.
- `hasAiAccess()` enforces an active billing subscription before AI matching.
- `match-actions.ts`, `auth.ts`, `ai/*`, `billing/*` are server-only.
- The UI pages are server components that fetch and render; the form posts to the
  server action.

## 6. Files included in this section

| File | Why |
|------|-----|
| `match-actions.ts.txt` | The production matching server action (entry point) |
| `jobs-page.tsx.txt` | Consumer: recent-matches list |
| `job-detail-page.tsx.txt` | Consumer: detail page + staleness |
| `auth.ts.txt` | `requireUser()` — auth boundary |
| `ai-service.ts.txt` | `generateStructured` — the active AI matcher |
| `ai-config.ts.txt` | `aiForTask` — AI provider config |
| `ai-usage.ts.txt` | `trackedAdapter` — usage tracking |
| `billing-access.ts.txt` | `hasAiAccess` — billing gate |
| `connectors.ts.txt`, `monitoring.ts.txt`, `search.ts.txt`, `worker.ts.txt` | Sibling `src/lib/jobs/` modules (job search/ingestion; do not touch the engine) |

All files are stored with a `.txt` suffix (verbatim content) to avoid glob pollution.
