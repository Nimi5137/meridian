import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Career Agent match trust boundary', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/agent/page.tsx'), 'utf8');
  const action = readFileSync(join(process.cwd(), 'src/app/agent/agent-actions.ts'), 'utf8');

  it('loads server-origin, verified listing metadata for the workspace summary', () => {
    expect(page).toContain('eligibility_origin');
    expect(page).toContain('status,description,last_verified_at,listing_snapshot_hash');
    expect(page).toContain('isMatchSnapshotFresh(match, currentProfileVersion)');
  });

  it('uses the same strict freshness gate for Career Agent conversation context', () => {
    expect(action).toContain('eligibility_origin');
    expect(action).toContain('status,description,last_verified_at,listing_snapshot_hash');
    expect(action).toContain('isMatchSnapshotFresh(match, currentProfileVersion)');
  });
});
