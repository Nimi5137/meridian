import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('opportunity keyword-first discovery feed', () => {
  const page = readFileSync(
    join(process.cwd(), 'src/app/opportunities/page.tsx'),
    'utf8',
  );

  it('defaults the full opportunity inventory to keyword match ordering', () => {
    expect(page).toContain(
      "const sort = p.sort === 'date' ? 'date' : p.sort === 'fit' ? 'fit' : 'match';",
    );
    expect(page).toContain('p_sort: sort');
    expect(page).toContain('<option value="match">Best keyword match</option>');
  });

  it('shows a keyword score when formal eligibility has not yet been assessed', () => {
    expect(page).toMatch(/if \(card\.keywordRelevance\)\s*\{[\s\S]*?card\.keywordRelevance\.score[\s\S]*?\/100 keyword match/);
    expect(page).toContain('Eligibility not assessed');
  });

  it('keeps keyword relevance explicitly separate from verified personal fit', () => {
    expect(page).toContain('Highest verified personal fit');
    expect(page).toContain('This relevance score is not proof of eligibility');
    expect(page).toContain('is not proof that you meet the job requirements');
  });
});
