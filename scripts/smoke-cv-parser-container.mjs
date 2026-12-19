import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const image = process.argv[2] || 'meridian-cv-parser:test';
const container = 'meridian-cv-parser-smoke-' + process.pid;
const token = randomBytes(32).toString('hex');
const port = '18081';

function runDocker(args, timeout = 90_000) {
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

const smokeCode = [
  "import { createConnection } from 'node:net';",
  "import { readFile, writeFile, unlink } from 'node:fs/promises';",
  "import { Document, Packer, Paragraph, TextRun } from 'docx';",
  "const status = await readFile('/proc/self/status', 'utf8');",
  "if (typeof process.getuid !== 'function' || process.getuid() === 0) throw new Error('Parser did not run as a non-root user');",
  "const caps = status.match(/^CapEff:\\s+([0-9a-f]+)$/mi);",
  "if (!caps || BigInt('0x' + caps[1]) !== 0n) throw new Error('Parser retains Linux capabilities');",
  "if (!/^NoNewPrivs:\\s+1$/mi.test(status)) throw new Error('no-new-privileges is not active');",
  "await writeFile('/tmp/.meridian-parser-smoke', 'ok', { flag: 'wx' });",
  "await unlink('/tmp/.meridian-parser-smoke');",
  "let readOnly = false;",
  "try { await writeFile('/home/node/.meridian-readonly-probe', 'x', { flag: 'wx' }); }",
  "catch (error) { if (error.code === 'EROFS') readOnly = true; else throw error; }",
  "if (!readOnly) throw new Error('Parser root filesystem is writable');",
  "const parserToken = process.env.CV_PARSER_TOKEN;",
  "const expectedText = 'MERIDIAN_PARSER_CONTAINER_SMOKE_TEST';",
  "const document = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun(expectedText)] })] }] });",
  "const docx = Buffer.from(await Packer.toBuffer(document));",
  "function request(token, type, payload) {",
  "  return new Promise((resolve, reject) => {",
  "    const socket = createConnection({ host: '127.0.0.1', port: Number(process.env.CV_PARSER_PORT) });",
  "    let response = Buffer.alloc(0);",
  "    let settled = false;",
  "    const timer = setTimeout(() => finish(new Error('Parser request timed out')), 30000);",
  "    function finish(error, value) {",
  "      if (settled) return;",
  "      settled = true;",
  "      clearTimeout(timer);",
  "      socket.destroy();",
  "      if (error) reject(error); else resolve(value);",
  "    }",
  "    socket.once('error', error => finish(error));",
  "    socket.once('close', () => { if (!settled) finish(new Error('Parser closed without a response')); });",
  "    socket.once('connect', () => {",
  "      const tokenBytes = Buffer.from(token, 'utf8');",
  "      const tokenLength = Buffer.alloc(2);",
  "      tokenLength.writeUInt16BE(tokenBytes.byteLength);",
  "      const header = Buffer.alloc(5);",
  "      header[0] = type;",
  "      header.writeUInt32BE(payload.byteLength, 1);",
  "      socket.write(Buffer.concat([tokenLength, tokenBytes, header, payload]));",
  "    });",
  "    socket.on('data', chunk => {",
  "      response = Buffer.concat([response, chunk]);",
  "      if (response.byteLength > 200000) return finish(new Error('Parser response exceeded its limit'));",
  "      const newline = response.indexOf(10);",
  "      if (newline < 0) return;",
  "      if (newline !== response.byteLength - 1) return finish(new Error('Parser response contained trailing bytes'));",
  "      try { finish(null, JSON.parse(response.subarray(0, newline).toString('utf8'))); }",
  "      catch (error) { finish(error); }",
  "    });",
  "  });",
  "}",
  "async function waitForParser() {",
  "  for (let attempt = 0; attempt < 60; attempt += 1) {",
  "    try {",
  "      await new Promise((resolve, reject) => {",
  "        const socket = createConnection({ host: '127.0.0.1', port: Number(process.env.CV_PARSER_PORT) });",
  "        socket.once('connect', () => { socket.destroy(); resolve(); });",
  "        socket.once('error', reject);",
  "      });",
  "      return;",
  "    } catch { await new Promise(resolve => setTimeout(resolve, 250)); }",
  "  }",
  "  throw new Error('Parser did not open its TCP listener');",
  "}",
  "await waitForParser();",
  "const accepted = await request(parserToken, 2, docx);",
  "if (!accepted || typeof accepted.text !== 'string' || !accepted.text.includes(expectedText)) throw new Error('Synthetic DOCX was not extracted correctly');",
  "const rejectedToken = await request('x'.repeat(64), 2, docx);",
  "if (!rejectedToken || rejectedToken.error !== 'unauthorized') throw new Error('Parser did not reject an incorrect token');",
  "const rejectedType = await request(parserToken, 3, Buffer.from('invalid type'));",
  "if (!rejectedType || rejectedType.error !== 'invalid') throw new Error('Parser did not reject an invalid file type');",
  "console.log('PASS: restricted runtime, synthetic DOCX extraction, wrong-token rejection and invalid-type rejection');",
].join('\n');

async function main() {
  let launched = false;
  try {
    runDocker([
      'run', '--detach', '--name', container,
      '--network', 'none',
      '--read-only',
      '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=64m',
      '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges',
      '--pids-limit', '64',
      '--memory', '512m',
      '--cpus', '1',
      '--env', 'CV_PARSER_HOST=127.0.0.1',
      '--env', 'CV_PARSER_PORT=' + port,
      '--env', 'CV_PARSER_TOKEN=' + token,
      image,
    ]);
    launched = true;

    const deadline = Date.now() + 15_000;
    let inspection = null;
    while (Date.now() < deadline) {
      const result = spawnSync('docker', ['inspect', container], { encoding: 'utf8', timeout: 10_000 });
      if (result.status === 0) {
        inspection = JSON.parse(result.stdout)[0];
        if (inspection.State?.Running || inspection.State?.Status === 'exited') break;
      }
      await delay(250);
    }

    if (!inspection?.State?.Running) {
      const logs = spawnSync('docker', ['logs', container], { encoding: 'utf8', timeout: 10_000 });
      throw new Error('Parser container did not remain running: ' + (logs.stdout || logs.stderr || 'no container logs'));
    }

    const host = inspection.HostConfig || {};
    const config = inspection.Config || {};
    const has = (values, target) => Array.isArray(values) && values.some((value) => String(value).toLowerCase().startsWith(target));
    if (config.User !== 'node') throw new Error('Parser image does not declare the non-root node user');
    if (host.NetworkMode !== 'none') throw new Error('Parser container network is not isolated');
    if (host.ReadonlyRootfs !== true) throw new Error('Parser container root filesystem is not read-only');
    if (!has(host.CapDrop, 'all')) throw new Error('Parser container did not drop all Linux capabilities');
    if (!has(host.SecurityOpt, 'no-new-privileges')) throw new Error('Parser container lacks no-new-privileges');
    if (host.PidsLimit !== 64) throw new Error('Parser container process limit is incorrect');
    if (host.Memory !== 536870912) throw new Error('Parser container memory limit is not 512 MiB');
    if (host.NanoCpus !== 1_000_000_000) throw new Error('Parser container CPU limit is not one vCPU');
    if (!host.Tmpfs || !Object.prototype.hasOwnProperty.call(host.Tmpfs, '/tmp')) {
      throw new Error('Parser container does not have the bounded /tmp tmpfs');
    }

    runDocker(['exec', container, 'node', '--input-type=module', '-e', smokeCode], 60_000);
    console.log('PASS: parser runtime uses non-root, no network, read-only rootfs, no capabilities, no-new-privileges and bounded resources.');
  } catch (error) {
    if (launched) {
      const logs = spawnSync('docker', ['logs', container], { encoding: 'utf8', timeout: 10_000 });
      if (logs.stdout || logs.stderr) console.error('Parser container logs:\n' + (logs.stdout || logs.stderr).slice(-4000));
    }
    throw error;
  } finally {
    if (launched) spawnSync('docker', ['rm', '--force', container], { encoding: 'utf8', timeout: 10_000 });
  }
}

main().catch((error) => {
  console.error('Parser container smoke test failed: ' + (error instanceof Error ? error.message : 'unknown error'));
  process.exitCode = 1;
});
