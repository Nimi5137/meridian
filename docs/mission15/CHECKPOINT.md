# Mission015 — Checkpointing

## Purpose

Checkpoints make incremental sync recoverable. After each page of a
sync, the orchestrator persists the cursor via the `JobRepository` so a
crash mid-sync can resume from the last completed page.

## CheckpointRecord

```typescript
interface CheckpointRecord {
  scope: string;          // e.g. "ingestion:provider-id"
  cursorValue: string | null;
  cursorExhausted: boolean;
  recordsProcessed: number;
  updatedAt: string;
}
```

## Flow

1. Orchestrator loads the checkpoint for the provider scope before
   starting the fetch loop.
2. After each page, it saves the updated cursor and the cumulative
   `recordsProcessed` count.
3. On restart, the orchestrator resumes from the saved cursor.

## Adapter-level checkpoints

The adapter contract also exposes `getCheckpoint()` / `saveCheckpoint()`
so adapters that manage their own cursor state (e.g. provider-side
cursors) can persist directly. The orchestrator uses the repository
checkpoint for its own recovery tracking.

## Failure semantics

A checkpoint is saved AFTER the page is processed and persisted. If the
process crashes during page processing, the checkpoint still points to
the last fully-processed page, so the page is re-fetched (idempotently)
on restart.
