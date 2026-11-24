// Fails when any core source or test imports something other than node: builtins or relative files.
// This is the H1 boundary check: the core must not depend on DeepSeek Harness or any npm package.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const specifier = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bimport\.meta\.resolve\(\s*|\brequire\(\s*)['"]([^'"]+)['"]/g
const violations = []

function walk(directory) {
  for (const name of readdirSync(directory)) {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) walk(path)
    else if (/\.(ts|mts|js|mjs)$/.test(name)) check(path)
  }
}

function check(path) {
  const text = readFileSync(path, 'utf8')
  for (const match of text.matchAll(specifier)) {
    const value = match[1]
    if (value.startsWith('node:') || value.startsWith('./') || value.startsWith('../')) continue
    violations.push(`${relative(root, path)}: ${value}`)
  }
}

for (const directory of ['src', 'test']) walk(join(root, directory))
if (violations.length > 0) {
  console.error(`check-imports: ${violations.length} forbidden import(s)`)
  for (const line of violations) console.error(`  ${line}`)
  process.exit(1)
}
console.log('check-imports: only node: builtins and relative imports')
