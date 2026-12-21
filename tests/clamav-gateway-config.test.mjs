import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const service = readFileSync(new URL('../cloudrun/clamav/service.yaml', import.meta.url), 'utf8');
const deployScript = readFileSync(new URL('../scripts/deploy-clamav-gateway.ps1', import.meta.url), 'utf8');
const gateway = readFileSync(new URL('../services/clamav-gateway/server.mjs', import.meta.url), 'utf8');
const client = readFileSync(new URL('../src/lib/cv/malware-scan.ts', import.meta.url), 'utf8');
const verifier = readFileSync(new URL('../scripts/verify-clamav-gateway.mjs', import.meta.url), 'utf8');

describe('Cloud Run ClamAV deployment configuration', () => {
  it('pins the supported 1.4 LTS image and binds ClamAV on the private sidecar network without publishing its port', () => {
    expect(service).toContain('image: clamav/clamav:1.4.7');
    expect(service).toContain('namespace: PROJECT_NUMBER');
    expect(service).toMatch(/CLAMD_CONF_TCPAddr[\s\S]*?value: 0\.0\.0\.0/);
    const sidecar = service.split('        - name: clamav\n')[1];
    expect(sidecar).toBeTruthy();
    expect(sidecar).not.toMatch(/^\s+ports:/m);
    expect(sidecar).not.toMatch(/^\s+startupProbe:/m);
    expect(sidecar).not.toMatch(/^\s+livenessProbe:/m);
  });

  it('limits the ClamAV stream size to just above the application upload cap', () => {
    expect(service).toMatch(/CLAMD_CONF_StreamMaxLength[\s\S]*?value: "5M"/);
    expect(service).toMatch(/FRESHCLAM_CHECKS[\s\S]*?value: "24"/);
    expect(service).toMatch(/CLAMD_CONF_ConcurrentDatabaseReload[\s\S]*?value: "no"/);
    // EnableReloadCommand was added in ClamAV 1.5.0; the pinned 1.4.7 LTS image supports RELOAD by default.
    expect(service).not.toContain('CLAMD_CONF_EnableReloadCommand');
  });

  it('keeps Cloud Run concurrency, scaling and memory bounded', () => {
    expect(service).toContain('autoscaling.knative.dev/maxScale: "1"');
    expect(service).toContain('containerConcurrency: 1');
    expect(service).toContain('run.googleapis.com/cpu-throttling: "false"');
    expect(service).toMatch(/memory: 512Mi/);
    expect(service).toMatch(/memory: 4Gi/);
  });

  it('starts the gateway independently and separates process startup from ClamAV readiness', () => {
    expect(service).not.toContain('run.googleapis.com/container-dependencies');
    expect(service).toMatch(/name: scanner-gateway[\s\S]*?startupProbe:[\s\S]*?httpGet:[\s\S]*?path: \/startup/);
    expect(service).toMatch(/name: scanner-gateway[\s\S]*?readinessProbe:[\s\S]*?httpGet:[\s\S]*?path: \/health/);
    expect(service).not.toMatch(/name: clamav[\s\S]*?startupProbe:/);
    expect(gateway).toContain("pathname === '/startup'");
    expect(gateway).toContain("pathname === '/health'");
    expect(gateway).not.toContain("pathname === '/healthz'");
    expect(gateway).not.toContain("pathname === '/startupz'");
  });

  it('keeps scan, reload, client and Cloud Run deadlines in order', () => {
    expect(gateway.match(/timeoutMs = 20_000/g)).toHaveLength(2);
    expect(gateway).toContain("reloadTimeoutMs = Number(process.env.CLAMD_RELOAD_TIMEOUT_MS || '30000')");
    expect(client).toMatch(/timeoutMs = 59_000/);
    expect(verifier).toContain('AbortSignal.timeout(59_000)');
    expect(service).toMatch(/timeoutSeconds: 60/);
  });

  it('uses the selected region consistently for the image and Cloud Run service', () => {
    expect(service).toContain('image: PROJECT_REGION-docker.pkg.dev/PROJECT_ID/meridian-services/clamav-gateway:IMAGE_TAG');
    expect(deployScript).toContain('.Replace("PROJECT_REGION", $Region)');
    expect(deployScript).toContain("if ($Region -notmatch '^[a-z]+(?:-[a-z]+)+[0-9]+$')");
  });

  it('uses the Windows gcloud.cmd shim instead of the PowerShell script launcher', () => {
    expect(deployScript).toContain('Get-Command -Name "gcloud.cmd"');
    expect(deployScript).toContain('$GcloudCommandInfo.Source');
    expect(deployScript).toContain('function Invoke-Gcloud');
    expect(deployScript).toContain('& $script:Gcloud @GcloudArgs 2> $stderrPath');
    expect(deployScript).toContain('[System.IO.File]::ReadAllText($stderrPath)');
    expect(deployScript).toContain('Write-Host "gcloud error output:"');
    expect(deployScript).toContain('$script:GcloudExitCode = $LASTEXITCODE');
    expect(deployScript).toContain('Invoke-Gcloud @EnableApiArgs');
  });

  it('rejects invalid project IDs before building or deploying', () => {
    expect(deployScript).toContain("if ($ProjectId -notmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$')");
  });

  it('creates the Artifact Registry Docker repository when it is missing and verifies its format', () => {
    expect(deployScript).toContain('Invoke-Gcloud artifacts repositories describe $RepositoryName --location $Region');
    expect(deployScript).toContain('Invoke-Gcloud artifacts repositories create $RepositoryName --repository-format=docker --location $Region');
    expect(deployScript).toContain('$RepositoryFormat.Trim() -ne "DOCKER"');
    expect(deployScript).toContain('$($RepositoryName)/clamav-gateway:$($ImageTag)');
  });

  it('enables the required APIs before attempting deployment', () => {
    for (const api of [
      'run.googleapis.com',
      'artifactregistry.googleapis.com',
      'cloudbuild.googleapis.com',
      'secretmanager.googleapis.com',
      'iam.googleapis.com',
    ]) {
      expect(deployScript).toContain(api);
    }
    expect(deployScript).toContain('Invoke-Gcloud projects describe $ProjectId');
    expect(deployScript).toContain('$ProjectNumber');
    expect(deployScript).toContain('Invoke-Gcloud secrets versions list $SecretName');
  });
});
