import { createConnection, isIP } from 'node:net';
import { Document, Packer, Paragraph, TextRun } from 'docx';

const MAX_INPUT_BYTES = 4 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 200_000;
const REQUEST_TIMEOUT_MS = 25_000;
const HOSTNAME = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*$/;
const EXPECTED_TEXT = 'MERIDIAN_STAGING_PARSER_SMOKE_TEST';

function isPrivateIpv4(host) {
  const octets = host.split('.').map(Number);
  const [a, b] = octets;
  return a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127);
}

function isPrivateIpv6(host) {
  const value = host.toLowerCase();
  return value === '::1' ||
    value.startsWith('fc') ||
    value.startsWith('fd') ||
    /^fe[89ab]/.test(value);
}

function validateConfiguration(env = process.env) {
  const host = env.CV_PARSER_HOST?.trim() || '';
  const ipVersion = isIP(host);
  const isRailwayPrivateName =
    host.toLowerCase().endsWith('.railway.internal') && HOSTNAME.test(host);
  const isPrivateAddress =
    (ipVersion === 4 && isPrivateIpv4(host)) ||
    (ipVersion === 6 && isPrivateIpv6(host));

  if (!host || host.length > 253 || (!isRailwayPrivateName && !isPrivateAddress)) {
    throw new Error('CV_PARSER_HOST must be a Railway private hostname or a loopback/private IP address.');
  }

  const rawPort = env.CV_PARSER_PORT?.trim() || '';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('CV_PARSER_PORT must be an integer from 1 to 65535.');
  }

  const token = env.CV_PARSER_TOKEN || '';
  const tokenBytes = Buffer.from(token, 'utf8');
  if (tokenBytes.byteLength < 32 || tokenBytes.byteLength > 256) {
    throw new Error('CV_PARSER_TOKEN must contain 32–256 UTF-8 bytes.');
  }

  return { host, port, token, tokenBytes };
}

function request(host, port, token, type, payload) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let response = Buffer.alloc(0);
    const socket = createConnection({ host, port });
    const timer = setTimeout(() => finish(new Error('Parser request timed out.')), REQUEST_TIMEOUT_MS);

    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    }

    socket.once('error', () => finish(new Error('Could not connect to the private parser.')));
    socket.once('close', () => {
      if (!settled) finish(new Error('Private parser closed without a response.'));
    });

    socket.once('connect', () => {
      const tokenBytes = Buffer.from(token, 'utf8');
      const tokenLength = Buffer.alloc(2);
      tokenLength.writeUInt16BE(tokenBytes.byteLength);
      const header = Buffer.alloc(5);
      header[0] = type;
      header.writeUInt32BE(payload.byteLength, 1);
      socket.write(Buffer.concat([tokenLength, tokenBytes, header, payload]));
    });

    socket.on('data', (chunk) => {
      response = Buffer.concat([response, chunk]);
      if (response.byteLength > MAX_RESPONSE_BYTES) {
        finish(new Error('Parser response exceeded its size limit.'));
        return;
      }

      const newline = response.indexOf(10);
      if (newline < 0) return;
      if (newline !== response.byteLength - 1) {
        finish(new Error('Parser response contained unexpected trailing data.'));
        return;
      }

      try {
        const decoded = JSON.parse(response.subarray(0, newline).toString('utf8'));
        if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
          finish(new Error('Parser returned an invalid response.'));
          return;
        }
        finish(null, decoded);
      } catch {
        finish(new Error('Parser returned malformed JSON.'));
      }
    });
  });
}

function hasOnlyError(value, expected) {
  return value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    value.error === expected;
}

async function main() {
  const config = validateConfiguration();
  const document = new Document({
    sections: [{
      children: [new Paragraph({ children: [new TextRun(EXPECTED_TEXT)] })],
    }],
  });
  const docx = Buffer.from(await Packer.toBuffer(document));

  if (docx.byteLength < 4 ||
      docx.byteLength > MAX_INPUT_BYTES ||
      docx.subarray(0, 4).toString('hex') !== '504b0304') {
    throw new Error('Could not create the bounded synthetic DOCX payload.');
  }

  const accepted = await request(config.host, config.port, config.token, 2, docx);
  if (typeof accepted.text !== 'string' || !accepted.text.includes(EXPECTED_TEXT)) {
    throw new Error('Private parser did not extract the synthetic DOCX marker.');
  }

  const wrongToken = await request(config.host, config.port, 'x'.repeat(64), 2, docx);
  if (!hasOnlyError(wrongToken, 'unauthorized')) {
    throw new Error('Private parser did not reject an incorrect token.');
  }

  const invalidType = await request(config.host, config.port, config.token, 3, Buffer.from('invalid type'));
  if (!hasOnlyError(invalidType, 'invalid')) {
    throw new Error('Private parser did not reject an unsupported file type.');
  }

  console.log('PASS: private parser connection, synthetic DOCX extraction, incorrect-token rejection, and invalid-file-type rejection.');
}

main().catch((error) => {
  console.error('CV parser verification failed: ' + (error instanceof Error ? error.message : 'unknown error'));
  process.exitCode = 1;
});
