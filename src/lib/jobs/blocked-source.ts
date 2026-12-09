/**
 * Mission012 — shared error type for sources that must not be fetched or
 * processed under the current authorization state. Kept in its own module so
 * adapter modules can import it without a circular dependency on the adapter
 * registry (`sources.ts`).
 */

export class BlockedSourceError extends Error {
  constructor(
    readonly source: string,
    message: string,
  ) {
    super(`${source}: ${message}`);
    this.name = 'BlockedSourceError';
  }
}
