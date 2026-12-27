import {socialPlatforms, type SocialPlatform} from './application';

const platformHosts: Record<SocialPlatform, readonly string[]> = {
  instagram: ['instagram.com'],
  youtube: ['youtube.com'],
  tiktok: ['tiktok.com'],
  linkedin: ['linkedin.com'],
  x: ['x.com', 'twitter.com'],
  facebook: ['facebook.com', 'fb.com'],
  reddit: ['reddit.com'],
  twitch: ['twitch.tv'],
  github: ['github.com'],
  threads: ['threads.net'],
  pinterest: ['pinterest.com'],
  website: [],
};

const aliases: Record<string, SocialPlatform> = {
  instagram: 'instagram', ig: 'instagram',
  youtube: 'youtube', yt: 'youtube',
  tiktok: 'tiktok',
  linkedin: 'linkedin',
  x: 'x', twitter: 'x',
  facebook: 'facebook', fb: 'facebook',
  reddit: 'reddit',
  twitch: 'twitch',
  github: 'github',
  threads: 'threads',
  pinterest: 'pinterest',
  website: 'website', other: 'website', blog: 'website',
};

function secureUrl(value: string, platform: SocialPlatform): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (platform !== 'website') {
      const hosts = platformHosts[platform];
      const matchesHost = hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
      if (!matchesHost) return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/** Build a deterministic public HTTPS profile URL from a selected platform and handle. */
export function buildSocialProfileUrl(platform: SocialPlatform, rawValue: string): string | null {
  const value = rawValue.trim();
  if (!value || value.length > 500) return null;
  if (/^https:\/\//i.test(value)) return secureUrl(value, platform);
  if (/^http:\/\//i.test(value) || platform === 'website') return null;

  const handle = value.replace(/^@+/, '').trim();
  if (platform === 'linkedin' && /^(in|company)\/[A-Za-z0-9._-]{1,100}$/i.test(handle)) {
    return `https://www.linkedin.com/${handle.toLowerCase().startsWith('company/') ? 'company' : 'in'}/${encodeURIComponent(handle.split('/')[1])}/`;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(handle)) return null;
  const segment = encodeURIComponent(handle);

  switch (platform) {
    case 'instagram': return `https://www.instagram.com/${segment}/`;
    case 'youtube': return `https://www.youtube.com/@${segment}`;
    case 'tiktok': return `https://www.tiktok.com/@${segment}`;
    case 'linkedin': return `https://www.linkedin.com/in/${segment}/`;
    case 'x': return `https://x.com/${segment}`;
    case 'facebook': return `https://www.facebook.com/${segment}`;
    case 'reddit': return `https://www.reddit.com/user/${segment}/`;
    case 'twitch': return `https://www.twitch.tv/${segment}`;
    case 'github': return `https://github.com/${segment}`;
    case 'threads': return `https://www.threads.net/@${segment}`;
    case 'pinterest': return `https://www.pinterest.com/${segment}/`;
    case 'website': return null;
  }
}

/**
 * Accepts one profile per line as either a complete HTTPS URL or
 * "Platform: @handle" (for example, "Instagram: @careercreator").
 */
export function parseAdditionalChannelLines(rawValue: string): string[] | null {
  const lines = rawValue.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 8) return null;

  const links: string[] = [];
  for (const line of lines) {
    if (/^https:\/\//i.test(line)) {
      const url = secureUrl(line, 'website');
      if (!url) return null;
      links.push(url);
      continue;
    }

    const match = line.match(/^([^:]{1,40}):\s*(.+)$/);
    if (!match) return null;
    const platformKey = match[1].toLowerCase().replace(/[\s_-]+/g, '');
    const platform = aliases[platformKey];
    if (!platform) return null;
    const url = buildSocialProfileUrl(platform, match[2]);
    if (!url) return null;
    links.push(url);
  }

  return [...new Set(links)];
}

export function socialPlatformLabel(platform: SocialPlatform): string {
  return socialPlatforms.find(item => item.value === platform)?.label ?? platform;
}
