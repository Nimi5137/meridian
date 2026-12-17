import { describe, it, expect } from 'vitest';
import { isIntegrationAdmin, readiness } from '../src/lib/readiness';

describe('readiness', () => {
  it('restricts administrator IDs exactly', () => {
    expect(isIntegrationAdmin('abc', { INTEGRATION_ADMIN_USER_IDS: ' abc,def ' })).toBe(true);
    expect(isIntegrationAdmin('a', { INTEGRATION_ADMIN_USER_IDS: 'abc' })).toBe(false);
  });

  it('requires Stripe when the public launch master is enabled', () => {
    expect(readiness({ PUBLIC_LAUNCH_ENABLED: '1' }).find((item) => item.name === 'Stripe')?.required).toBe(true);
    expect(readiness({}).find((item) => item.name === 'Stripe')?.required).toBe(false);
  });

  it('never returns secret values and does not claim connectivity', () => {
    const output = JSON.stringify(readiness({ GROQ_API_KEY: 'sensitive-key', GROQ_MODEL: 'test' }));
    expect(output).not.toContain('sensitive-key');
    expect(output).toContain('configured; unverified');
    expect(output).toContain('not implemented');
  });

  it('recognizes the implicit Groq default model and rejects whitespace-only settings', () => {
    expect(readiness({ GROQ_API_KEY: 'key', AI_DEFAULT_MODEL: 'model' }).find((item) => item.name === 'Groq')?.state).toBe('configured; unverified');
    expect(readiness({ GROQ_API_KEY: '  ', GROQ_MODEL: 'model' }).find((item) => item.name === 'Groq')?.state).toBe('not configured');
    expect(readiness({ AI_DEFAULT_PROVIDER: 'openai', AI_DEFAULT_MODEL: 'model', GROQ_API_KEY: 'key' }).find((item) => item.name === 'Groq')?.state).toBe('not configured');
    expect(readiness({ GROQ_API_KEY: 'key', GROQ_MODEL: 'bad model' }).find((item) => item.name === 'Groq')?.missing).toContain('GROQ_MODEL');
  });

  it('requires a valid HTTPS scanner origin and a 32-256 byte shared token', () => {
    const scanner = {
      CV_SCANNER_URL: 'https://scanner.example.run.app',
      CV_SCANNER_TOKEN: 'x'.repeat(64),
    };
    expect(readiness(scanner).find((item) => item.name === 'CV malware scanner')?.state).toBe('configured; unverified');
    expect(readiness({ ...scanner, CV_SCANNER_URL: 'http://scanner.example.run.app' }).find((item) => item.name === 'CV malware scanner')?.missing).toContain('CV_SCANNER_URL');
    expect(readiness({ ...scanner, CV_SCANNER_TOKEN: 'short' }).find((item) => item.name === 'CV malware scanner')?.missing).toContain('CV_SCANNER_TOKEN');
  });
});
