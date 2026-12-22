import { describe, expect, it, vi } from 'vitest';
import { streamJobtechSnapshotResponse } from '../src/lib/jobs/jobtech-stream';

function ad(id: string) {
  return {
    id,
    headline: `Data Engineer ${id}`,
    employer: { name: 'Example AB' },
    description: { text: 'Build data pipelines with Python and SQL.' },
    webpage_url: `https://example.com/jobs/${id}`,
    publication_date: '2026-12-01T09:00:00',
  };
}

function responseFromChunks(chunks: string[]) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/jsonl' } });
}

describe('JobTech JobStream snapshot streaming parser', () => {
  it('parses JSONL split across transport chunks and commits bounded batches in order', async () => {
    const lines = Array.from({ length: 205 }, (_, i) => JSON.stringify(ad(String(i + 1))));
    const full = `${lines.join('\n')}\n`;
    const chunks = [full.slice(0, 173), full.slice(173, 8192), full.slice(8192, 16384), full.slice(16384)];
    const onBatch = vi.fn(async (_batch: Array<{ id?: string }>) => {});
    const result = await streamJobtechSnapshotResponse(responseFromChunks(chunks), {
      verifiedAt: '2026-12-22T10:00:00.000Z',
      batchSize: 100,
      maxRecords: 300,
      onBatch,
    });

    expect(result).toMatchObject({
      complete: true, reason: null, recordsSeen: 205, imported: 205, skipped: 0, batchesCommitted: 3,
    });
    expect(onBatch).toHaveBeenCalledTimes(3);
    expect(onBatch.mock.calls.map(([batch]) => batch.length)).toEqual([100, 100, 5]);
    expect(onBatch.mock.calls[0][0][0]).toMatchObject({ id: '1', source_id: 'jobtech_stream' });
    expect(onBatch.mock.calls[2][0][4]).toMatchObject({ id: '205' });
  });

  it('marks a record cap as incomplete and never commits data beyond the cap', async () => {
    const onBatch = vi.fn(async (_batch: Array<{ id?: string }>) => {});
    const lines = [ad('1'), ad('2'), ad('3')].map((item) => JSON.stringify(item));
    const result = await streamJobtechSnapshotResponse(responseFromChunks([`${lines.join('\n')}\n`]), {
      verifiedAt: '2026-12-22T10:00:00.000Z',
      batchSize: 1,
      maxRecords: 2,
      onBatch,
    });
    expect(result.complete).toBe(false);
    expect(result.reason).toMatch(/record limit reached/);
    expect(result.recordsSeen).toBe(3);
    expect(result.imported).toBe(2);
    expect(onBatch).toHaveBeenCalledTimes(2);
  });

  it('fails closed on malformed JSONL instead of silently completing a partial snapshot', async () => {
    const onBatch = vi.fn(async (_batch: Array<{ id?: string }>) => {});
    const lines = `${JSON.stringify(ad('1'))}\n{not-json}\n`;
    await expect(streamJobtechSnapshotResponse(responseFromChunks([lines]), {
      verifiedAt: '2026-12-22T10:00:00.000Z', batchSize: 1, onBatch,
    })).rejects.toThrow(/malformed JSON Lines record/);
    expect(onBatch).toHaveBeenCalledTimes(1);
  });

  it('cancels a response that exceeds the byte ceiling without committing an incomplete batch', async () => {
    const onBatch = vi.fn(async (_batch: Array<{ id?: string }>) => {});
    const oversized = `${JSON.stringify(ad('1'))}\n${' '.repeat(2048)}`;
    const result = await streamJobtechSnapshotResponse(responseFromChunks([oversized]), {
      verifiedAt: '2026-12-22T10:00:00.000Z',
      batchSize: 100, maxResponseBytes: 1024, onBatch,
    });
    expect(result.complete).toBe(false);
    expect(result.reason).toMatch(/byte limit/);
    expect(result.imported).toBe(0);
    expect(onBatch).not.toHaveBeenCalled();
  });

  it('rejects a line larger than its per-record limit', async () => {
    const oversized = JSON.stringify({ ...ad('1'), description: { text: 'x'.repeat(2048) } });
    await expect(streamJobtechSnapshotResponse(responseFromChunks([`${oversized}\n`]), {
      verifiedAt: '2026-12-22T10:00:00.000Z', maxLineBytes: 1024, onBatch: async () => {},
    })).rejects.toThrow(/line exceeded the byte limit/);
  });

  it('reports unrecognized records so the caller cannot certify a complete snapshot', async () => {
    const lines = [JSON.stringify(ad('1')), JSON.stringify({ id: '2', headline: 'Missing required source fields' })];
    const result = await streamJobtechSnapshotResponse(responseFromChunks([`${lines.join('\n')}\n`]), {
      verifiedAt: '2026-12-22T10:00:00.000Z', onBatch: async () => {},
    });
    expect(result).toMatchObject({ complete: false, recordsSeen: 2, imported: 1, skipped: 1 });
    expect(result.reason).toMatch(/skipped 1/);
  });

  it('rejects an invalid verification timestamp and non-success HTTP response', async () => {
    await expect(streamJobtechSnapshotResponse(responseFromChunks([]), {
      verifiedAt: 'not-a-date', onBatch: async () => {},
    })).rejects.toThrow(/verification timestamp is invalid/);
    await expect(streamJobtechSnapshotResponse(new Response('unavailable', { status: 503 }), {
      verifiedAt: '2026-12-22T10:00:00.000Z', onBatch: async () => {},
    })).rejects.toThrow(/HTTP 503/);
  });
});
