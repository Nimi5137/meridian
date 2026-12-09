#!/usr/bin/env bash
# Mission012 review validation runner — captures exact exit codes (not piped).
set -u
cd /home/user/meridian
LOG=checkpoints/mission12/review/logs
mkdir -p "$LOG"

record() {
  local name="$1"; shift
  local cmd="$1"; shift
  {
    echo "### $name ###"
    echo "command: $cmd"
    echo "cwd: $(pwd)"
    echo "timestamp: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "node: $(node --version)"
    echo "--- output ---"
    eval "$cmd"
    local rc=$?
    echo "--- end output ---"
    echo "exit_code: $rc"
  } > "$LOG/$name.log" 2>&1
  echo "$name -> exit_code=$rc  ($LOG/$name.log)"
}

record typecheck       "./node_modules/.bin/tsc --noEmit"
record eslint          "./node_modules/.bin/eslint ."
record vitest-full     "./node_modules/.bin/vitest run"
record mission006      "./node_modules/.bin/vitest run tests/mission06-adversarial-suite.test.ts tests/mission06-bare-skill-conflicts.test.ts tests/mission06-canonical-contradiction.test.ts tests/mission06-context-separation.test.ts tests/mission06-evidence-guard.test.ts tests/mission06-negation-contractions.test.ts tests/mission06-requirement-extraction.test.ts tests/mission06-round3-skill-and-negation-scope.test.ts tests/mission06-round4-skill-level-attitude-compound.test.ts tests/mission06-round5-years-predicate-context.test.ts"
record mission007      "./node_modules/.bin/vitest run tests/mission07-integration.test.ts"
record match-test      "./node_modules/.bin/vitest run tests/match.test.ts"
record mission012      "./node_modules/.bin/vitest run tests/normalize.test.ts tests/lifecycle.test.ts tests/dedupe.test.ts tests/enrichment.test.ts tests/pipeline.test.ts tests/sources.test.ts tests/observability.test.ts tests/mission12-benchmark.test.ts"
record build           "./node_modules/.bin/next build"
record benchmark       "./node_modules/.bin/tsx scripts/mission12-benchmark.ts"

echo "ALL DONE"
