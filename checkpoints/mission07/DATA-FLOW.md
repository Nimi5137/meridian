# Mission007 Data Flow

## Production action: `analyzeMatch(form)` (`src/app/jobs/match-actions.ts`)

```
Client form: { job_id }
        │
        ▼
1. requireUser() ──► { db, user }        // server-side identity; user.id is authoritative
        │
        ▼
2. z.string().uuid().safeParse(form.get('job_id'))
        │  invalid ──► redirect('/jobs?error=Invalid%20job')   [no DB access]
        ▼
3. Promise.all:
      jobs            .from('jobs').select(...).eq('id', job_id).eq('active', true).maybeSingle()
      profile         .from('profiles').select(...).eq('user_id', user.id).maybeSingle()
      career_entries  .from('career_entries').select(...).eq('user_id', user.id).order(...).limit(51)
        │
        ▼
4. Presence checks:
      job missing/error      ─► redirect('/jobs?error=Job%20not%20available')
      profile missing/empty + no entries ─► redirect(`/jobs/${id}?error=Add%20your%20background...`)
      entries > 50 or > 20 KB ─► redirect(`...?error=Career%20entries%20exceed...`)
        │
        ▼
5. candidateEvidence = buildCandidateEvidence({ profile:{summary,skills}, careerEntries })
        │  // deterministic; explicit/inferred/missing/conflicting preserved; never fabricated
        ▼
6. description = job.description.replace(/<[^>]*>/g, ' ')   // strip HTML
        │
        ▼
6b. candidatePayload = minimal payload for the AI provider:
      { summary, skills, headline, location, desired_roles, work_preferences,
        career_entries: [{ kind, title, organization, start_date, end_date, description }] }
        // full_name, email, updated_at, internal identifiers EXCLUDED
        ▼
7. AI (OPTIONAL, strictly downstream, failure-tolerant access check):
      try: aiAccess = hasAiAccess(db, user.id) catch: aiAccess = false
      if aiAccess:
        config = aiForTask('matching')
        adapter = trackedAdapter(db, 'matching', config)
        output  = generateStructured(adapter, {system, prompt, maxTokens}, matchSchema)
        // prompt = `CANDIDATE DATA: ${JSON.stringify(candidatePayload)}
        //          JOB DATA: ${JSON.stringify({...job.data, description})}`
        // prompt treats candidate/job as untrusted data; output validated against matchSchema
        // ANY failure (no config, provider error, invalid JSON, invalid structure)
        //   → analysis = DETERMINISTIC_ONLY_ANALYSIS, aiUsed = false
      else:
        analysis = DETERMINISTIC_ONLY_ANALYSIS
        │
        ▼
8. result = buildMatchResult({ description, analysis, candidateEvidence, aiUsed })
        │  // applyEvidenceSufficiencyGuard → score (capped) + evidence buckets
        │  // assessRequirement per requirement → qualifications (status per requirement)
        │  // detectCoverage → coverage audit (unassessed statements, no invented status)
        │  // buildDeterministicSummary → authoritative deterministicSummary
        │  // evidence-backed lists derived from qualifications
        │  // aiCommentary = aiUsed ? {raw AI output, nonAuthoritative:true} : null
        ▼
9. parsed = matchResultSchema.safeParse(result)
        │  invalid ──► redirect(`/jobs/${id}?error=Match%20analysis%20could%20not%20be%20validated`)
        ▼
10. db.from('job_matches').upsert(
        { user_id: user.id, job_id, analysis: parsed.data,
          provider: aiUsed ? aiProvider : 'deterministic',
          model: aiUsed ? aiModel : 'deterministic',
          profile_updated_at, job_verified_at, created_at },
        { onConflict: 'user_id,job_id' })
        │  error ──► redirect(`/jobs/${id}?error=Could%20not%20save%20analysis`)
        ▼
11. revalidatePath(`/jobs/${id}`) ──► redirect(`/jobs/${id}?analyzed=1`)
```

## UI: `src/app/jobs/[id]/page.tsx`

```
params.id (uuid) ─► notFound() if invalid
requireUser()
Promise.all: jobs(by id, active), job_matches(by user_id, job_id), profiles(updated_at)
job missing ─► notFound()
matchResultSchema.safeParse(match.analysis)
   ├─ success: render score + explanation + lists + Qualification assessment
   │           (per requirement: status badge, text, preferred/ambiguous markers, note)
   └─ failure: "Saved analysis could not be validated."
```

## Key invariants

- Candidate identity (`user.id`) is server-side only; the client `job_id` only
  selects the job.
- Qualification status is produced exclusively by the deterministic engine.
- AI output is validated and, if it fails at any point, a deterministic result
  is still produced and stored.
- The stored analysis always passes `matchResultSchema` before upsert.
