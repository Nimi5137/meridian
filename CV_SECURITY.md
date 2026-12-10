# Meridian CV Scanner and Parser Security

## Purpose and trust boundary

CV files are untrusted user uploads. The web application must not parse them in-process and must never store an upload until the malware scanner returns an explicit clean verdict.

The intended staging topology is three separate services in the same Railway project **and the same staging environment**:

1. `meridian-web` — Next.js application. Holds the Supabase service-role credential and the parser shared token.
2. `clamav` — official ClamAV daemon image `clamav/clamav:1.4.7`. Accepts ClamAV `INSTREAM` traffic on private TCP port 3310. It has no public domain.
3. `cv-parser` — the dedicated parser image in `services/cv-parser/Dockerfile`. Accepts the authenticated Meridian parser protocol on private TCP port 8081. It has no public domain and receives no Supabase, AI, Stripe, OAuth, or service-role credentials; it receives only the parser shared token.

Railway private networking provides per-project/per-environment internal DNS and encrypted WireGuard service-to-service traffic. The intended internal endpoints are:

- `clamav.railway.internal:3310`
- `cv-parser.railway.internal:8081`

References: [Railway private networking](https://docs.railway.com/networking/private-networking), [Railway private networking internals](https://docs.railway.com/networking/private-networking/how-it-works), [official ClamAV Docker documentation](https://docs.clamav.net/manual/Installing/Docker.html).

**Do not create public HTTP domains or TCP proxies for either CV service.** ClamAV's native TCP protocol has no application-level authentication. It is acceptable only on the private Railway project/environment network, which is encrypted in transit. Do not deploy untrusted services or workloads in the same environment. If the trust model later requires service-level authentication for ClamAV, add a small authenticated gateway rather than exposing clamd publicly.

## Request flow

1. The authenticated user submits a PDF or DOCX.
2. The Next.js action enforces the 4 MiB limit, file extension, MIME and magic-byte checks.
3. The web service streams the bytes to ClamAV using `INSTREAM` over the private network.
4. Only an exact `stream: OK` response is considered clean. A detected threat is rejected. Missing configuration, timeout, malformed response, connection failure or unknown response is `unavailable` and fails closed.
5. Only after a clean verdict does the server-only Supabase service-role client write the original CV to the private `career-documents` bucket and create its metadata row.
6. When extraction is requested, the web service sends the bytes to `cv-parser` over private TCP. The request includes a length-prefixed shared token, file type and bounded payload.
7. The parser verifies the token with a constant-time comparison, validates the protocol and file bounds, then extracts text in a separate process. It returns bounded JSON text only. It never writes to Supabase or calls an AI provider.

The app's upload action remains fail-closed when scanner configuration is missing or a scan is not explicitly clean. Extraction remains fail-closed when the parser is unavailable or rejects a document.

## Required service configuration

### Web service variables

Set only in the Railway staging service's secret/configuration manager:

- `CV_SCANNER_HOST=clamav.railway.internal`
- `CV_SCANNER_PORT=3310`
- `CV_PARSER_HOST=cv-parser.railway.internal`
- `CV_PARSER_PORT=8081`
- `CV_PARSER_TOKEN=<unique random secret, 32–256 UTF-8 bytes>`

The web service also needs its ordinary staging Supabase URL, publishable key, service-role key and application origin. Do not commit any values.

### Parser service variables

- Railway service name: `cv-parser`.
- Set the service root directory to the repository root (`/`) and the Dockerfile path to `services/cv-parser/Dockerfile`; the Dockerfile intentionally copies the root `package.json` and lockfile.
- `CV_PARSER_HOST=0.0.0.0`
- `CV_PARSER_PORT=8081`
- `CV_PARSER_TOKEN=<the same unique random secret>`

The parser token must be generated specifically for staging, stored as a secret in both services, and never written to Git or chat. Do not copy a production token into staging.

### ClamAV service

Use the official pinned image `clamav/clamav:1.4.7`, which includes the ClamAV daemon and signature updater. Keep the service private-only and do not create a public domain or TCP proxy. The application connects to the daemon's private TCP port 3310.

ClamAV 1.4.7 is the current 1.4-series patch release verified for this deployment design; do not downgrade to older 1.4.x or 1.5.x builds without checking current security advisories.

**Memory budget is a deployment gate.** ClamAV's official Docker documentation recommends at least 3 GiB RAM (4 GiB preferred); concurrent signature reloads can temporarily use about 2.4 GiB before accounting for scan workload. Verify that the Railway plan and service resource limits can provide this headroom. If they cannot, do not under-provision or enable uploads; choose a different privacy-preserving scanner architecture or explicitly configure and test a lower-memory reload mode with the understood scan downtime.

## Parser container restrictions

The parser image runs as the unprivileged `node` user and does not receive application credentials. The protocol enforces:

- 4 MiB maximum input;
- PDF or DOCX only;
- a 32–256 byte shared token, compared using `timingSafeEqual`;
- one active parse at a time and at most 10 open connections;
- 45-second server-side socket timeout;
- 40,000-character extraction limit in the parser;
- 200,000-byte response cap and a 30-second web-client timeout;
- no in-process fallback in the web application.

These are application-level limits, not proof of container isolation. Before beta, configure and verify the platform's CPU, memory and process limits, restart policy and log retention for the parser. Keep its filesystem ephemeral, do not mount user files or application data, and do not give it a database credential. Confirm whether outbound egress restrictions are available; the parser does not require external network access at runtime.

The ClamAV daemon is a complex file parser too. Keep it private-only, keep its signatures current, and configure an appropriate memory/CPU limit for its image and signature database.

## Verification checklist before enabling uploads

- [ ] Railway GitHub App has repository access and all three services deploy from reviewed source/image references.
- [ ] All three services are in the same staging environment; internal DNS resolves.
- [ ] Neither `clamav` nor `cv-parser` has a public domain or TCP proxy.
- [ ] ClamAV reports healthy and its signature database is current.
- [ ] A synthetic clean PDF and DOCX produce a clean scan verdict.
- [ ] A standard EICAR test file produces an infected verdict and is never stored.
- [ ] Wrong parser tokens, invalid file types, malformed lengths, oversized inputs, timeouts and unavailable services fail closed.
- [ ] Parser CPU/memory/process limits and restart behavior are verified in the deployed container.
- [ ] Upload → scan → private storage → extraction works using a real staging test account.
- [ ] Cross-user storage access remains denied.
- [ ] No CV bytes, extracted text, shared tokens or secrets appear in logs.
- [ ] CV upload remains disabled if any check above fails.

No scanner/parser service is currently deployed. The transport code and local protocol tests do not constitute a hosted security validation. Do not invite beta users to upload CVs until this checklist is completed.
