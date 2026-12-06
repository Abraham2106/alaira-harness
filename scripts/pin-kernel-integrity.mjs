#!/usr/bin/env node
// Recompute the SHA-256 pins of the kernel artifacts listed in
// packages/alaira/harness-profile/src/integrity.ts from the files built in THIS checkout.
//   node scripts/pin-kernel-integrity.mjs --check   report drift only (exit 1 on drift)
//   node scripts/pin-kernel-integrity.mjs --write   rewrite the pins and print old -> new per file
// Build the artifacts first (tsc -b, tsdown); the script never builds and never weakens the check:
// it only records what the startup verifier will compute (regular, non-symlink files only).
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, 'packages/alaira/harness-profile/src/integrity.ts')
const mode = process.argv.includes('--write') ? 'write' : 'check'
let source = readFileSync(target, 'utf8')

const block = /export const DEFAULT_KERNEL_INTEGRITY_DIGESTS = Object\.freeze\(\{([\s\S]*?)\} satisfies/.exec(source)
if (!block) throw new Error('digest table not found in integrity.ts')
const entry = /'([^']+)':\s*'([0-9a-f]{64})'/g
let drift = 0
let missing = 0
for (const [, file, pinned] of [...block[1].matchAll(entry)]) {
  const absolute = path.join(root, ...file.split('/'))
  let actual
  try {
    if (!lstatSync(absolute).isFile()) throw new Error('not a regular file')
    actual = createHash('sha256').update(readFileSync(absolute)).digest('hex')
  } catch (error) {
    missing += 1
    console.log(`MISSING ${file}: ${error.message}`)
    continue
  }
  if (actual === pinned) { console.log(`ok      ${file}`); continue }
  drift += 1
  console.log(`DRIFT   ${file}\n          pinned ${pinned}\n          actual ${actual}`)
  if (mode === 'write') source = source.replace(pinned, actual)
}
if (mode === 'write' && drift > 0) {
  writeFileSync(target, source)
  console.log(`rewrote ${drift} pin(s) in ${path.relative(root, target)}`)
}
if (missing > 0) { console.log(`${missing} artifact(s) missing: build them first`); process.exit(2) }
process.exit(mode === 'check' && drift > 0 ? 1 : 0)
