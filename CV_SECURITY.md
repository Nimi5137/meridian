# Meridian CV Scanner and Parser Security

## Purpose and trust boundary

CV files are untrusted user uploads. The web application must not parse them in-process and must never store an upload until the malware scanner returns an explicit clean verdict.

The intended staging topology is:

1. `meridian-web` — Next.js application on Railway. It holds the Supabase service-role credential, the parser shared token, and the scanner HTTPS bearer token.
2. `meridian-clamav-gateway` — authenticated HTTPS scanner gateway on Google Cloud Run. It has no database, AI, Stripe, OAuth, or Supabase credentials. It accepts only bounded `application/octet-stream` requests at `POST /v1/scan`.
3. `clamav` — official ClamAV image `clamav/clamav:1.4.7` as a Cloud Run sidecar. It listens on TCP port 3310 in the Cloud Run instance's shared network namespace. The gateway connects to it through localhost; ClamAV has no ingress port or public HTTP endpoint.
4. `cv-parser` — dedicated parser image `services/cv-parser/Dockerfile`, deployed as a private-only Railway service. It accepts the authenticated Meridian parser protocol on private TCP port 8081. It receives no application or database credentials.

Cloud Run sidecars share a network namespace and can communicate over localhost. Only the gateway container is the HTTPS ingress container; ClamAV's unauthenticated TCP protocol is not exposed to the Internet. References: [Cloud Run sidecars](https://cloud.google.com/run/docs/deploying#sidecars), [ClamAV Docker image](https://docs.clamav.net/manual/Installing/Docker.html), [ClamD protocol](https://docs.clamav.net/manual/Usage/ClamdProtocol.html).

**The gateway's Cloud Run URL is reachable over public HTTPS, but the gateway rejects every scan request without the shared bearer token.** This is application-layer authentication, not Cloud Run IAM authentication. Use a unique random token with at least 32 bytes of entropy, keep it only in Google Secret Manager and Railway's secret manager, and rotate it if either environment is exposed. Never put it in Git, a URL, a log, or chat. Do not expose ClamAV port 3310 through a Cloud Run ingress port, TCP proxy, or public domain.

## Request flow

1. The authenticated user submits a PDF or DOCX.
2. The Next.js action enforces the 4 MiB limit, file extension, MIME and magic-byte checks.
3. Before any storage write, the web service sends the bytes to `CV_SCANNER_URL` using HTTPS, `Authorization: Bearer <token>`, and `Content-Type: application/octet-stream`.
4. The gateway validates the token using a constant-time comparison, requires a known `Content-Length`, enforces the 4 MiB limit, and accepts only one active scan per Cloud Run instance.
5. The gateway checks ClamAV's loaded database version and refuses to scan if the database is older than 48 hours or the version cannot be verified. It then streams the bytes to ClamAV using `INSTREAM` over localhost.
6. Only the exact ClamAV response `stream: OK` becomes `{"result":"clean"}`. A detected threat becomes `{"result":"infected"}`; protocol, database, network, timeout, malformed-response, or service failures become `{"result":"unavailable"}`. Signature names are not returned to the application.
7. Only an explicit clean verdict permits the server-only Supabase service-role client to write the original CV to the private `career-documents` bucket and create its metadata row.
8. When extraction is requested, the web service sends the bytes to `cv-parser` over private TCP. The request includes a length-prefixed shared token, file type and bounded payload. The parser verifies the token with a constant-time comparison, validates the protocol and file bounds, then extracts text in a separate process. It returns bounded JSON text only. It never writes to Supabase or calls an AI provider.

The app's upload action remains fail-closed when scanner configuration is missing or a scan is not explicitly clean. Extraction remains fail-closed when the parser is unavailable or rejects a document.

## Required service configuration

### Railway web service variables

Set only in the Railway staging service's secret/configuration manager:

- `CV_SCANNER_URL=https://<Cloud-Run-service-URL>` (origin only; no path, query or fragment).
- `CV_SCANNER_TOKEN=<the same unique random secret stored in Google Secret Manager>`.
- `CV_PARSER_HOST=cv-parser.railway.internal`
- `CV_PARSER_PORT=8081`
- `CV_PARSER_TOKEN=<unique random secret, 32–256 UTF-8 bytes>`

The web parser client rejects public DNS names and public IP addresses before opening a socket. Use Railway's private service DNS name; local development may use a loopback or private IP. This is a privacy boundary because the parser receives unredacted CV bytes.

The web service also needs its ordinary staging Supabase URL, publishable key, service-role key and application origin. Do not commit any values. The scanner client enforces HTTPS and rejects redirects, weak tokens, non-JSON responses, unknown verdicts, non-success HTTP responses and timeouts.

### Cloud Run gateway service

- Region: `europe-west1`.
- Service: `meridian-clamav-gateway`.
- Gateway image: `europe-west1-docker.pkg.dev/<PROJECT_ID>/meridian-services/clamav-gateway:<IMAGE_TAG>`.
- Gateway HTTPS ingress listens on the injected `PORT` (8080).
- The secret `meridian-cv-scanner-token` is mounted as `SCANNER_SHARED_TOKEN` from Secret Manager.
- Dedicated runtime service account: `meridian-cv-scanner@<PROJECT_ID>.iam.gserviceaccount.com`, with Secret Manager Secret Accessor permission only on the scanner token secret.
- The gateway container has 512 MiB memory and one vCPU. The ClamAV sidecar has 4 GiB memory and one vCPU. Maximum instances is one and request concurrency is one.
- No minimum instance is configured, so Cloud Run can scale to zero. The `run.googleapis.com/cpu-throttling: false` setting selects instance-based billing and keeps CPU available to FreshClam between requests. Instance-based billing charges for the full lifetime of each active instance, including idle time; Cloud Run may terminate an idle service instance after up to 15 minutes. There is no always-on minimum, but scans can still incur compute charges. The Google Cloud free-trial credit is not a hard spend cap.
- ClamAV's sidecar listens on TCP port 3310 on the instance network interface, but this port is not declared as a Cloud Run container port and is not an ingress endpoint; only the gateway container's port 8080 receives incoming HTTPS traffic. The gateway connects to ClamAV through localhost:3310 in the shared network namespace. The manifest deliberately has no ClamAV container dependency or sidecar startup probe because the official image may take up to 1,800 seconds to initialize, longer than Cloud Run's 600-second startup-probe ceiling. The gateway uses `GET /startup` for HTTP-process startup and `GET /health` for ClamAV-dependent readiness; neither route exposes the ClamAV TCP port.

The standard ClamAV Docker image includes signature databases and runs FreshClam. The template checks for signature database age before every scan. If no traffic reaches the scale-to-zero service for a long time, the first scan may fail closed while FreshClam catches up; retry only after the service is healthy and the scanner returns an explicit verdict. Do not lower the 48-hour database-age limit to avoid an update failure.

### ClamAV resource and update settings

The official ClamAV Docker documentation recommends at least 3 GiB RAM and prefers 4 GiB. Database reloads can temporarily use about 2.4 GiB; insufficient memory may make ClamAV unresponsive or cause it to be killed. The Cloud Run sidecar therefore receives 4 GiB independently of the gateway container.

The template sets `ConcurrentDatabaseReload no` to reduce peak memory during database reloads and sets `StreamMaxLength 5M`, above Meridian's 4 MiB upload cap. The pinned ClamAV 1.4.7 LTS daemon exposes its `RELOAD` protocol command by default; do not inject the `EnableReloadCommand` option, which was introduced in ClamAV 1.5.0 and is unknown to the 1.4.7 parser. New scans may temporarily be unavailable during a reload; this is intentional and fails closed. FreshClam is configured to check for updates hourly while the instance is active. The gateway checks the loaded `VERSION` date, not just whether the TCP port is open.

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

These are application-level limits, not proof of container isolation. Before beta, configure and verify the platform's CPU, memory, process and restart limits for the parser. Keep its filesystem ephemeral, do not mount user files or application data, and do not give it a database credential. Confirm whether outbound egress restrictions are available; the parser does not require external network access at runtime.

The repository CI now runs the built parser image using a restricted Docker profile: non-root node user, no network, read-only root filesystem, a bounded writable /tmp tmpfs, all Linux capabilities dropped, no-new-privileges, a 64-process limit, 512 MiB memory and one vCPU. It verifies those container settings, checks the effective UID and capability flags, confirms /tmp remains writable while the root filesystem does not, parses a synthetic DOCX through the real TCP protocol, rejects a wrong token and rejects an invalid file type. This is a repeatable image-level regression check; it does not prove that Railway staging uses the same restrictions. The staging service must still be configured and inspected independently.

## Gateway container verification

CI builds the gateway image and runs it beside a synthetic ClamAV-protocol test daemon in an isolated Docker network namespace. The test daemon has no network access; the gateway shares only that namespace, with no published ports. The gateway also runs non-root with a read-only root filesystem, bounded writable `/tmp`, dropped Linux capabilities, `no-new-privileges`, and explicit CPU, memory and process limits.

The container smoke test exercises the real HTTP gateway and ClamAV TCP protocol for healthy/unhealthy health checks, missing and incorrect bearer tokens, invalid content types, clean and infected verdicts, unknown replies, stale signature databases, concurrent scan rejection, chunked-transfer rejection, and oversized input. It uses synthetic bytes and a fake ClamAV daemon; it does not download signatures, use the public EICAR test signature, connect to Google Cloud, or prove that the deployed Cloud Run sidecar has the same settings. The staging Cloud Run EICAR and live-signature checks remain mandatory before enabling CV uploads.

## Verify the private parser from staging

Run the following command **inside the Meridian staging web container**, where the Railway private DNS name resolves and the staging environment variables are already loaded:

```bash
npm run verify:cv-parser
```

The verifier accepts only a `.railway.internal` hostname or a loopback/private IP address. It requires `CV_PARSER_HOST`, `CV_PARSER_PORT`, and a 32–256 byte `CV_PARSER_TOKEN`. It generates a synthetic DOCX in memory, asks the private parser to extract it, then verifies that a wrong token is rejected and an unsupported file type is rejected. It never writes a file, uses Supabase, stores an upload, sends email, or calls an AI provider. Its output does not contain the configured host or shared token.

Do not run this against production. A successful result verifies parser reachability and protocol behavior from that staging web container only; it does not replace the restricted-image CI test or the complete upload → malware scan → private storage → extraction check.

## Verification checklist before enabling uploads

- [ ] Cloud Run gateway and ClamAV sidecar deploy in `europe-west1`; both containers become healthy.
- [ ] Gateway rejects missing and incorrect tokens; the shared token is absent from logs and URLs.
- [ ] Only the gateway HTTP ingress port is exposed. ClamAV port 3310 is not declared as an ingress/container port and is accessible only within the Cloud Run instance's shared network namespace.
- [ ] ClamAV reports a fresh signature database (no older than 48 hours).
- [ ] A synthetic clean PDF and DOCX produce an explicit clean scan verdict.
- [ ] A standard EICAR test file produces an infected verdict and is never stored.
- [ ] Wrong tokens, invalid content types, missing/malformed lengths, oversized inputs, timeouts, stale databases and unavailable services fail closed.
- [ ] Parser wrong tokens, invalid file types, malformed lengths, oversized inputs, timeouts and unavailable services fail closed.
- [ ] Upload → scan → private storage → extraction works using a real staging test account.
- [ ] Cross-user storage access remains denied.
- [ ] No CV bytes, extracted text, shared tokens or secrets appear in logs.
- [ ] CV upload remains disabled if any check above fails.

A passing local protocol test does not constitute hosted security validation. Do not invite beta users to upload CVs until this checklist is completed.
