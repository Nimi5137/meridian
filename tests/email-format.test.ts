import { describe, expect, it } from 'vitest';
import { renderApplicationEmailHtml } from '../src/lib/integrations/email-format';

describe('application email presentation', () => {
  it('renders readable paragraphs with conservative inline styles', () => {
    const html = renderApplicationEmailHtml('Hello,\n\nThank you for your time.\nI appreciate it.');
    expect(html).toContain('font-family:Arial,Helvetica,sans-serif');
    expect(html).toContain('<p style="margin:0 0 16px 0;">Hello,</p>');
    expect(html).toContain('Thank you for your time.<br>I appreciate it.');
  });

  it('escapes markup and does not turn untrusted text into active links', () => {
    const html = renderApplicationEmailHtml('<script>alert(1)</script>\nhttps://example.org');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<a ');
    expect(html).toContain('https://example.org');
  });
});
