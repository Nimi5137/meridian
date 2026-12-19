import { describe, expect, it } from 'vitest';
import { isPrivateParserHost } from '../src/lib/cv/parser-host';

describe('isPrivateParserHost', () => {
  it('allows the configured Railway private service name and private address ranges', () => {
    for (const host of [
      'cv-parser.railway.internal',
      'CV-PARSER.railway.internal',
      '127.0.0.1',
      '10.0.1.2',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.10.2',
      '100.64.0.4',
      '::1',
      'fd00::1',
    ]) {
      expect(isPrivateParserHost(host), host).toBe(true);
    }
  });

  it('rejects public or malformed targets', () => {
    for (const host of [
      '',
      'parser.internal',
      'parser.example.com',
      'not.railway.internal.attacker.example',
      '8.8.8.8',
      '1.1.1.1',
      '172.32.0.1',
      '169.254.169.254',
      'fe80::1',
      '2001:4860:4860::8888',
      'invalid host',
      'x'.repeat(254),
    ]) {
      expect(isPrivateParserHost(host), host).toBe(false);
    }
  });
});
