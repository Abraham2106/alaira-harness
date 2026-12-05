#!/usr/bin/env bash
# Run in a disposable Linux CI checkout after its locked dependencies are built.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"
destination="${1:?new build context required}"
[[ ! -e "$destination" ]]
mkdir -p -- "$destination/sdk"
cd "$root"
cp -a apps packages vendor node_modules native package.json tsconfig*.json "$destination/sdk/"
mkdir -p "$destination/sdk/alaira-core/hosts-patches"
cp alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs "$destination/sdk/alaira-core/hosts-patches/"
sdk="$destination/sdk/packages/sdk/server/src"
node alaira-core/test/hosts/build-private-model-sdk-overlay.mjs "$sdk/index.ts" "$sdk/private-model-sdk-fixture.ts"
cp alaira-core/test/hosts/private-model-keyless-adapter.mjs "$sdk/"
cp apps/cli/src/sdk-source.cordis.patch.yml "$destination/sdk/private-model-fixture.patch.yml"
cat > "$destination/sdk/bin.mjs" <<'ENTRY'
process.env.TSX_TSCONFIG_PATH = '/opt/alaira/dsh/apps/cli/tsconfig.json'
await import('./node_modules/tsx/dist/esm/index.mjs')
// The source CLI auto-runs only when it is the process entrypoint.
const { runCli } = await import('./apps/cli/src/bin.ts')
await runCli()
ENTRY
cat > "$destination/sdk/audit.patch.yml" <<'PATCH'
- id: sdk-jsonrpc-server
  disabled: true
- id: schedule
  disabled: true
- id: tool-plugin-manager
  disabled: true
- id: plugin-manager
  disabled: true
- id: session-log-deepseek
  config:
    enabled: false
- insert:
    - id: r2-ci-audit
      name: /opt/alaira/dsh/packages/alaira/audit/src/index.ts
      config:
        path: /work/policy.sqlite
        maxRecords: 100
    - id: r2-ci-tool-policy
      name: /opt/alaira/dsh/packages/alaira/tool-policy/src/index.ts
      config:
        revision: r2-keyless-fixture
        classes: {}
    - id: r2-ci-admission
      name: /opt/alaira/dsh/alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs
    - id: r2-ci-sdk
      name: /opt/alaira/dsh/packages/sdk/server/src/private-model-sdk-fixture.ts
      inject: [sdkAppStartup, loader, sdkEvaluationPolicy, llm]
      config:
        requireEvaluationPolicy: true
PATCH
cat > "$destination/Dockerfile" <<'DOCKER'
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
ENV DSH_TELEMETRY_DISABLED=1
COPY sdk/ /opt/alaira/dsh/
DOCKER
