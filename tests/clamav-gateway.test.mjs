import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:net';
import { createGatewayServer } from '../services/clamav-gateway/server.mjs';

const TOKEN = 'g'.repeat(64);
let clamd;
let gateway;

function currentClamavDate() {
  const now = new Date();
  const weekday = now.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const month = now.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = String(now.getUTCDate());
  const time = [
    String(now.getUTCHours()).padStart(2, '0'),
    String(now.getUTCMinutes()).padStart(2, '0'),
    String(now.getUTCSeconds()).padStart(2, '0'),
  ].join(':');
  return [weekday, month, day, time, String(now.getUTCFullYear())].join(' ');
}

async function startClamd(scanReply, versionReply, { reloadToVersion, acceptReload = false, reloadDelayMs = 0 } = {}) {
  let currentVersionReply = versionReply;
  clamd = createServer((socket) => {
    let received = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      received = Buffer.concat([received, chunk]);

      if (received.subarray(0, 6).equals(Buffer.from('zPING\0'))) {
        socket.end(Buffer.from('PONG\0'));
        return;
      }

      if (received.subarray(0, 9).equals(Buffer.from('zVERSION\0'))) {
        socket.end(Buffer.from(currentVersionReply + '\0'));
        return;
      }

      if (received.subarray(0, 8).equals(Buffer.from('zRELOAD\0'))) {
        if (reloadToVersion || acceptReload) {
          if (reloadToVersion) {
            if (reloadDelayMs > 0) setTimeout(() => { currentVersionReply = reloadToVersion; }, reloadDelayMs);
            else currentVersionReply = reloadToVersion;
          }
          socket.end(Buffer.from('RELOADING\0'));
        } else {
          socket.end(Buffer.from('COMMAND UNAVAILABLE\0'));
        }
        return;
      }

      const prefix = Buffer.from('zINSTREAM\0');
      if (!received.subarray(0, prefix.byteLength).equals(prefix)) return;

      let offset = prefix.byteLength;
      while (offset + 4 <= received.byteLength) {
        const size = received.readUInt32BE(offset);
        offset += 4;
        if (size === 0) {
          socket.end(Buffer.from(scanReply + '\0'));
          return;
        }
        if (offset + size > received.byteLength) return;
        offset += size;
      }
    });
  });

  await new Promise((resolve) => clamd.listen(0, '127.0.0.1', resolve));
  return clamd.address().port;
}

async function startGateway(port, { timeoutMs = 1000, reloadTimeoutMs = 1500 } = {}) {
  gateway = createGatewayServer({ token: TOKEN, clamavPort: port, timeoutMs, reloadTimeoutMs });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + gateway.address().port;
}

async function stopServers() {
  for (const server of [gateway, clamd]) {
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  }
  gateway = undefined;
  clamd = undefined;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await stopServers();
});

describe('authenticated Cloud Run ClamAV gateway', () => {
  it('reports healthy only when the ClamAV daemon answers PING', async () => {
    const port = await startClamd('stream: OK', 'ClamAV 1.4.7/27780/' + currentClamavDate());
    const baseUrl = await startGateway(port);
    const response = await fetch(baseUrl + '/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('logs the exact loaded database version when ClamD is already fresh', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const versionReply = 'ClamAV 1.4.7/27780/' + currentClamavDate();
    const port = await startClamd('stream: OK', versionReply);
    const baseUrl = await startGateway(port);
    const response = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('test'),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: 'clean' });
    const events = info.mock.calls.map(([message]) => JSON.parse(message));
    expect(events).toContainEqual(expect.objectContaining({
      event: 'clamd_database_version_verified',
      versionReply,
    }));
  });

  it('returns clean for an exact clean response and infected without the signature name', async () => {
    const cleanPort = await startClamd('stream: OK', 'ClamAV 1.4.7/27780/' + currentClamavDate());
    const cleanUrl = await startGateway(cleanPort);
    const clean = await fetch(cleanUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('%PDF-synthetic'),
    });
    expect(clean.status).toBe(200);
    expect(await clean.json()).toEqual({ result: 'clean' });

    await stopServers();

    const infectedPort = await startClamd('stream: Eicar-Test-Signature FOUND', 'ClamAV 1.4.7/27780/' + currentClamavDate());
    const infectedUrl = await startGateway(infectedPort);
    const infected = await fetch(infectedUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('synthetic infected bytes'),
    });
    expect(infected.status).toBe(200);
    expect(await infected.json()).toEqual({ result: 'infected' });
  });

  it('rejects missing and incorrect bearer tokens before scanning', async () => {
    const port = await startClamd('stream: OK', 'ClamAV 1.4.7/27780/' + currentClamavDate());
    const baseUrl = await startGateway(port);
    const response = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: Buffer.from('test'),
    });
    expect(response.status).toBe(401);

    const wrongToken = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + 'x'.repeat(64),
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('test'),
    });
    expect(wrongToken.status).toBe(401);
  });

  it('rejects invalid media types and inputs larger than 4 MiB', async () => {
    const port = await startClamd('stream: OK', 'ClamAV 1.4.7/27780/' + currentClamavDate());
    const baseUrl = await startGateway(port);
    const invalidType = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'text/plain',
      },
      body: Buffer.from('test'),
    });
    expect(invalidType.status).toBe(415);

    const oversizedBody = Buffer.alloc(4 * 1024 * 1024 + 1);
    const oversized = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: oversizedBody,
    });
    expect(oversized.status).toBe(413);
  });

  it('reloads updated signature files when clamd initially reports a stale in-memory database', async () => {
    const staleVersion = 'ClamAV 1.4.7/28210/Sun Dec 13 06:26:32 2026';
    const freshVersion = 'ClamAV 1.4.7/28216/' + currentClamavDate();
    const port = await startClamd('stream: OK', staleVersion, { reloadToVersion: freshVersion });
    const baseUrl = await startGateway(port);
    const response = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('test'),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: 'clean' });
  });

  it('waits for a delayed ClamD database reload before allowing a scan', async () => {
    const staleVersion = 'ClamAV 1.4.7/28210/Sun Dec 13 06:26:32 2026';
    const freshVersion = 'ClamAV 1.4.7/28217/' + currentClamavDate();
    const port = await startClamd('stream: OK', staleVersion, {
      reloadToVersion: freshVersion,
      reloadDelayMs: 1350,
    });
    const baseUrl = await startGateway(port, { reloadTimeoutMs: 2500 });
    const response = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('test'),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: 'clean' });
  });

  it('fails closed when clamd accepts reload but continues reporting stale signatures', async () => {
    const staleVersion = 'ClamAV 1.4.7/28210/Sun Dec 13 06:26:32 2026';
    const port = await startClamd('stream: OK', staleVersion, { acceptReload: true });
    const baseUrl = await startGateway(port);
    const response = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('test'),
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ result: 'unavailable' });
  });

  it('fails closed on stale databases and unknown ClamAV replies', async () => {
    const stalePort = await startClamd('stream: OK', 'ClamAV 1.4.7/100/Mon Jan 1 00:00:00 2001');
    const staleUrl = await startGateway(stalePort);
    const stale = await fetch(staleUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('test'),
    });
    expect(stale.status).toBe(503);
    expect(await stale.json()).toEqual({ result: 'unavailable' });

    await stopServers();

    const unknownPort = await startClamd('stream: scanner failure ERROR', 'ClamAV 1.4.7/27780/' + currentClamavDate());
    const unknownUrl = await startGateway(unknownPort);
    const unknown = await fetch(unknownUrl + '/v1/scan', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + TOKEN,
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('test'),
    });
    expect(unknown.status).toBe(503);
    expect(await unknown.json()).toEqual({ result: 'unavailable' });
  });

  it('reports process startup independently but keeps health and scans fail-closed while ClamAV is unavailable', async () => {
    const baseUrl = await startGateway(1);
    const startup = await fetch(baseUrl + '/startup');
    expect(startup.status).toBe(200);
    expect(await startup.json()).toEqual({ status: 'started' });

    const health = await fetch(baseUrl + '/health');
    expect(health.status).toBe(503);
    expect(await health.json()).toEqual({ status: 'unavailable' });

    const scan = await fetch(baseUrl + '/v1/scan', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/octet-stream' },
      body: Buffer.from('synthetic unavailable-daemon test'),
    });
    expect(scan.status).toBe(503);
    expect(await scan.json()).toEqual({ result: 'unavailable' });
  });
});
