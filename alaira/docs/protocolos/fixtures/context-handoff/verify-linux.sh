#!/usr/bin/env bash
# Usage from the root of a full checkout with Node 24 and installed dependencies:
# bash alaira/docs/protocolos/fixtures/context-handoff/verify-linux.sh
set -euo pipefail
node_bin=$(command -v node)
case "$("$node_bin" --version)" in v24.*) ;; *) echo 'Node 24 requerido' >&2; exit 1;; esac
vitest=node_modules/vitest/vitest.mjs
test -f "$vitest" || { echo 'Faltan dependencias de DSH en este checkout' >&2; exit 1; }
owned=$(mktemp -d)
trap 'rm -rf -- "$owned"' EXIT
mkdir "$owned/home" "$owned/tmp"
clean=(env -i "PATH=$(dirname "$node_bin"):/usr/bin:/bin" "HOME=$owned/home"
  "TMPDIR=$owned/tmp" CI=1 DSH_TELEMETRY_DISABLED=1 "$node_bin")
base=alaira/docs/protocolos/fixtures/context-handoff
headless=apps/cli/tests/profiles/headless/tests
"${clean[@]}" --version
"${clean[@]}" --test "$base/handoff.test.mjs" "$base/restart.test.mjs"
env -i "PATH=$(dirname "$node_bin"):/usr/bin:/bin" "HOME=$owned/home" "TMPDIR=$owned/tmp" \
  CI=1 DSH_TELEMETRY_DISABLED=1 ALAIRA_TEST_CONTEXT_HANDOFF=1 \
  "$node_bin" "$vitest" run --config config/vitest/vitest.expected.config.ts \
  --no-cache --maxWorkers=1 "$headless/alaira-handoff.expected.e2e.ts" \
  "$headless/workspace-context-resume.expected.e2e.ts" "$headless/semantic-checkpoint.expected.e2e.ts"
