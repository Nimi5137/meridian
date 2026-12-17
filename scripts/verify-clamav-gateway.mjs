const scannerUrl = process.env.CV_SCANNER_URL;
const token = process.env.CV_SCANNER_TOKEN;
const endpoint = (() => {
  if (!scannerUrl) throw new Error('CV_SCANNER_URL is required.');
  const url = new URL(scannerUrl);
  if (
    url.protocol !== 'https:' ||
    !url.hostname ||
    url.username ||
    url.password ||
    (url.pathname !== '/' && url.pathname !== '') ||
    url.search ||
    url.hash
  ) {
    throw new Error('CV_SCANNER_URL must be an HTTPS origin without a path, query, or fragment.');
  }
  return new URL('/v1/scan', url.origin).toString();
})();

if (typeof token !== 'string' || Buffer.byteLength(token, 'utf8') < 32 || Buffer.byteLength(token, 'utf8') > 256) {
  throw new Error('CV_SCANNER_TOKEN must be 32-256 UTF-8 bytes.');
}

async function requestScan(bytes, bearerToken) {
  const headers = { 'content-type': 'application/octet-stream', accept: 'application/json' };
  if (bearerToken) headers.authorization = 'Bearer ' + bearerToken;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: Buffer.from(bytes),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
  });

  const contentType = response.headers.get('content-type')?.split(';')[0].trim();
  if (contentType !== 'application/json') {
    throw new Error('Scanner returned a non-JSON response.');
  }

  const body = await response.text();
  if (!body || body.length > 1024) {
    throw new Error('Scanner returned an empty or oversized response.');
  }

  let decoded;
  try {
    decoded = JSON.parse(body);
  } catch {
    throw new Error('Scanner returned malformed JSON.');
  }

  if (
    response.status === 401 &&
    decoded &&
    typeof decoded === 'object' &&
    !Array.isArray(decoded) &&
    Object.keys(decoded).length === 1 &&
    decoded.error === 'unauthorized'
  ) {
    return { status: response.status, error: decoded.error };
  }

  if (
    !decoded ||
    typeof decoded !== 'object' ||
    Array.isArray(decoded) ||
    Object.keys(decoded).length !== 1 ||
    !['clean', 'infected', 'unavailable'].includes(decoded.result)
  ) {
    throw new Error('Scanner returned an unknown response shape.');
  }

  return { status: response.status, result: decoded.result };
}

async function main() {
  const invalid = await requestScan(Buffer.from('Meridian unauthenticated smoke test'), undefined);
  if (invalid.status !== 401) {
    throw new Error('Missing bearer token was not rejected with HTTP 401.');
  }
  console.log('PASS: missing bearer token rejected (401).');

  const clean = await requestScan(Buffer.from('Meridian ClamAV clean scanner smoke test\n'), token);
  if (clean.status !== 200 || clean.result !== 'clean') {
    throw new Error('Clean sample did not return HTTP 200 with a clean verdict; received HTTP ' + clean.status + ' / ' + clean.result + '.');
  }
  console.log('PASS: clean sample accepted.');

  const eicar = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
  const infected = await requestScan(Buffer.from(eicar, 'ascii'), token);
  if (infected.status !== 200 || infected.result !== 'infected') {
    throw new Error('EICAR sample did not return HTTP 200 with an infected verdict; received HTTP ' + infected.status + ' / ' + infected.result + '.');
  }
  console.log('PASS: EICAR test signature detected.');
  console.log('Scanner gateway smoke tests passed. No files were stored.');
}

main().catch((error) => {
  console.error('Scanner gateway smoke test failed: ' + (error instanceof Error ? error.message : 'unknown error'));
  process.exitCode = 1;
});
