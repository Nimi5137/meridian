import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';

const TOKEN = 'p'.repeat(64);
const EXPECTED = 'MERIDIAN_STAGING_PARSER_SMOKE_TEST';

describe('private CV parser staging verifier', () => {
  it('verifies DOCX extraction and requires explicit negative protocol responses', async () => {
    const server = createServer((socket) => {
      let data = Buffer.alloc(0);
      let handled = false;

      const reply = (value) => {
        if (handled) return;
        handled = true;
        socket.end(JSON.stringify(value) + '\n');
      };

      socket.on('data', (chunk) => {
        if (handled) return;
        data = Buffer.concat([data, chunk]);
        if (data.byteLength < 2) return;

        const tokenLength = data.readUInt16BE(0);
        if (tokenLength < 32 || tokenLength > 256) {
          reply({ error: 'unauthorized' });
          return;
        }

        const headerStart = 2 + tokenLength;
        if (data.byteLength < headerStart + 5) return;
        const type = data[headerStart];
        const payloadLength = data.readUInt32BE(headerStart + 1);
        if (payloadLength < 1 || payloadLength > 4 * 1024 * 1024) {
          reply({ error: 'invalid' });
          return;
        }

        const expectedLength = headerStart + 5 + payloadLength;
        if (data.byteLength < expectedLength) return;
        if (data.byteLength !== expectedLength) {
          reply({ error: 'invalid' });
          return;
        }

        const suppliedToken = data.subarray(2, headerStart).toString('utf8');
        const payload = data.subarray(headerStart + 5);
        if (suppliedToken !== TOKEN) {
          reply({ error: 'unauthorized' });
        } else if (type !== 2 || payload.subarray(0, 4).toString('hex') !== '504b0304') {
          reply({ error: 'invalid' });
        } else {
          reply({ text: EXPECTED });
        }
      });
    });

    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Mock parser server did not receive a TCP port.');
    }

    try {
      const child = spawn(process.execPath, ['scripts/verify-cv-parser.mjs'], {
        env: {
          ...process.env,
          CV_PARSER_HOST: '127.0.0.1',
          CV_PARSER_PORT: String(address.port),
          CV_PARSER_TOKEN: TOKEN,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });

      const result = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => resolve({ code, signal }));
      });

      expect(result.code).toBe(0);
      expect(stdout).toContain('PASS: private parser connection');
      expect(stderr).not.toContain(TOKEN);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }, 90_000);
});
