#!/usr/bin/env bash
# Offline build recipe for the audited SDK parity fixture. Requires a source checkout
# with already installed dependencies and a matching Linux x64 glibc native add-on.
set -euo pipefail
umask 077
if (( $# < 2 || $# > 3 )); then
  echo 'Usage: build-audited-dsh-artifact.sh <DSH source checkout> <Alaira checkout> [Alaira revision]' >&2
  exit 2
fi
source_root=$(realpath "$1")
alaira_root=$(realpath "$2")
overlay_revision=$(git -C "$alaira_root" rev-parse --verify "${3:-fea9a70e91}^{commit}")
source_revision=$(git -C "$source_root" rev-parse --verify 'HEAD^{commit}')
test -z "$(git -C "$source_root" status --porcelain --untracked-files=no)"
native=native/system/packages/linux-x64/bin/glibc/system.node
test -s "$source_root/$native"
git -C "$alaira_root" diff --quiet "$source_revision" "$overlay_revision" -- native/system

destination=$(mktemp -d "${TMPDIR:-/tmp}/alaira-audited-dsh.XXXXXX")
printf 'Build workspace: %s\n' "$destination" >&2
git -C "$source_root" archive "$source_revision" | tar -xf - -C "$destination"
git -C "$alaira_root" archive "$overlay_revision" \
  alaira-core tsconfig.alaira-core.json \
  packages/alaira/tool-policy packages/sdk/server packages/alaira/self-improving \
  packages/alaira/task-suite packages/host/local-models | tar -xf - -C "$destination"
# Stage every source before compiling; never reuse old .tsbuildinfo or lib outputs.
cp -a --reflink=auto "$source_root/node_modules" "$destination/node_modules"
(
  cd "$source_root"
  find apps packages vendor native benchmarks -type d -name node_modules -prune -print0 |
    while IFS= read -r -d '' dependencies; do
      mkdir -p "$destination/$dependencies"
      cp -a --reflink=auto "$dependencies/." "$destination/$dependencies/"
    done
)
mkdir -p "$destination/$(dirname "$native")" "$destination/.isolated-home"
cp --preserve=mode "$source_root/$native" "$destination/$native"
cd "$destination"
offline() {
  # Use cached local tool executables directly. pnpm exec can try to install from the registry.
  env -i PATH="$destination/node_modules/.bin:$PATH" HOME="$destination/.isolated-home" \
    CI=1 PNPM_CONFIG_OFFLINE=true COREPACK_ENABLE_NETWORK=0 "$@"
}
offline node --import tsx/esm scripts/generate-typert.ts >&2
offline node --import tsx/esm scripts/compile-referenced-projects.ts host >&2
offline ./node_modules/.bin/tsdown --config-loader native --env.DSH_BUILD_FACE host >&2
offline node --import tsx/esm scripts/compile-referenced-projects.ts client >&2
offline ./node_modules/.bin/tsdown --config-loader native --env.DSH_BUILD_FACE client >&2
# Early sanity only; the keyless audit test is the deployment behavior check.
grep -q 'requireEvaluationPolicy' packages/sdk/server/lib/index.js
grep -q 'admitEvaluation' packages/alaira/tool-policy/lib/index.js
test -s packages/client/connection/lib/index.js
printf 'DSH %s, Alaira overlay %s\n' "$source_revision" "$overlay_revision" >&2
sha256sum apps/cli/lib/bin.js packages/sdk/server/lib/index.js packages/alaira/tool-policy/lib/index.js "$native" >&2
printf '%s\n' "$destination"
