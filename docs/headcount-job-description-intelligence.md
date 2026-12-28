# Headcount employer-description intelligence

## Purpose

Headcount Labs makes job metadata available under its database licence, but its API documentation states that the employer's job-description text is not licensed by Headcount Labs. Meridian therefore treats that text as a separate, restricted input rather than ordinary job content.

The feature creates a concise, Meridian-generated presentation from extracted facts. It is not a full-text mirror, a paragraph-by-paragraph paraphrase, or a method of bypassing a source's rights reservations.

## Fail-closed eligibility

The adapter only attaches a transient `description_for_intelligence` field when all three server-side flags are explicitly true:

- `HEADCOUNTLABS_DESCRIPTION_RIGHTS_APPROVED=true`
- `HEADCOUNTLABS_DESCRIPTION_TDM_APPROVED=true`
- `HEADCOUNTLABS_DESCRIPTION_AI_PROCESSING_APPROVED=true`
- `HEADCOUNTLABS_DESCRIPTION_ALLOWED_SOURCES=source-id-1,source-id-2`

The first three flags are separate global approvals. The allowlist is an additional exact-match control: only the underlying Headcount posting origins explicitly listed by the operator may pass their descriptions to the processor. A missing, empty, or unmatched origin is blocked. All four settings are off unless explicitly configured. The ordinary listing `description` is always empty for Headcount. Headcount is also blocked from Meridian's legacy enrichment route because that route can retain verbatim evidence quotations.

These environment flags are technical controls, not legal determinations. Before enabling them for any source, Meridian must review the publisher/employer terms and machine-readable rights reservations, lawfully-accessible status, applicable TDM rules, privacy obligations, and the legal basis/contractual safeguards for external AI processing. Headcount API access and the ODbL database licence do not, on their own, grant rights to the employer's description text. Obtain qualified legal review before commercial activation.

## Processing stages

1. **Currentness gate.** Only a record explicitly marked current and not stale can proceed.
2. **Privacy reduction.** Email addresses, phone-like strings, URLs and contact/recruiter lines are removed before the text is sent to the model. This is a minimisation filter, not a guarantee of anonymisation.
3. **Structured extraction.** The first structured model call extracts short atomic facts (role, responsibilities, required/preferred qualifications, skills, seniority, work arrangement, compensation and benefits). Each fact carries a short evidence fragment temporarily.
4. **Grounding.** Meridian checks that each evidence fragment occurs in the redacted source and rejects unsupported claims or long copied phrases. Evidence fragments are then discarded.
5. **Independent summary.** The second model call receives only the validated fact IDs, categories and short factual statements. It does not receive the source description or evidence fragments.
6. **Summary validation.** Every summary block must cite known fact IDs, fit the declared section, contain no unsupported numeric claims, and avoid long exact phrase reuse from the source. If validation fails, the summary is not marked ready.
7. **Persistence.** Meridian stores the generated facts, summary, model/provenance metadata and a SHA-256 content fingerprint. It does not store the original description or evidence fragments.

## Persistence safeguards

- Headcount's normalised `description_original` and `description_clean` remain empty.
- The direct Supabase store and lease-fenced ingestion RPC both write an empty `jobs.description` for Headcount.
- The Staging migration `20261228160000_headcount_description_retention.sql` clears any legacy Headcount descriptions/enrichment rows and adds a database trigger that rejects future non-empty Headcount `jobs.description` writes.
- The migration also prunes obsolete Headcount enrichment versions when the job content hash changes. Only the current derived representation is kept.
- The original posting/application URL and source provenance remain available so users can open the employer's own page for the full listing.
- Errors returned by the new processor are generic; provider error bodies are not persisted.

## Product display contract

The UI must label generated content as **Meridian-generated summary**, show the source attribution required by the posting's attribution metadata, and link to the original employer posting. It must not present generated summaries as employer-authored text or expose the original description. If no approved, validated summary exists, show only allowed structured metadata and the source link.

## Operational notes

The processor reuses Meridian's configured extraction adapter (currently Groq when configured) and makes at most two structured calls for one eligible description. Unit tests inject a fake structured generator; the tests do not call Headcount or any external AI provider. The feature must not be enabled merely to run an ingestion smoke test.

The migration is intended for Staging review first. It has not been applied to Production.
