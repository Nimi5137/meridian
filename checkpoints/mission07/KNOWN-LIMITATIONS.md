# Mission007 Known Limitations

These are documented limitations of the Mission007 integration. None require a
hosted DB change, migration, or new external infra, and none were introduced by
weakening the protected Mission006 engine.

## 1. Requirement extraction is deliberately conservative — now surfaced by the coverage audit

The engine's `extractRequirements` is conservative about which sentences become
requirements. For example, a bullet list under a `Requirements:` heading such as
`* 5 years of AWS experience`, `* Python`, `* Kubernetes` is **not** extracted
(the engine only extracts sentences with explicit mandatory/preferred signal
phrases). This is **pre-existing, protected engine behavior** — Mission007 does
not change it.

**Correction-round handling:** the coverage audit (`detectCoverage`) now
identifies such likely requirement statements in recognizable requirement sections
and bullet lists and surfaces them as **unassessed** — shown separately in the UI
as "Not assessed by the qualification engine" with their original wording and an
explanation. No deterministic status is invented for them, and incomplete
coverage is labeled so the score is never presented as complete. The coverage
audit is intentionally conservative: it only flags statement-like items that
carry a requirement signal or a qualification/skill token, so benefits/perks and
about-us prose are not misclassified.

## 2. Equivalent status is shown but not separately bucketed in `evidence`

The engine's `matchEvidenceSchema` buckets contradicted/unverified claims but
does not separately bucket `equivalent` at the requirement granularity. Mission007
derives per-requirement `qualifications` by calling the engine's
`assessRequirement`, so the UI can show all four statuses (including Equivalent)
precisely. The legacy `evidence` buckets remain for backward compatibility.

## 3. AI explanation is optional and may be absent

When AI access is not available, not configured, or fails, the stored analysis
uses `DETERMINISTIC_ONLY_ANALYSIS` (`provider: 'deterministic'`). The
qualification assessment is always present and authoritative; only the AI
explanation/raw score is absent. This is by design (AI must never be a
dependency for qualification status).

## 4. Bounded candidate data

Career entries are capped at 51 rows and a 20 KB JSON size guard before reaching
the engine/AI, to prevent unbounded data. A candidate with more than 50 entries
is redirected to trim before analysis. This is an app-level bound, not a schema
change.

## 5. Score is a capped fit estimate, not a probability

The stored `score` is a deterministic fit estimate capped by the
evidence-sufficiency guard. It is not the probability of an interview or offer,
and the UI disclaimer states this. A contradicted mandatory qualification caps
the score, so the score cannot conceal a contradiction.

## 6. Out-of-scope vulnerabilities

See `SECURITY-REVIEW.md` for documented out-of-scope items (hosted DB RLS
re-audit, AI provider key storage, dependency supply-chain vulnerabilities,
DoS beyond existing usage limits). These are pre-existing and not introduced or
worsened by Mission007.

## 7. No caching / no new infra

Mission007 adds no caching and no new external infrastructure. Re-analysis
re-runs the deterministic assessment on each request, which is correct for
identity-safe, always-current results.
