# Mission013 — Test Results

Exact commands, timestamps, exit codes, and results. All commands were run in
`/home/user/meridian` on branch `arena/260b01b3-meridian` @
`99017ee9ac2119e3680400809bf65040892c68ff`. Timestamps are UTC. Exit codes are
the **actual** exit codes of the named command (no downstream-pipe masking).

## Prerequisites

- `npm ci` — completed successfully (382 packages installed); `vitest` and
  local toolchains present.
- Baseline captured before any work: engine SHA256
  `f2c038d0…` (unchanged); migrations 40 files, digest
  `f7395af0…` (unchanged); full filesystem inventory of 1,109 files.

## 1. Validation suite (baseline + final — unchanged, no code changes)

| # | Command | Exit code | Result | Log |
| --- | --- | --- | --- | --- |
| 1 | `./node_modules/.bin/tsc --noEmit` | **0** | Type checking clean | `checkpoints/mission13/validation-logs/01-typecheck.txt` |
| 2 | `./node_modules/.bin/eslint .` | **0** | Lint clean | `…/02-eslint.txt` |
| 3 | `./node_modules/.bin/vitest run` | **0** | **565 tests / 53 files passed** | `…/03-vitest-full.txt` |
| 4 | `./node_modules/.bin/next build` | **0** | Build succeeded, **32 routes** | `…/04-next-build.txt` |

### Targeted regression sets

| # | Command | Exit code | Result | Log |
| --- | --- | --- | --- | --- |
| 5 | `vitest run` (Mission006 + Mission007 files) | **0** | **377 tests / 12 files passed** | `…/m006-m007-regression.txt` |
| 6 | `vitest run` (integration-specific files) | **0** | **94 tests / 20 files passed** | `…/integration-tests.txt` |

Integration-specific files (set 6): `cv`, `cv-scan-actions`, `cv-extraction-gate`,
`malware-scan`, `isolated-parser`, `readiness`, `ingestion-worker`,
`ingestion-monitoring`, `google-integration`, `google-store`, `google-callback`,
`microsoft-integration`, `microsoft-store`, `microsoft-callback`, `billing`,
`webhook`, `ai`, `ai-usage`, `docx`, `pdf`.

## 2. Integration configuration readiness (actual environment)

| # | Command | Exit code | Result | Log |
| --- | --- | --- | --- | --- |
| 7 | `tsx -e "import {readiness} from './src/lib/readiness.ts'; …"` | **0** | All integrations **`not configured`**; Google/Microsoft sign-in `not implemented` | `…/readiness-probe.txt` |

Readiness probe output (var **names** only; no values):

```
Supabase            | required=true  | not configured | missing=[NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY]
Groq                | required=false | not configured | missing=[GROQ_API_KEY,GROQ_MODEL]
OpenAI              | required=false | not configured | missing=[OPENAI_API_KEY,OPENAI_MODEL]
Anthropic           | required=false | not configured | missing=[ANTHROPIC_API_KEY,ANTHROPIC_MODEL]
Google AI           | required=false | not configured | missing=[GOOGLE_API_KEY,GOOGLE_MODEL]
Stripe              | required=false | not configured | missing=[STRIPE_SECRET_KEY,STRIPE_WEBHOOK_SECRET,SUPABASE_SERVICE_ROLE_KEY,NEXT_PUBLIC_APP_URL]
Job ingestion worker| required=true  | not configured | missing=[SUPABASE_SERVICE_ROLE_KEY,NEXT_PUBLIC_SUPABASE_URL]
CV malware scanner  | required=true  | not configured | missing=[CV_SCANNER_SOCKET]
CV parser service   | required=true  | not configured | missing=[CV_PARSER_SOCKET]
Google Gmail/Calendar | required=false | not configured | missing=[GOOGLE_OAUTH_CLIENT_ID,GOOGLE_OAUTH_CLIENT_SECRET,INTEGRATION_ENCRYPTION_KEY,SUPABASE_SERVICE_ROLE_KEY,NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_APP_URL]
Microsoft Outlook/Calendar | required=false | not configured | missing=[MICROSOFT_OAUTH_CLIENT_ID,MICROSOFT_OAUTH_CLIENT_SECRET,INTEGRATION_ENCRYPTION_KEY,SUPABASE_SERVICE_ROLE_KEY,NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_APP_URL]
Google / Microsoft sign-in | required=false | not implemented | missing=[-]
```

## 3. Live integration tests — execution classification

For each live integration test, the classification is explicit. **No live
external integration test was executed** because configuration and network
egress are absent.

| Integration | Test executed successfully | Test failed | Not possible (config/auth missing) | Code inspected, not live-tested |
| --- | --- | --- | --- | --- |
| Supabase auth | — | — | ✅ (no Supabase/egress) | ✅ |
| Supabase DB | — | — | ✅ (no Supabase) | ✅ |
| AI providers | — | — | ✅ (no keys/egress) | ✅ |
| SMTP / email | — | — | N/A — **not implemented** | ✅ |
| Job-board connectors | — | — | ✅ (no egress/board config) | ✅ |
| Google OAuth | — | — | ✅ (no OAuth creds/egress) | ✅ |
| Microsoft OAuth | — | — | ✅ (no OAuth creds/egress) | ✅ |
| Stripe | — | — | ✅ (no Stripe keys/egress) | ✅ |
| CV upload/storage/parser | ✅ **local boundary protocol** (real Unix sockets/process) | — | ✅ hosted-storage e2e (no Supabase) | ✅ |

**Local live boundary tests that PASSED (real code path executed):**

- **CV malware scanner** — real Unix-socket ClamAV INSTREAM server: `clean`
  accepted; `FOUND` → `infected`; unknown/timeout/absent → `unavailable`
  (fail-closed). (`tests/malware-scan.test.ts`)
- **CV isolated parser** — real parser process over a Unix socket: synthetic
  DOCX extracted; invalid/unavailable → fail-closed. (`tests/isolated-parser.test.ts`)

These are genuine local executions of the production code path — **not** mock
substitutes and **not** claims that the hosted services are operational.

## 4. Network-egress evidence (why live external tests are blocked)

| # | Command | Exit code | Result |
| --- | --- | --- | --- |
| 8 | `curl -sS -m 8 https://api.groq.com/openai/v1/models` | **35** (SSL) | `SSL_ERROR_SYSCALL` — unreachable |
| 9 | `curl -sS -m 8 https://api.supabase.co` | **6** (DNS) | `Could not resolve host` — unreachable |

Sandbox egress is restricted to `github.com`, `codeload.github.com`,
`api.github.com`, `registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`.

## 5. Failures

- **No test failures.** All executed tests passed.
- **No unrelated vulnerability was suppressed or fixed** to clean up this
  report. The known `cross-spawn` critical transitive dependency
  (`npm audit --audit-level=high` exit 1) from Mission008 remains **unfixed and
  out of scope** for Mission013; it is recorded accurately and not touched.

## 6. Integrity of evidence

- No command's success was inferred from the exit code of `tail`, `grep`, or
  another downstream command. Exit codes above are from the named commands.
- Validation logs are stored in `checkpoints/mission13/validation-logs/` and
  hashed in `MANIFEST.sha256`.
