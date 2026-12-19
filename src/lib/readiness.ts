import { validAiModelName } from './ai/config';
import { isPrivateParserHost } from './cv/parser-host';

export type IntegrationStatus = {
  name: string;
  purpose: string;
  required: boolean;
  state: 'not configured' | 'configured; unverified' | 'not implemented';
  missing: string[];
};

export function isIntegrationAdmin(userId: string, env: Record<string, string | undefined> = process.env) {
  return (env.INTEGRATION_ADMIN_USER_IDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .includes(userId);
}

export function readiness(env: Record<string, string | undefined> = process.env): IntegrationStatus[] {
  const publicLaunch = env.PUBLIC_LAUNCH_ENABLED === '1';
  const spec: [string, string, boolean, string[], boolean][] = [
    ['Supabase', 'Database, authentication and storage', true,
      ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'], true],
    ['Groq', 'AI text generation', false, ['GROQ_API_KEY', 'GROQ_MODEL'], true],
    ['OpenAI', 'AI text generation', false, ['OPENAI_API_KEY', 'OPENAI_MODEL'], true],
    ['Anthropic', 'AI text generation', false, ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL'], true],
    ['Google AI', 'AI text generation', false, ['GOOGLE_API_KEY', 'GOOGLE_MODEL'], true],
    ['Stripe', 'Subscriptions and billing', publicLaunch,
      ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_APP_URL'], true],
    ['SMTP email delivery', 'Transactional email for account and Career Agent notifications', publicLaunch,
      ['SMTP_HOST', 'SMTP_FROM'], true],
    ['Supabase Before User Created Hook', 'Rejects direct and OAuth account creation when public signups are closed', publicLaunch,
      ['SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET'], true],
    ['Job ingestion worker', 'Scheduled imports from approved job sources', true,
      ['SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL'], true],
    ['CV malware scanner', 'CV upload and extraction require an authenticated HTTPS ClamAV gateway', true,
      ['CV_SCANNER_URL', 'CV_SCANNER_TOKEN'], true],
    ['CV parser service', 'CV extraction requires a separately isolated parser service', true,
      ['CV_PARSER_HOST', 'CV_PARSER_PORT', 'CV_PARSER_TOKEN'], true],
    ['Google Gmail / Calendar', 'Read-only mail metadata and primary calendar', false,
      ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'INTEGRATION_ENCRYPTION_KEY',
        'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_APP_URL'], true],
    ['Microsoft Outlook / Calendar', 'Read-only basic mail and default calendar', false,
      ['MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_OAUTH_CLIENT_SECRET', 'INTEGRATION_ENCRYPTION_KEY',
        'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_APP_URL'], true],
    ['Google / Microsoft sign-in', 'External sign-in to the workspace', false, [], false],
  ];

  const providerNames: Record<string, string> = {
    Groq: 'groq',
    OpenAI: 'openai',
    Anthropic: 'anthropic',
    'Google AI': 'google',
  };

  return spec.map(([name, purpose, required, vars, implemented]) => {
    const missing = vars.filter((variable) => {
      if (variable.endsWith('_MODEL')) {
        const value = env[variable]
          || ((env.AI_DEFAULT_PROVIDER || 'groq') === providerNames[name] ? env.AI_DEFAULT_MODEL : undefined);
        return !validAiModelName(value?.trim());
      }
      return !env[variable]?.trim();
    });

    if (name === 'SMTP email delivery') {
      const host = env.SMTP_HOST?.trim() || '';
      const invalidHost = host.length > 253 || /\\s/.test(host)
        || host.includes('/') || host.includes('\\\\');
      if (host && invalidHost && !missing.includes('SMTP_HOST')) {
        missing.push('SMTP_HOST');
      }

      // The sender defaults to port 587. If explicitly configured, the port
      // must be a decimal TCP port; do not silently coerce invalid values.
      const rawPort = env.SMTP_PORT?.trim();
      if (rawPort) {
        const port = Number(rawPort);
        if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
          missing.push('SMTP_PORT');
        }
      }

      // SMTP authentication is optional, but credentials must be supplied
      // as a pair so a partial configuration is never treated as usable.
      const hasUser = Boolean(env.SMTP_USER?.trim());
      const hasPassword = Boolean(env.SMTP_PASSWORD?.trim());
      if (hasUser !== hasPassword) {
        missing.push(hasUser ? 'SMTP_PASSWORD' : 'SMTP_USER');
      }

      // Prevent header injection through the configured sender identity.
      const from = env.SMTP_FROM || '';
      if (/[\r\n]/.test(from) && !missing.includes('SMTP_FROM')) {
        missing.push('SMTP_FROM');
      }
    }

    if (name === 'CV malware scanner') {
      try {
        const scannerUrl = new URL(env.CV_SCANNER_URL || '');
        const isValidHttpsOrigin =
          scannerUrl.protocol === 'https:' &&
          Boolean(scannerUrl.hostname) &&
          !scannerUrl.username &&
          !scannerUrl.password &&
          (scannerUrl.pathname === '/' || scannerUrl.pathname === '') &&
          !scannerUrl.search &&
          !scannerUrl.hash;
        if (!isValidHttpsOrigin && !missing.includes('CV_SCANNER_URL')) {
          missing.push('CV_SCANNER_URL');
        }
      } catch {
        if (!missing.includes('CV_SCANNER_URL')) missing.push('CV_SCANNER_URL');
      }

      const tokenBytes = Buffer.byteLength(env.CV_SCANNER_TOKEN || '', 'utf8');
      if ((tokenBytes < 32 || tokenBytes > 256) && !missing.includes('CV_SCANNER_TOKEN')) {
        missing.push('CV_SCANNER_TOKEN');
      }
    }

    if (name === 'CV parser service') {
      const host = env.CV_PARSER_HOST?.trim() || '';
      const validHost = isPrivateParserHost(host);
      if (!validHost && !missing.includes('CV_PARSER_HOST')) {
        missing.push('CV_PARSER_HOST');
      }

      const rawPort = env.CV_PARSER_PORT?.trim() || '';
      const port = Number(rawPort);
      if ((!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535)
        && !missing.includes('CV_PARSER_PORT')) {
        missing.push('CV_PARSER_PORT');
      }

      const tokenBytes = Buffer.byteLength(env.CV_PARSER_TOKEN || '', 'utf8');
      if ((tokenBytes < 32 || tokenBytes > 256) && !missing.includes('CV_PARSER_TOKEN')) {
        missing.push('CV_PARSER_TOKEN');
      }
    }

    return {
      name,
      purpose,
      required,
      state: !implemented ? 'not implemented' : missing.length ? 'not configured' : 'configured; unverified',
      missing,
    };
  });
}
