# Google Cloud Run ClamAV scanner

This directory contains a Cloud Run multi-container service template. The HTTPS gateway is the only ingress container; ClamAV is a separate sidecar. Only gateway port 8080 is declared for ingress; ClamAV's TCP port 3310 is not published as a container port and receives no external HTTPS traffic. The gateway uses localhost to reach ClamAV inside the shared network namespace.

## Before deployment

In Google Cloud Console, select the dedicated Meridian CV Scanner project and region `europe-west1`.

Required setup:

- Billing account linked to the active free-trial billing account.
- Artifact Registry Docker repository `meridian-services` in `europe-west1`.
- Cloud Build API enabled.
- Secret Manager API enabled.
- Secret Manager secret `meridian-cv-scanner-token` created with a 64-character cryptographically random token as its first version.

Create the token locally in PowerShell (do not paste it into chat or commit it):

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$ScannerToken = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
Set-Clipboard -Value $ScannerToken
```

Create the Secret Manager secret in the Google Cloud Console and paste the token as its first secret version. Keep the token in the clipboard for the later Railway variable. Do not add a second copy to a file in the repository.

## Build and deploy

From the repository root in PowerShell, after the draft PR has been reviewed and the branch is checked out:

```powershell
.\scripts\deploy-clamav-gateway.ps1 -ProjectId YOUR_GOOGLE_CLOUD_PROJECT_ID
```

The script first enables the Cloud Run, Artifact Registry, Cloud Build, Secret Manager and IAM APIs. It then builds the gateway image with Cloud Build, creates a dedicated runtime service account, grants it access only to the scanner secret, deploys the Cloud Run service, and enables platform-level HTTPS invocation. The gateway itself still requires the random bearer token. The script does not configure Railway or enable CV uploads.

ClamAV listens on port 3310 on the instance network interface; this sidecar port is not exposed as Cloud Run ingress. The Cloud Run manifest deliberately does not declare a container dependency or startup probe for ClamAV: the official image can wait up to 1,800 seconds for `clamd` to initialize, while Cloud Run service startup probes are capped at 600 seconds. The gateway starts independently and exposes `/startupz` only to report that its HTTP process is listening. Its `/healthz` endpoint still requires a successful ClamAV PING, and the gateway's Cloud Run readiness probe uses `/healthz` to stop routing new traffic while ClamAV is unavailable. `/v1/scan` independently requires a valid, fresh ClamAV VERSION response. Cloud Run can route an initial request before the first readiness result; any such request during initialization receives a fail-closed `503 { "result": "unavailable" }`. No file is treated as clean or persisted on that path. This avoids making the ingress process restart just because the antivirus sidecar is still loading. Do not set `CLAMD_CONF_EnableVersionCommand`, which is not a supported `clamd.conf` directive in the pinned image. The gateway fails closed whenever the sidecar cannot provide a fresh, valid scan verdict. The service is bounded to one instance and one concurrent request, with 512 MiB for the gateway and 4 GiB for ClamAV (4.5 GiB total per instance). The gateway allows up to 3 seconds for the ClamAV version/freshness check and 35 seconds for the actual stream scan. The Meridian web client waits up to 45 seconds for the gateway, while Cloud Run enforces a 60-second request deadline. This ordering gives the gateway time to return a fail-closed verdict before the platform terminates the request; it does not relax the database freshness, authentication, or malware verdict requirements. No minimum instance is configured, so Cloud Run can scale it to zero. The `run.googleapis.com/cpu-throttling: false` setting selects **instance-based billing** so FreshClam can update signatures between requests. An instance is billed for its full lifetime, including idle time, and may be terminated after up to 15 minutes idle. Google's current instance-based Cloud Run free tier includes 240,000 vCPU-seconds and 450,000 GiB-seconds per month, shared across Cloud Run use under the billing account. At 4.5 GiB, this service's RAM allocation corresponds to about 100,000 active instance-seconds (27.8 hours) before other Cloud Run usage is counted. Usage beyond the free tier, networking, other services, or storage may still incur charges; the free-trial credit is not a hard spend cap.

## After deployment

Get the Cloud Run URL. Use `gcloud.cmd` directly so this works even when PowerShell script execution is restricted:

```powershell
$GcloudCommand = (Get-Command -Name "gcloud.cmd" -CommandType Application -ErrorAction SilentlyContinue).Source
if (-not $GcloudCommand) {
  $GcloudCommand = Join-Path $env:LOCALAPPDATA "Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"
}
if (-not (Test-Path -LiteralPath $GcloudCommand -PathType Leaf)) {
  throw "Google Cloud CLI wrapper gcloud.cmd was not found."
}
& $GcloudCommand run services describe meridian-clamav-gateway --project meridian-cv-scanner --region europe-west1 --format="value(status.url)"
```

Before connecting Railway, verify the Cloud Run gateway directly. The smoke test sends a small clean sample and the standard EICAR antivirus test string directly to the scanner; it does not upload to Supabase or store any file.

In PowerShell, use the token already in your clipboard:

```powershell
$GcloudCommand = (Get-Command -Name "gcloud.cmd" -CommandType Application -ErrorAction SilentlyContinue).Source
if (-not $GcloudCommand) {
  $GcloudCommand = Join-Path $env:LOCALAPPDATA "Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"
}
if (-not (Test-Path -LiteralPath $GcloudCommand -PathType Leaf)) {
  throw "Google Cloud CLI wrapper gcloud.cmd was not found."
}
$env:CV_SCANNER_URL = (& $GcloudCommand run services describe meridian-clamav-gateway --project meridian-cv-scanner --region europe-west1 --format="value(status.url)").Trim()
$env:CV_SCANNER_TOKEN = Get-Clipboard
node .\scripts\verify-clamav-gateway.mjs
Remove-Item Env:\CV_SCANNER_TOKEN
```

The test must report a 401 for a missing token, a clean verdict for the clean sample, and an infected verdict for EICAR. If any test fails, do not connect the scanner to Railway or enable CV uploads.

Set the HTTPS origin (without a path) and the same 64-character secret in the Railway **staging** web service:

- `CV_SCANNER_URL=https://...run.app`
- `CV_SCANNER_TOKEN=<same random token>`

Keep the existing private Railway parser variables unchanged:

- `CV_PARSER_HOST=cv-parser.railway.internal`
- `CV_PARSER_PORT=8081`
- `CV_PARSER_TOKEN=<parser-only secret>`

Do not copy the scanner token into `CV_PARSER_TOKEN`, and do not expose ClamAV TCP port 3310.

## Required live verification before enabling uploads

1. Confirm Cloud Run's gateway and ClamAV containers become healthy.
2. Check missing/wrong bearer token returns HTTP 401.
3. Confirm clean data returns exactly `{ "result": "clean" }`.
4. Scan the standard EICAR test file; it must return `{ "result": "infected" }` and must never be stored.
5. Confirm an outdated database, timeout, malformed response, oversized request and stopped sidecar return `unavailable`.
6. Confirm the scanner gateway logs contain no file bytes, extracted text or token.
7. Complete the existing `CV_SECURITY.md` checklist against Railway staging and Supabase staging.

Do not turn on CV uploads or invite beta users until all checks pass. No production service or database should be changed as part of this deployment.
