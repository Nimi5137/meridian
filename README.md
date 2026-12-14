# Meridian

Meridian is an AI career agent intended to help working people find better opportunities and move with less friction.

It is designed to understand a candidate's professional background and direction, discover and evaluate relevant roles, explain evidence-based fit, and prepare tailored application materials for the candidate to review. The current workflow keeps the candidate in control: documents are reviewed and external applications are submitted manually. Meridian does not autonomously submit applications.

## Product boundaries

- **Career context:** the professional profile is the agent's source of candidate facts, not the product itself.
- **Opportunity discovery:** ingest job listings from configured sources and assess them against profile evidence.
- **Fit and evidence:** distinguish satisfied, missing, uncertain and contradicted requirements; do not treat unknown information as a positive match.
- **Application preparation:** generate and version CVs and cover letters for candidate review. User edits require factual confirmation.
- **Candidate approval:** no external application is submitted automatically.

## Architecture

- Next.js App Router, React, TypeScript and Tailwind.
- Supabase Auth, Postgres, Storage, RLS and SQL RPCs.
- Server-only AI gateway with provider failover, structured generation and usage observations.
- Background job ingestion worker with source adapters, queue leases and central job intelligence.
- Vitest test suite and GitHub Actions CI.

The main application areas live under `src/app`; domain logic is under `src/lib`; schema changes are additive SQL migrations under `supabase/migrations`.

## Local development

Requirements: a supported Node version from `package.json`, npm, and configured Supabase and AI credentials.

```bash
npm ci
npm run dev
```

Useful checks:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Use a dedicated local or staging Supabase project. Never copy production credentials into a local development environment.

## AI provider configuration

Provider keys and model names are configured through environment variables. Every enabled provider/model pair must also have an active, explicit price record in `ai_model_configs`. The AI gateway rejects unpriced models; it must never silently treat an unknown model as free.

Review `BILLING_ENFORCE_AI`, monthly spend limits, provider permissions and model prices before enabling beta users. Do not rely on the development example defaults as a production billing policy.

## Job source configuration

The repository includes multiple adapters, but adapters are not automatically enabled. Source availability depends on provider credentials, board registration, applicable terms and explicit commercial/data-use approvals. Verify what is active in the deployment environment rather than inferring coverage from the presence of adapter code.

The ingestion worker owns shared job extraction. Ordinary opportunity-feed page renders should remain read-only and should not call AI providers. Existing inventory without central intelligence may require a controlled backfill.

## Database migrations and environments

- Develop and validate migrations against local/staging only.
- Review SQL and migration compatibility tests before applying.
- Apply the new migration through the approved staging process and verify it before any production rollout.
- Never point local scripts at production by default.

The staging workflow and project identifiers are managed in GitHub Actions. Production must remain separate from staging and audit branches.

## Application safety

Candidate profile data, job descriptions and CV text are untrusted data when placed in prompts. Preserve the source text while framing it as data; do not rely on phrase replacement as a prompt-injection solution. Validate generated assertions against candidate evidence and require candidate review before documents are used.

AI usage accounting is part of the safety boundary. A failed quota lookup or missing model price must block generation. Worker/platform AI usage must be measured separately from per-user usage.

## Beta readiness

A passing CI run does not by itself establish operational readiness. Before inviting beta users, verify staging migrations, auth/RLS, AI access and price configuration, CV scanner health, provider failover, ingestion coverage, account export/deletion and end-to-end profile-to-application journeys.

See [the 14 December 2026 engineering audit](docs/engineering-audit-2026-12-14.md) for the independent review, Grok comparison, implemented fixes and remaining roadmap.
