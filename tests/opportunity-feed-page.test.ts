import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('personalized opportunity feed page', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/opportunities/page.tsx'), 'utf8');

  it('uses the database page RPC instead of loading the complete inventory in memory', () => {
    expect(page).toContain("db.rpc('get_opportunity_feed_page'");
    expect(page).toContain('p_page: page');
    expect(page).toContain('p_page_size: size');
    expect(page).not.toContain('loadAllActiveJobs');
    expect(page).not.toContain('allActiveJobsPromise');
    expect(page).not.toContain('.range(offset, offset + batchSize - 1)');
    expect(page).not.toContain('const personalizedCards = cards.map');
  });

  it('loads shared job intelligence only for the current page and never invents a fit score', () => {
    expect(page).toContain('readCentralJobIntelligence(');
    expect(page).toContain('jobIds,');
    expect(page).toContain('parsePersistedEligibility(row.eligibility, expectedHash)');
    expect(page).toContain('const eligibility: PersonalEligibility | null = parsedEligibility');
    expect(page).toContain('saved: Boolean(row.is_saved) && !Boolean(row.is_applied)');
    expect(page).toContain('applied: Boolean(row.is_applied)');
  });

  it('uses the shared provider catalogue for filtering and source display', () => {
    expect(page).toContain("import { labelForSource, sourceLabels, sources } from '@/lib/jobs/search'");
    expect(page).toContain('{labelForSource(card.source)}');
    expect(page).toContain('{sources.map((source) => (');
    expect(page).toContain('sourceLabels[source]');
    expect(page).toContain("name=\"source\"");
    expect(page).toContain("sources as readonly string[]");
  });

  it('preserves active filters and displays source-backed listing status', () => {
    expect(page).toContain('feedHref({ ...currentHrefOptions, category: key })');
    expect(page).toContain('feedHref({ ...currentHrefOptions, category, page: page + 1 })');
    expect(page).toContain('opportunityListingStatusLabel(card.status)');
    expect(page).toContain('!card.saved && !card.applied');
  });
});
