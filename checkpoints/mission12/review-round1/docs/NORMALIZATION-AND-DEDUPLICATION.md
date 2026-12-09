# MISSION012 — Normalization & Deduplication

## Normalization

`src/lib/jobs/normalize.ts` converts flat, board-specific records into a
`NormalizedListing` with the full Mission012 data model (identity/provenance,
role, location, employment, requirements, description, freshness).

### International normalization

Helpers normalize **while preserving originals**:

- `normalizeCountry` — resolve country names/codes to a stable form.
- `normalizeCurrency`, `normalizePeriod`, `normalizeAmount` — normalize salary
  currency, period (per year/month/hour), and amount without altering the
  source value.
- `normalizeEmploymentType`, `normalizeSeniority`, `normalizeWorkplace` —
  map free text to canonical categories; unknown values become `'unknown'`
  rather than being guessed.
- `normalizeLanguages`, `normalizeSkillList` — normalize language names and
  skills while keeping the original token text.
- `normalizeTitle`, `cleanDescription` — clean and de-noise text without
  inventing content.
- `fromFlatJob` — the adapter-facing entry point mapping a flat record.

### Safety

- **URLs**: `safeUrl` accepts only well-formed HTTPS URLs. A provided URL that
  is insecure (`http://`) or credential-bearing (`user:pass@host`) is rejected
  with a hard error — such records fail validation rather than being stored with
  a bad link.
- **Missing = missing/uncertain.** Fields absent from the source are left empty
  or `'unknown'`. Normalization never fabricates.

## Deduplication

`src/lib/jobs/dedupe.ts` merges the same vacancy seen from multiple sources into
one canonical record while preserving provenance.

### Matching signals

`findDuplicate(existing, candidate)` combines multiple signals:

- **employer identity** (company/organization match)
- **source IDs** and **canonical URL** (URL-normalized: trailing-slash
  insensitive)
- **title** similarity
- **location** match
- **description** similarity (threshold default `descriptionThreshold = 0.85`)
- **dates** (posting dates close together)

A decision carries `isDuplicate`, `confidence`, `reason`, and the signals that
fired, so matching is observable and testable.

### Precision guards (do not merge incorrectly)

- **Different vacancies with similar titles are not merged** — a
  `different-employer` signal blocks the merge.
- **Separate locations are not merged** unless the evidence supports the same
  vacancy.
- The default `mergeThreshold = 0.6` requires a strong combined signal, not a
  single weak one.

### Deterministic-first

Matching is **deterministic** given the inputs. No random or opaque scoring
gates a merge. The confidence is a transparent function of the fired signals.

## Provenance merging

`mergeProvenance(canonical, candidate, now, existingLinks)` appends a new source
link without dropping existing representations:

- Identity is `(source_id, source_job_id)` — composite, so the same board id
  under two sources stays distinct.
- A known link updates `last_seen_at` in place.
- A new link is appended.
- `canonical_source_job_id` and `canonical_url` are preserved.

## Pipeline integration

`processListing` (in `pipeline.ts`) resolves a candidate canonical via
canonical URL (then by composite identity), and:

- if the identity matches → apply lifecycle to the existing record;
- if it duplicates a *different* record → merge provenance, keep the canonical,
  refresh its last-seen;
- otherwise → create a new record.

This is why `recordKey = "source_id::source_job_id"`: the same job id appearing
under two sources must be treated as one vacancy's two representations, while
the same id under one source is a single record.

## Test coverage

- `tests/normalize.test.ts` — international normalization, URL safety,
  missing-field handling, `fromFlatJob`.
- `tests/dedupe.test.ts` — signal firing, threshold behavior, different
  employer/location guards, canonical-URL trailing slash, provenance merge
  (append without dropping, last-seen update).
