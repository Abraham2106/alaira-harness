#!/usr/bin/env bash
# Local Linux build only. Requires an existing TypeScript compiler and Node types; no dependency installs.
set -euo pipefail
src=$(realpath "${1:?source checkout}")
tsc=$(realpath "${2:?local tsc executable}")
target=$(realpath -m "${3:?new output directory}")
types=$(realpath "${4:?typeRoots directory}")
[ ! -e "$target" ] || { echo 'Output directory must not exist' >&2; exit 2; }
config=$(mktemp)
trap 'rm -f "$config"' EXIT
node - "$src" "$target" "$types" "$config" <<'JS'
const fs=require('node:fs');
const [src,target,typeRoots,config]=process.argv.slice(2);
fs.writeFileSync(config,JSON.stringify({extends:src+'/alaira-core/tsconfig.json',compilerOptions:{
  rootDir:src+'/alaira-core',outDir:target,noEmit:false,rewriteRelativeImportExtensions:true,typeRoots:[typeRoots]
},include:[src+'/alaira-core/src/**/*.ts',src+'/alaira-core/bin/**/*.ts']}));
JS
"$tsc" -p "$config"
printf '%s\n' '{"type":"module","private":true}' > "$target/package.json"
cp -r "$src/alaira-core/hosts-patches" "$target/"
mkdir -p "$target/scripts"
cp "$src/alaira-core/scripts/rules.mjs" "$target/scripts/"
git_commit=$(git -C "$src" rev-parse --verify HEAD 2>/dev/null || true)
node - "$target" "$git_commit" "$("$tsc" --version)" <<'JS'
const fs=require('node:fs');
const [target,sourceCommit,compiler]=process.argv.slice(2);
fs.writeFileSync(target+'/build-provenance.json',JSON.stringify({
  version:1,sourceCommit:/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sourceCommit)?sourceCommit:null,
  node:process.versions.node,compiler,
},null,2)+'\n',{flag:'wx'});
JS
