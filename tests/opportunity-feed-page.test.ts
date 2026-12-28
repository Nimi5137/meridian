import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('personalized opportunity feed page', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/opportunities/page.tsx'), 'utf8');
  const studioAction = readFileSync(join(process.cwd(), 'src/app/opportunities/actions.ts'), 'utf8');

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

  it('creates or reuses only the signed-in user\'s application and redirects to its studio', () => {
    expect(studioAction).toContain(".eq('user_id', user.id)");
    expect(studioAction).toContain(".eq('active', true)");
    expect(studioAction).toContain(".insert({ user_id: user.id, job_id: jobId.data })");
    expect(studioAction).toContain("inserted.error?.code === '23505'");
    expect(studioAction).toContain("redirect('/applications/' + inserted.data.id)");
  });

  it('preserves active filters and displays source-backed listing status', () => {
    expect(page).toContain('feedHref({ ...currentHrefOptions, category: key })');
    expect(page).toContain('feedHref({ ...currentHrefOptions, category, page: page + 1 })');
    expect(page).toContain('opportunityListingStatusLabel(card.status)');
    expect(page).toContain('!card.saved && !card.applied');
  });
});


describe('apply access independent of qualification fit', () => {
  const jobDetail = readFileSync(join(process.cwd(), 'src/app/jobs/[id]/page.tsx'), 'utf8');

  it('keeps Application Studio available even when a fit assessment is low or incomplete', () => {
    expect(jobDetail).toContain('openApplicationStudioFromOpportunity');
    expect(jobDetail).toContain('Prepare application with Meridian');
    expect(jobDetail).toContain('Your fit assessment is guidance, not an application gate');
  });
});
