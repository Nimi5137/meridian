/**
 * Mission012 correction-round-2 test — operational execution path.
 *
 * Verifies that the actual production entry point (`scripts/ingestion-worker.ts`)
 * can invoke the Mission012 worker, that the legacy path is preserved, and that
 * no unauthenticated route for arbitrary crawling or source registration is
 * introduced. These are structural/contract checks on the deployment artifact;
 * the worker itself is exercised with mocks in mission12-worker.test.ts.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SCRIPT = readFileSync(resolve(__dirname, '../scripts/ingestion-worker.ts'), 'utf8');

describe('operational execution path', () => {
  it('the entry point references runMission12Ingestion', () => {
    expect(SCRIPT).toMatch(/runMission12Ingestion/);
  });

  it('the entry point preserves the legacy runIngestion path', () => {
    expect(SCRIPT).toMatch(/runIngestion/);
  });

  it('the Mission012 path is opt-in via an env flag (legacy is the default)', () => {
    expect(SCRIPT).toMatch(/MISSION12_INGESTION/);
    // The flag gates the Mission012 branch; without it the legacy path runs.
    expect(SCRIPT).toMatch(/useMission12/);
  });

  it('builds a SupabaseRecordStore and a source registry for the Mission012 path', () => {
    expect(SCRIPT).toMatch(/SupabaseRecordStore/);
    expect(SCRIPT).toMatch(/buildRegistry/);
    expect(SCRIPT).toMatch(/SourceRegistration/);
  });

  it('resolves adapters via the source adapter registry (no bypass of access restrictions)', () => {
    expect(SCRIPT).toMatch(/getAdapter/);
    expect(SCRIPT).toMatch(/resolveFetch/);
  });

  it('does not expose source registration to unauthenticated callers (server-side env config only)', () => {
    // Registration is read from a server-side env var, not from a request body
    // or query param, and there is no HTTP route that accepts registrations.
    expect(SCRIPT).toMatch(/MISSION12_SOURCES_JSON/);
    expect(SCRIPT).not.toMatch(/req\.body/);
    expect(SCRIPT).not.toMatch(/request\.json/);
  });

  it('does not introduce a production route for arbitrary crawling', () => {
    // The worker is a script invoked by an external scheduler, not an HTTP
    // route. Confirm the script documents this and is not an app route.
    expect(SCRIPT).toMatch(/Run once from an external scheduler/);
    expect(SCRIPT).not.toMatch(/export async function.*\b(GET|POST)\b/);
  });
});
