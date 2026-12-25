/**
 * Convert user-approved plain text into a small, safe HTML email body.
 * The plain-text source remains authoritative; no links, images or markup from
 * model/user text are interpreted as HTML.
 */
export function renderApplicationEmailHtml(value: string): string {
  const normalized = value.replace(/\r\n?/g, '\n').trim().slice(0, 20_000);
  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const content = paragraphs.map((paragraph) => (
    '<p style="margin:0 0 16px 0;">' +
    escapeHtml(paragraph).replace(/\n/g, '<br>') +
    '</p>'
  )).join('');

  return '<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7fb;">' +
    '<div style="max-width:640px;margin:0 auto;padding:28px 30px;background:#ffffff;' +
    'border:1px solid #e8eaf1;border-radius:12px;color:#292e42;' +
    'font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.65;">' +
    content +
    '</div></body></html>';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
