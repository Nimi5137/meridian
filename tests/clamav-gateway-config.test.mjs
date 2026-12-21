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
    // VERSION is part of clamd's protocol; this image rejects EnableVersionCommand as an unknown config directive.
    expect(service).not.toContain('CLAMD_CONF_EnableVersionCommand');
    expect(service).toContain('namespace: PROJECT_NUMBER');
    expect(service).toMatch(/CLAMD_CONF_TCPAddr[\s\S]*?value: 0\.0\.0\.0/);
    const sidecar = service.split('        - name: clamav\n')[1];
    expect(sidecar).toBeTruthy();
    expect(sidecar).not.toMatch(/^\s+ports:/m);
    // Do not bind the sidecar's image initialization to Cloud Run's 600-second startup-probe ceiling.
    expect(sidecar).not.toMatch(/startupProbe:/);
    expect(sidecar).not.toMatch(/livenessProbe:/);
  });

  it('limits the ClamAV stream size to just above the application upload cap', () => {
    expect(service).toMatch(/CLAMD_CONF_StreamMaxLength[\s\S]*?value: "5M"/);
    expect(service).toMatch(/FRESHCLAM_CHECKS[\s\S]*?value: "24"/);
    expect(service).toMatch(/CLAMD_CONF_ConcurrentDatabaseReload[\s\S]*?value: "no"/);
  });

  it('keeps Cloud Run concurrency, scaling and memory bounded', () => {
    expect(service).toContain('autoscaling.knative.dev/maxScale: "1"');
    expect(service).toContain('containerConcurrency: 1');
    expect(service).toContain('run.googleapis.com/cpu-throttling: "false"');
    expect(service).toMatch(/memory: 512Mi/);
    expect(service).toMatch(/memory: 4Gi/);
  });

  it('keeps scan, client and Cloud Run deadlines in the correct order', () => {
    expect(gateway.match(/timeoutMs = 35_000/g)).toHaveLength(2);
    expect(client).toMatch(/timeoutMs = 45_000/);
    expect(verifier).toContain('AbortSignal.timeout(45_000)');
    expect(service).toMatch(/timeoutSeconds: 60/);
  });

  it('starts the gateway independently and preserves ClamAV-dependent health checks', () => {
    expect(service).not.toContain('run.googleapis.com/container-dependencies');
    expect(service).toMatch(/name: scanner-gateway[\s\S]*?startupProbe:[\s\S]*?httpGet:[\s\S]*?path: \/startupz/);
    expect(service).toMatch(/name: scanner-gateway[\s\S]*?readinessProbe:[\s\S]*?httpGet:[\s\S]*?path: \/healthz/);
    expect(gateway).toContain("pathname === '/startupz'");
    expect(gateway).toContain("pathname === '/healthz'");
    expect(gateway).toContain("await pingClamd(clamavPort)");
    expect(gateway).toContain("await clamdCommand('zVERSION\\0'");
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
    expect(deployScript).toContain('Get-Command -Name "gcloud.cmd"');
    expect(deployScript).toContain('Join-Path $env:LOCALAPPDATA "Google\\Cloud SDK\\google-cloud-sdk\\bin\\gcloud.cmd"');
    expect(deployScript).toContain('& $GcloudCommand projects describe $ProjectId');
    expect(deployScript).toContain('& $GcloudCommand secrets versions list $SecretName');
    expect(deployScript).toContain('$PSNativeCommandUseErrorActionPreference = $false');
    expect(deployScript).not.toMatch(/(?<![&\\w])gcloud\\s+(?:config|projects|services|secrets|iam|builds|run)\\b/);
  });
});
