import { isIP } from 'node:net';

const HOSTNAME = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*$/;

function isPrivateIpv4(host: string): boolean {
  const [a, b] = host.split('.').map(Number);
  return a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127);
}

function isPrivateIpv6(host: string): boolean {
  const value = host.toLowerCase();
  return value === '::1' ||
    value.startsWith('fc') ||
    value.startsWith('fd') ||
    /^fe[89ab]/.test(value);
}

/**
 * Parser traffic contains private CV data. Only Railway's private service DNS
 * zone and private/loopback addresses are valid targets.
 */
export function isPrivateParserHost(host: string): boolean {
  const value = host.trim();
  if (!value || value.length > 253) return false;

  const version = isIP(value);
  if (version === 4) return isPrivateIpv4(value);
  if (version === 6) return isPrivateIpv6(value);

  return value.toLowerCase().endsWith('.railway.internal') && HOSTNAME.test(value);
}
