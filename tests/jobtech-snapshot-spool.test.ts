import { describe, expect, it, vi } from 'vitest';
import { spoolJobtechSnapshotResponse } from '../src/lib/jobs/worker';

describe('JobTech snapshot response spooling', () => {
  it('drains the response into an ephemeral file and replays identical bytes', async () => {
    const encoder = new TextEncoder();
    const chunks = ['{\"id\":\"one\"}\\n', '{\"id\":\"two\"}\\n'].map((value) => encoder.encode(value));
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

    await expect(spooled.response.text()).resolves.toBe('{\"id\":\"one\"}\\n{\"id\":\"two\"}\\n');
    expect(spooled.responseBytes).toBe(encoder.encode('{\"id\":\"one\"}\\n{\"id\":\"two\"}\\n').byteLength);
    expect(onChunk).toHaveBeenCalledTimes(2);
    await expect(spooled.cleanup()).resolves.toBeUndefined();
    await expect(spooled.cleanup()).resolves.toBeUndefined();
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
