# Pre-Mission007-Integration — Full Project Backup

**Purpose:** Immutable recovery-point snapshot of the Meridian project captured
immediately before any Mission 007 (Mission 006 engine integration into the production
matching workflow) work begins.

**Task type:** BACKUP-ONLY. No source code, tests, configuration, migrations, or
documentation were modified to produce this snapshot.

**Captured:** 2026-12-03 (UTC)
**Branch:** `arena/260b01b3-meridian` @ `99017ee9ac2119e3680400809bf65040892c68ff`

## Contents

- `baseline/` — pre-work baseline metadata
  - `branch-and-commit.txt` — branch, HEAD, date
  - `git-status.txt` — full porcelain git status and tracked-file count
  - `filesystem-inventory.txt` — complete filesystem inventory (503 files)
  - `pre-work-hashes.txt` — SHA256 of every backed-up file (repo-root-relative)
  - `environment-versions.txt` — Node/npm versions, package.json summary, lockfile SHA256
  - `migration-inventory.txt` — 40 Supabase migrations, per-file + canonical content digest
  - `checkpoint-archive-inventory.txt` — every pre-existing checkpoint/evidence archive, size + SHA256
- `project/` — complete mirror of the repository working tree (503 files)
- `MANIFEST.sha256` — SHA256 for every file in this directory (all entries except MANIFEST itself)

## What is included

A complete, self-contained mirror of the repository working tree, including every
tracked and untracked file present at capture time:

- Complete application source (`src/`), all components and utilities
- All tests (`tests/`)
- All documentation (`docs/`, root-level `*.md`)
- Crawler / board-connector source and project scripts (`scripts/`, `services/`)
- Supabase configuration and local migration files (`supabase/`)
- Package manifests and lockfiles (`package.json`, `package-lock.json`)
- TypeScript, Next.js, ESLint, Vitest and other config (`tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.mts`, `.nvmrc`)
- Mission 006 engine source and regression tests
- Existing checkpoints and review evidence (`checkpoints/`, `recovery-06zc/`, `review-package/`, `mission06-review-archive.zip`)
- GitHub workflow (`.github/`)
- Safe environment template (`.env.example`)

## Excluded categories and reasons

| Excluded category | Reason |
| --- | --- |
| `node_modules/` | Installed third-party dependencies; reconstructible from `package.json` + `package-lock.json`. Not present in this checkout at capture time. |
| `.next/` | Next.js build output; generated, reconstructible via `npm run build`. Not present at capture time. |
| Temporary build caches | Generated artifacts; not part of the source tree. None present at capture time. |
| `.git/` (Git internals) | Version-control internals; the working tree is the snapshot. Branch/commit recorded in `baseline/branch-and-commit.txt`. |
| `.env.local` and any file containing actual secrets/credentials | Must not be archived. **No `.env.local` or real-secret file was present at capture time.** |
| API keys, passwords, access tokens, private credentials, personal data | Must not be archived. None found in the working tree; `src/lib/auth-credentials.ts` contains password-validation logic only (no values). |

No excluded secret was replaced with a fabricated value. The safe template `.env.example`
(values are placeholders) is included.

## Integrity

- `MANIFEST.sha256` lists a SHA256 for every file in this directory.
- Verified by extracting the archive into a fresh temporary directory and checking every
  manifest entry (see the verification log / final report).
- Archive is immutable after final verification; any change requires rebuild + re-verify.

## Reproducing verification

```
unzip -q checkpoints/pre-mission007-integration.zip -d /tmp/pm07_verify
cd /tmp/pm07_verify/pre-mission007-integration
sha256sum -c MANIFEST.sha256
```
