# Test Fixtures, Helpers, and Shared Utilities

**Finding:** There are **no** shared test fixtures, helpers, factories, mocks, or
snapshot files used by the Mission06 tests.

Every file under `tests/mission06-*.test.ts` (and `tests/match.test.ts`) is
**self-contained**. Each file:

- imports `describe`, `expect`, `it` from `vitest`;
- imports the engine functions directly from `../src/lib/jobs/match`;
- defines its own small local helpers inline (e.g. a local `ev(...)` wrapper around
  `buildCandidateEvidence`, and a local `one(...)` helper that asserts a single
  requirement was extracted).

These inline helpers are defined per-file and are not imported from a shared module.
There is no `__fixtures__/`, `__helpers__/`, `test-utils/`, or `vitest.setup` file in
the repository, and no snapshot files (`__snapshots__/`).

The full verbatim source of every test file — including its inline helpers — is
included in `../03-all-tests/` (as `*.test.ts.txt`).
