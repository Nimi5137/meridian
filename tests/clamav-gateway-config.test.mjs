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
    expect(sidecar).toMatch(/startupProbe:[\s\S]*?tcpSocket:[\s\S]*?port: 3310/);
    expect(sidecar).not.toMatch(/livenessProbe:/);
  });

  it('uses the default-enabled VERSION command supported by the pinned ClamAV 1.4.7 image', () => {
    const sidecar = service.split('        - name: clamav\n')[1];
    expect(sidecar).not.toContain('CLAMD_CONF_EnableVersionCommand');
    expect(gateway).toMatch(/clamdCommand\('zVERSION\\0'/);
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

  it('starts the ClamAV sidecar before the scanner gateway', () => {
    expect(service).toContain('run.googleapis.com/container-dependencies: \'{"scanner-gateway":["clamav"]}\'');
    expect(service).toMatch(/name: clamav[\s\S]*?startupProbe:[\s\S]*?tcpSocket:[\s\S]*?port: 3310/);
    expect(service).toMatch(/name: clamav[\s\S]*?failureThreshold: 60/);
    expect(service).toMatch(/name: scanner-gateway[\s\S]*?startupProbe:[\s\S]*?httpGet:[\s\S]*?path: \/healthz/);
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
    expect(deployScript).toContain('gcloud projects describe $ProjectId');
    expect(deployScript).toContain('$ProjectNumber');
    expect(deployScript).toContain('gcloud secrets versions list $SecretName');
  });
});
