import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_REPLY_BYTES = 1024;
const MAX_DATABASE_AGE_MS = 48 * 60 * 60 * 1000;
const CLAMD_HOST = '127.0.0.1';
let lastLoggedFreshDatabaseVersion = null;

function sendJson(response, status, value) {
  if (response.destroyed || response.writableEnded) return;
  const body = Buffer.from(JSON.stringify(value));
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.byteLength),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

function clamdCommand(command, port, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let received = Buffer.alloc(0);
    const socket = createConnection({ host: CLAMD_HOST, port });

    const timer = setTimeout(() => {
      console.error(JSON.stringify({
        component: 'clamav-gateway',
        event: 'clamd_command_timeout',
        command: command.replace(/[\0\r\n]/g, ''),
      }));
      finish(null);
    }, timeoutMs);

    function finish(reply) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(reply);
    }

    socket.once('error', (error) => {
      console.error(JSON.stringify({
        component: 'clamav-gateway',
        event: 'clamd_command_socket_error',
        command: command.replace(/[\0\r\n]/g, ''),
        code: error.code || null,
      }));
      finish(null);
    });
    socket.once('close', () => {
      if (!settled) {
        console.error(JSON.stringify({
          component: 'clamav-gateway',
          event: 'clamd_command_closed_without_reply',
          command: command.replace(/[\0\r\n]/g, ''),
        }));
        finish(null);
      }
    });
    socket.once('connect', () => socket.write(Buffer.from(command, 'ascii')));
    socket.on('data', (chunk) => {
      received = Buffer.concat([received, chunk]);
      if (received.byteLength > MAX_REPLY_BYTES) return finish(null);
      const terminator = received.indexOf(0);
      if (terminator < 0) return;
      if (terminator !== received.byteLength - 1) return finish(null);
      finish(received.subarray(0, terminator).toString('utf8'));
    });
  });
}
function databaseIsFresh(versionReply, now = Date.now()) {
  if (typeof versionReply !== 'string') return false;
  const match = versionReply.match(/\/\d+\/([A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}:\d{2} \d{4})$/);
  if (!match) return false;

  const databaseDate = Date.parse(match[1] + ' UTC');
  if (!Number.isFinite(databaseDate)) return false;

  const ageMs = now - databaseDate;
  return ageMs >= -5 * 60 * 1000 && ageMs <= MAX_DATABASE_AGE_MS;
}

async function pingClamd(port, timeoutMs = 1500) {
  return (await clamdCommand('zPING\0', port, timeoutMs)) === 'PONG';
}

async function getFreshDatabaseVersion(port, timeoutMs, reloadTimeoutMs) {
  let versionReply = await clamdCommand('zVERSION\0', port, Math.min(timeoutMs, 3000));
  if (databaseIsFresh(versionReply)) {
    if (lastLoggedFreshDatabaseVersion !== versionReply) {
      console.info(JSON.stringify({
        component: 'clamav-gateway',
        event: 'clamd_database_version_verified',
        versionReply,
      }));
      lastLoggedFreshDatabaseVersion = versionReply;
    }
    return versionReply;
  }

  console.warn(JSON.stringify({
    component: 'clamav-gateway',
    event: 'clamd_database_reload_requested',
    versionReply: typeof versionReply === 'string' ? versionReply : null,
  }));

  const reloadReply = await clamdCommand('zRELOAD\0', port, Math.min(timeoutMs, 5000));
  if (reloadReply !== 'RELOADING') {
    console.error(JSON.stringify({
      component: 'clamav-gateway',
      event: 'clamd_database_reload_rejected',
      reloadReply,
      responseReceived: typeof reloadReply === 'string',
    }));
    return null;
  }

  // RELOADING confirms that ClamD accepted the request, not that the new
  // engine is already active. Poll VERSION and permit scanning only after
  // the daemon reports a database timestamp within the freshness window.
  const reloadDeadline = Date.now() + reloadTimeoutMs;
  while (Date.now() < reloadDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const remainingMs = reloadDeadline - Date.now();
    if (remainingMs <= 0) break;
    versionReply = await clamdCommand('zVERSION\0', port, Math.min(timeoutMs, 3000, remainingMs));
    if (databaseIsFresh(versionReply)) {
      lastLoggedFreshDatabaseVersion = versionReply;
      console.info(JSON.stringify({
        component: 'clamav-gateway',
        event: 'clamd_database_reload_succeeded',
        versionReply,
      }));
      return versionReply;
    }
  }

  console.error(JSON.stringify({
    component: 'clamav-gateway',
    event: 'clamd_database_reload_did_not_refresh',
    versionReply: typeof versionReply === 'string' ? versionReply : null,
    responseReceived: typeof versionReply === 'string',
  }));
  return null;
}
async function scanWithClamd(bytes, port, timeoutMs = 20_000, reloadTimeoutMs = 30_000) {
  const version = await getFreshDatabaseVersion(port, timeoutMs, reloadTimeoutMs);
  if (!version) return 'unavailable';

  return new Promise((resolve) => {
    let settled = false;
    let received = Buffer.alloc(0);
    const socket = createConnection({ host: CLAMD_HOST, port });

    const timer = setTimeout(() => {
      console.error(JSON.stringify({
        component: 'clamav-gateway',
        event: 'clamd_instream_timeout',
      }));
      finish('unavailable');
    }, timeoutMs);

    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    }

    socket.once('error', (error) => {
      console.error(JSON.stringify({
        component: 'clamav-gateway',
        event: 'clamd_instream_socket_error',
        code: error.code || null,
      }));
      finish('unavailable');
    });
    socket.once('close', () => {
      if (!settled) {
        console.error(JSON.stringify({
          component: 'clamav-gateway',
          event: 'clamd_instream_closed_without_reply',
        }));
        finish('unavailable');
      }
    });
    socket.once('connect', () => {
      const prefix = Buffer.from('zINSTREAM\0');
      const frame = Buffer.alloc(4);
      const chunks = [prefix];

      for (let offset = 0; offset < bytes.byteLength; offset += 64 * 1024) {
        const part = bytes.subarray(offset, Math.min(offset + 64 * 1024, bytes.byteLength));
        frame.writeUInt32BE(part.byteLength);
        chunks.push(Buffer.from(frame), part);
      }

      chunks.push(Buffer.alloc(4));
      socket.write(Buffer.concat(chunks));
    });

    socket.on('data', (chunk) => {
      received = Buffer.concat([received, chunk]);
      if (received.byteLength > MAX_REPLY_BYTES) return finish('unavailable');

      const terminator = received.indexOf(0);
      if (terminator < 0) return;
      if (terminator !== received.byteLength - 1) return finish('unavailable');

      const reply = received.subarray(0, terminator).toString('utf8');
      if (reply === 'stream: OK') return finish('clean');
      if (/^stream: .+ FOUND$/.test(reply)) return finish('infected');
      console.error(JSON.stringify({
        component: 'clamav-gateway',
        event: 'clamd_instream_unexpected_reply',
        reply,
      }));
      finish('unavailable');
    });
  });
}

async function readExactBody(request, expectedLength) {
  const chunks = [];
  let received = 0;

  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    received += bytes.byteLength;
    if (received > MAX_BYTES || received > expectedLength) {
      throw new Error('Invalid request body');
    }
    chunks.push(bytes);
  }

  if (received !== expectedLength) throw new Error('Invalid request body');
  return Buffer.concat(chunks, received);
}

export function createGatewayServer({
  token = process.env.SCANNER_SHARED_TOKEN,
  clamavPort = Number(process.env.CLAMAV_PORT || '3310'),
  timeoutMs = 20_000,
  reloadTimeoutMs = Number(process.env.CLAMD_RELOAD_TIMEOUT_MS || '30000'),
} = {}) {
  const tokenBytes = Buffer.from(typeof token === 'string' ? token : '', 'utf8');
  if (tokenBytes.byteLength < 32 || tokenBytes.byteLength > 256) {
    throw new Error('SCANNER_SHARED_TOKEN must contain 32-256 UTF-8 bytes');
  }
  if (!Number.isInteger(clamavPort) || clamavPort < 1 || clamavPort > 65535) {
    throw new Error('CLAMAV_PORT is invalid');
  }
  if (!Number.isInteger(reloadTimeoutMs) || reloadTimeoutMs < 1000 || reloadTimeoutMs > 30_000) {
    throw new Error('reloadTimeoutMs must be an integer between 1000 and 30000');
  }

  let scanInProgress = false;

  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;

    if (request.method === 'GET' && pathname === '/startup') {
      return sendJson(response, 200, { status: 'started' });
    }

    if (request.method === 'GET' && pathname === '/health') {
      const healthy = await pingClamd(clamavPort);
      return sendJson(response, healthy ? 200 : 503, { status: healthy ? 'ok' : 'unavailable' });
    }

    if (request.method !== 'POST' || pathname !== '/v1/scan') {
      return sendJson(response, 404, { error: 'not_found' });
    }

    const authorization = request.headers.authorization;
    const prefix = 'Bearer ';
    const supplied = typeof authorization === 'string' && authorization.startsWith(prefix)
      ? Buffer.from(authorization.slice(prefix.length), 'utf8')
      : Buffer.alloc(0);

    const authenticated =
      supplied.byteLength === tokenBytes.byteLength &&
      timingSafeEqual(supplied, tokenBytes);

    if (!authenticated) {
      request.resume();
      return sendJson(response, 401, { error: 'unauthorized' });
    }

    if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/octet-stream') {
      request.resume();
      return sendJson(response, 415, { result: 'unavailable' });
    }

    if (request.headers['transfer-encoding']) {
      request.resume();
      return sendJson(response, 400, { result: 'unavailable' });
    }

    const rawLength = request.headers['content-length'];
    if (typeof rawLength !== 'string' || !/^\d+$/.test(rawLength)) {
      request.resume();
      return sendJson(response, 411, { result: 'unavailable' });
    }

    const expectedLength = Number(rawLength);
    if (!Number.isSafeInteger(expectedLength) || expectedLength <= 0) {
      request.resume();
      return sendJson(response, 400, { result: 'unavailable' });
    }
    if (expectedLength > MAX_BYTES) {
      request.resume();
      return sendJson(response, 413, { result: 'unavailable' });
    }

    if (scanInProgress) {
      request.resume();
      return sendJson(response, 503, { result: 'unavailable' });
    }

    scanInProgress = true;
    try {
      const bytes = await readExactBody(request, expectedLength);
      const result = await scanWithClamd(bytes, clamavPort, timeoutMs, reloadTimeoutMs);
      if (result === 'clean' || result === 'infected') {
        return sendJson(response, 200, { result });
      }
      return sendJson(response, 503, { result: 'unavailable' });
    } catch {
      return sendJson(response, 400, { result: 'unavailable' });
    } finally {
      scanInProgress = false;
    }
  });

  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 32;

  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });

  return server;
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const port = Number(process.env.PORT || '8080');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT is invalid');
  }

  const server = createGatewayServer();
  server.listen(port, '0.0.0.0');

  const shutdown = () => {
    server.close();
    const forceExit = setTimeout(() => process.exit(1), 10_000);
    forceExit.unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
