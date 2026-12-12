import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/app/actions', () => ({ signOut: async () => {} }));
vi.mock('../src/components/FloatingCareerAgent', () => ({ FloatingCareerAgent: () => null }));

import { Shell } from '../src/components/Shell';

describe('workspace navigation accessibility', () => {
  it('provides a skip target and identifies the current page in both navigation variants', () => {
    const html = renderToStaticMarkup(
      <Shell active="/profile" email="user@example.org">Profile content</Shell>,
    );

    expect(html).toContain('href="#workspace-main"');
    expect(html).toContain('<main id="workspace-main" tabindex="-1"');
    expect((html.match(/aria-current="page"/g) || [])).toHaveLength(2);
    expect((html.match(/aria-label="Workspace"/g) || [])).toHaveLength(2);
  });

  it('keeps both workspace logos inside the authenticated dashboard', () => {
    const html = renderToStaticMarkup(
      <Shell active="/profile" email="user@example.org">Profile content</Shell>,
    );

    const logoLinks = [...html.matchAll(/<a[^>]+>/g)]
      .map(([tag]) => tag)
      .filter((tag) => tag.includes('class="logo'));
    expect(logoLinks).toHaveLength(2);
    expect(logoLinks.every((tag) => tag.includes('href="/dashboard"'))).toBe(true);
  });

  it('exposes Job discovery in desktop and mobile workspace navigation', () => {
    const html = renderToStaticMarkup(
      <Shell active="/jobs" email="user@example.org">Jobs content</Shell>,
    );

    expect((html.match(/href="\\?\/jobs"/g) || []).length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('>Jobs</span>');
  });
});
