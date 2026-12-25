import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const image = process.argv[2] || 'meridian-clamav-gateway:test';
const mockName = 'meridian-fake-clamd-' + process.pid;
const gatewayName = 'meridian-clamav-gateway-smoke-' + process.pid;
const token = randomBytes(32).toString('hex');

function docker(args, timeout = 90_000) {
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 2 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.stdout || result.error?.message || 'unknown Docker error').slice(-4000);
    throw new Error('Docker command failed: ' + detail);
  }
  return result.stdout.trim();
}

const fakeClamd = "import { createServer } from 'node:net';\n\nconst state = {\n  scanReply: 'stream: OK',\n  ping: true,\n  delayMs: 0,\n  versionDate: null,\n};\n\nfunction freshDate() {\n  const now = new Date();\n  const weekday = now.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });\n  const month = now.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });\n  const day = String(now.getUTCDate());\n  const time = [now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds()]\n    .map((value) => String(value).padStart(2, '0')).join(':');\n  return [weekday, month, day, time, now.getUTCFullYear()].join(' ');\n}\n\nfunction reply(socket, value) {\n  if (!socket.destroyed) socket.end(Buffer.from(value + '\\0'));\n}\n\nconst clamd = createServer((socket) => {\n  let received = Buffer.alloc(0);\n  let answered = false;\n\n  function finishScan() {\n    if (answered) return;\n    answered = true;\n    const send = () => reply(socket, state.scanReply);\n    if (state.delayMs > 0) setTimeout(send, state.delayMs);\n    else send();\n  }\n\n  socket.on('data', (chunk) => {\n    if (answered) return;\n    received = Buffer.concat([received, chunk]);\n\n    const ping = Buffer.from('zPING\\0');\n    const version = Buffer.from('zVERSION\\0');\n    const reload = Buffer.from('zRELOAD\\0');\n    const instream = Buffer.from('zINSTREAM\\0');\n\n    if (received.subarray(0, ping.length).equals(ping)) {\n      answered = true;\n      reply(socket, state.ping ? 'PONG' : 'NOPE');\n      return;\n    }\n\n    if (received.subarray(0, version.length).equals(version)) {\n      answered = true;\n      const date = state.versionDate || freshDate();\n      reply(socket, 'ClamAV 1.4.7/27780/' + date);\n      return;\n    }\n\n    if (received.subarray(0, reload.length).equals(reload)) {\n      answered = true;\n      // Model ClamAV's RELOAD protocol. The configured database date remains\n      // unchanged, allowing the stale-database test to prove fail-closed behavior.\n      reply(socket, 'RELOADING');\n      return;\n    }\n\n    if (!received.subarray(0, instream.length).equals(instream)) return;\n    let offset = instream.length;\n    while (offset + 4 <= received.length) {\n      const size = received.readUInt32BE(offset);\n      offset += 4;\n      if (size === 0) {\n        finishScan();\n        return;\n      }\n      if (offset + size > received.length) return;\n      offset += size;\n    }\n  });\n});\n\nconst control = createServer((socket) => {\n  let received = '';\n  socket.on('data', (chunk) => {\n    received += chunk.toString('utf8');\n    const newline = received.indexOf('\\n');\n    if (newline < 0) return;\n    try {\n      Object.assign(state, JSON.parse(received.slice(0, newline)));\n      socket.end('OK\\n');\n    } catch {\n      socket.end('BAD\\n');\n    }\n  });\n});\n\nclamd.listen(3310, '127.0.0.1');\ncontrol.listen(3311, '127.0.0.1');\n";
const client = "import assert from 'node:assert/strict';\nimport { createConnection } from 'node:net';\n\nconst base = 'http://127.0.0.1:8080';\nconst token = process.env.MERIDIAN_GATEWAY_SMOKE_TOKEN;\nassert.equal(typeof token, 'string');\nassert.ok(Buffer.byteLength(token, 'utf8') >= 32);\n\nasync function setClamdState(patch) {\n  await new Promise((resolve, reject) => {\n    const socket = createConnection({ host: '127.0.0.1', port: 3311 });\n    let response = '';\n    socket.setTimeout(3000, () => socket.destroy(new Error('Mock ClamAV control timed out')));\n    socket.once('error', reject);\n    socket.on('data', (chunk) => { response += chunk.toString('utf8'); });\n    socket.once('close', () => {\n      if (response.trim() === 'OK') resolve();\n      else reject(new Error('Could not update mock ClamAV state'));\n    });\n    socket.once('connect', () => socket.end(JSON.stringify(patch) + '\\n'));\n  });\n}\n\nasync function scan(bytes = Buffer.from('synthetic scanner test bytes'), bearer = token, contentType = 'application/octet-stream') {\n  const headers = { 'content-type': contentType };\n  if (bearer !== null) headers.authorization = 'Bearer ' + bearer;\n  return fetch(base + '/v1/scan', {\n    method: 'POST',\n    headers,\n    body: Buffer.from(bytes),\n    signal: AbortSignal.timeout(45_000),\n  });\n}\n\nasync function scanAndAssert(status, result) {\n  const response = await scan();\n  assert.equal(response.status, status);\n  const body = await response.json();\n  assert.deepEqual(body, { result });\n}\n\nfunction rawChunkedRequest() {\n  return new Promise((resolve, reject) => {\n    const socket = createConnection({ host: '127.0.0.1', port: 8080 });\n    let response = '';\n    socket.setTimeout(5000, () => socket.destroy(new Error('Raw HTTP request timed out')));\n    socket.once('error', reject);\n    socket.on('data', (chunk) => { response += chunk.toString('utf8'); });\n    socket.once('close', () => resolve(response));\n    socket.once('connect', () => {\n      socket.end([\n        'POST /v1/scan HTTP/1.1',\n        'Host: localhost',\n        'Authorization: Bearer ' + token,\n        'Content-Type: application/octet-stream',\n        'Transfer-Encoding: chunked',\n        'Connection: close',\n        '',\n        '4',\n        'test',\n        '0',\n        '',\n        '',\n      ].join('\\r\\n'));\n    });\n  });\n}\n\nasync function main() {\n  const startup = await fetch(base + '/startup');\n  assert.equal(startup.status, 200);\n  assert.deepEqual(await startup.json(), { status: 'started' });\n\n  const health = await fetch(base + '/health');\n  assert.equal(health.status, 200);\n  assert.deepEqual(await health.json(), { status: 'ok' });\n\n  const noToken = await scan(Buffer.from('test'), null);\n  assert.equal(noToken.status, 401);\n  assert.deepEqual(await noToken.json(), { error: 'unauthorized' });\n\n  const wrongToken = await scan(Buffer.from('test'), 'x'.repeat(64));\n  assert.equal(wrongToken.status, 401);\n  assert.deepEqual(await wrongToken.json(), { error: 'unauthorized' });\n\n  const mediaType = await scan(Buffer.from('test'), token, 'text/plain');\n  assert.equal(mediaType.status, 415);\n  assert.deepEqual(await mediaType.json(), { result: 'unavailable' });\n\n  const clean = await scan();\n  assert.equal(clean.status, 200);\n  assert.deepEqual(await clean.json(), { result: 'clean' });\n\n  await setClamdState({ scanReply: 'stream: Eicar-Test-Signature FOUND' });\n  const infected = await scan();\n  assert.equal(infected.status, 200);\n  const infectedBody = await infected.json();\n  assert.deepEqual(infectedBody, { result: 'infected' });\n  assert.equal(JSON.stringify(infectedBody).includes('Eicar'), false);\n\n  await setClamdState({ scanReply: 'stream: unknown daemon response ERROR' });\n  await scanAndAssert(503, 'unavailable');\n\n  await setClamdState({ scanReply: 'stream: OK', versionDate: 'Mon Jan 1 00:00:00 2001' });\n  await scanAndAssert(503, 'unavailable');\n\n  await setClamdState({ versionDate: 'not a valid database version' });\n  await scanAndAssert(503, 'unavailable');\n\n  await setClamdState({ versionDate: null, ping: false });\n  const unhealthy = await fetch(base + '/health');\n  assert.equal(unhealthy.status, 503);\n  assert.deepEqual(await unhealthy.json(), { status: 'unavailable' });\n\n  await setClamdState({ ping: true });\n  const oversized = await scan(Buffer.alloc(4 * 1024 * 1024 + 1));\n  assert.equal(oversized.status, 413);\n  assert.deepEqual(await oversized.json(), { result: 'unavailable' });\n\n  const chunked = await rawChunkedRequest();\n  assert.match(chunked, /^HTTP\\/1\\.1 400/m);\n\n  await setClamdState({ delayMs: 350 });\n  const firstScan = scan();\n  await new Promise((resolve) => setTimeout(resolve, 75));\n  const concurrent = await scan();\n  assert.equal(concurrent.status, 503);\n  assert.deepEqual(await concurrent.json(), { result: 'unavailable' });\n  const first = await firstScan;\n  assert.equal(first.status, 200);\n  assert.deepEqual(await first.json(), { result: 'clean' });\n\n  console.log('PASS: gateway auth, input bounds, HTTP validation, clean/infected verdicts, stale/unknown daemon failures, health checks and concurrency.');\n}\n\nmain().catch((error) => {\n  console.error('Gateway container smoke test failed: ' + (error instanceof Error ? error.message : 'unknown error'));\n  process.exitCode = 1;\n});\n";

function containerInspection(name) {
  return JSON.parse(docker(['inspect', name]))[0];
}

function assertGatewayRuntime(inspection) {
  const host = inspection.HostConfig || {};
  const config = inspection.Config || {};
  const has = (values, target) => Array.isArray(values) &&
    values.some((value) => String(value).toLowerCase().startsWith(target));
  if (config.User !== 'node') throw new Error('Gateway image does not declare the non-root node user.');
  if (!String(host.NetworkMode).startsWith('container:')) throw new Error('Gateway does not share only the isolated fake-sidecar network namespace.');
  if (host.ReadonlyRootfs !== true) throw new Error('Gateway root filesystem is writable.');
  if (!has(host.CapDrop, 'all')) throw new Error('Gateway did not drop all Linux capabilities.');
  if (!has(host.SecurityOpt, 'no-new-privileges')) throw new Error('Gateway lacks no-new-privileges.');
  if (host.PidsLimit !== 64) throw new Error('Gateway process limit is incorrect.');
  if (host.Memory !== 536870912) throw new Error('Gateway memory limit is not 512 MiB.');
  if (host.NanoCpus !== 1_000_000_000) throw new Error('Gateway CPU limit is not one vCPU.');
  if (!host.Tmpfs || !Object.prototype.hasOwnProperty.call(host.Tmpfs, '/tmp')) {
    throw new Error('Gateway does not have bounded writable /tmp.');
  }
}

function waitForGateway() {
  const probe = [
    "const until = Date.now() + 15000;",
    "let last;",
    "while (Date.now() < until) {",
    "  try { const r = await fetch('http://127.0.0.1:8080/health'); if (r.status === 200) { console.log('ready'); process.exit(0); } last = 'health=' + r.status; }",
    "  catch (e) { last = e.message; }",
    "  await new Promise(resolve => setTimeout(resolve, 250));",
    "}",
    "throw new Error('Gateway did not become healthy: ' + last);",
  ].join('\n');
  docker(['exec', gatewayName, 'node', '--input-type=module', '-e', probe], 25_000);
}

async function main() {
  let mockStarted = false;
  let gatewayStarted = false;
  try {
    docker([
      'run', '--detach', '--name', mockName,
      '--network', 'none',
      '--read-only',
      '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16m',
      '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges',
      '--pids-limit', '32',
      '--memory', '128m',
      '--cpus', '0.25',
      '--user', 'node',
      'node:22-bookworm-slim',
      'node', '-e', fakeClamd,
    ]);
    mockStarted = true;

    docker([
      'run', '--detach', '--name', gatewayName,
      '--network', 'container:' + mockName,
      '--read-only',
      '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16m',
      '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges',
      '--pids-limit', '64',
      '--memory', '512m',
      '--cpus', '1',
      '--env', 'PORT=8080',
      '--env', 'CLAMAV_PORT=3310',
      '--env', 'CLAMD_RELOAD_TIMEOUT_MS=1500',
      '--env', 'SCANNER_SHARED_TOKEN=' + token,
      '--env', 'MERIDIAN_GATEWAY_SMOKE_TOKEN=' + token,
      image,
    ]);
    gatewayStarted = true;

    const inspection = containerInspection(gatewayName);
    assertGatewayRuntime(inspection);
    waitForGateway();

    docker([
      'exec', gatewayName,
      'node', '--input-type=module', '-e', client,
    ], 60_000);

    console.log('PASS: authenticated ClamAV gateway operates under a restricted runtime with an isolated fake sidecar and no published ports.');
  } catch (error) {
    if (gatewayStarted) {
      const logs = spawnSync('docker', ['logs', gatewayName], { encoding: 'utf8', timeout: 10_000 });
      if (logs.stdout || logs.stderr) console.error('Gateway logs:\n' + (logs.stdout || logs.stderr).slice(-4000));
    }
    if (mockStarted) {
      const logs = spawnSync('docker', ['logs', mockName], { encoding: 'utf8', timeout: 10_000 });
      if (logs.stdout || logs.stderr) console.error('Fake ClamAV logs:\n' + (logs.stdout || logs.stderr).slice(-2000));
    }
    throw error;
  } finally {
    if (gatewayStarted) spawnSync('docker', ['rm', '--force', gatewayName], { encoding: 'utf8', timeout: 10_000 });
    if (mockStarted) spawnSync('docker', ['rm', '--force', mockName], { encoding: 'utf8', timeout: 10_000 });
  }
}

main().catch((error) => {
  console.error('ClamAV gateway container smoke test failed: ' + (error instanceof Error ? error.message : 'unknown error'));
  process.exitCode = 1;
});
