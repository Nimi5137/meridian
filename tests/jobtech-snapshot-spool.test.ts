import { describe, expect, it, vi } from 'vitest';
import { resolveJobtechSnapshotMaxResponseBytes, spoolJobtechSnapshotResponse } from '../src/lib/jobs/worker';

describe('JobTech snapshot response spooling', () => {
  it('defaults the full snapshot cap to 512 MiB and clamps operator overrides', () => {
    const hardLimit = 512 * 1024 * 1024;
    expect(resolveJobtechSnapshotMaxResponseBytes(undefined)).toBe(hardLimit);
    expect(resolveJobtechSnapshotMaxResponseBytes('268435456')).toBe(256 * 1024 * 1024);
    expect(resolveJobtechSnapshotMaxResponseBytes(String(hardLimit + 1))).toBe(hardLimit);
    expect(resolveJobtechSnapshotMaxResponseBytes('not-a-number')).toBe(hardLimit);
  });

  it('drains the response into an ephemeral file and replays identical bytes', async () => {
    const encoder = new TextEncoder();
    const newline = String.fromCharCode(10);
    const expected = `{"id":"one"}${newline}{"id":"two"}${newline}`;
    const chunks = [expected.slice(0, expected.indexOf(newline) + 1), expected.slice(expected.indexOf(newline) + 1)]
      .map((value) => encoder.encode(value));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const onChunk = vi.fn();
    const spooled = await spoolJobtechSnapshotResponse(
      new Response(body, { status: 200, headers: { 'content-type': 'application/jsonl' } }),
      1024,
      onChunk,
    );

    await expect(spooled.response.text()).resolves.toBe(expected);
    expect(spooled.responseBytes).toBe(encoder.encode(expected).byteLength);
    expect(onChunk).toHaveBeenCalledTimes(2);
    await expect(spooled.cleanup()).resolves.toBeUndefined();
    await expect(spooled.cleanup()).resolves.toBeUndefined();
  });

  it('rejects a declared Content-Length above the configured limit before reading the body', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }), {
      headers: { 'content-length': '9' },
    });

    await expect(spoolJobtechSnapshotResponse(response, 8)).rejects.toThrow(/byte limit/);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the streamed response exceeds the spool byte limit', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('123456789'));
        controller.close();
      },
    });
    await expect(spoolJobtechSnapshotResponse(new Response(body), 8)).rejects.toThrow(/byte limit/);
  });

  it('rejects unsuccessful or bodyless responses before creating a spool', async () => {
    await expect(spoolJobtechSnapshotResponse(new Response('unavailable', { status: 503 }), 1024)).rejects.toThrow(/HTTP 503/);
    await expect(spoolJobtechSnapshotResponse(new Response(null, { status: 200 }), 1024)).rejects.toThrow(/no streaming response body/);
  });
});
