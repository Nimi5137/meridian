# Mission015 — Search-Readiness Architecture

## Purpose

`search-readiness.ts` defines the clean boundary between ingestion and
search. It does NOT replace the working Mission007 `search.ts` — it
defines the architecture that ingestion must satisfy for records to be
search-ready, and provides a query planner the search layer can consume.

## Searchable fields

title, employer, location, country, remote, employment, seniority,
salary, skills, languages, qualifications, licenses, freshness, active.

## Exclusion rules

Expired, removed, invalid, and legally-blocked records are excluded from
search results by default:

- **Status exclusion:** EXPIRED, REMOVED, REJECTED_INVALID are not live
  (`isSearchable()` returns false)
- **Legal exclusion:** records whose provider has `user_facing_display`
  PROHIBITED or UNKNOWN are excluded (`isLegallyDisplayable()` fails
  closed)

## Keyset/cursor pagination

`encodeCursor()` / `decodeCursor()` provide stable, cursor-based
pagination (not OFFSET) so large result sets paginate consistently
without skipping or duplicating rows when data changes. Invalid cursors
fail closed (no results, not a full scan).

## SearchReadinessBoundary

A thin wrapper that loads records from the `JobRepository` and applies
the search query. In production, the underlying repository would be a
Supabase-backed store with proper indexes; the query semantics are
identical. The in-memory version is used for tests and as the canonical
definition of the query semantics.

## Complementary to Mission007 search

The existing Mission007 `search.ts` serves the curated `jobs` table via
Next.js server actions. This module serves the Mission015 canonical
records via the `JobRepository`. They are complementary: the search
layer can route to either based on the data source. The working search
was NOT replaced.
