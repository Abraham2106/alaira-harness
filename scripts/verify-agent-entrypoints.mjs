/** Keep default repository context bounded and preserve compatibility aliases. */
import { lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MAX_ROOT_BYTES = 2500
const ALIASES = ['CLAUDE.md', 'packages/CLAUDE.md']

/** Return policy errors without following symlinks or processing skill/archival contents. */
export function entrypointErrors(root) {
  const errors = []
  const path = resolve(root, 'AGENTS.md')
  if (!lstatSync(path).isFile()) return ['AGENTS.md must be a regular file']
  const contents = readFileSync(path)
  if (contents.byteLength > MAX_ROOT_BYTES) {
    errors.push(`AGENTS.md: ${contents.byteLength} bytes exceeds ${MAX_ROOT_BYTES}; move specialized context to its owning area`)
  }
  const text = contents.toString('utf8')
  if (/(?:\.agents|\.claude|\.codex|\.cursor)\/skills\//iu.test(text)) {
    errors.push('AGENTS.md: do not prescribe a global skill from the root; route by the affected surface')
  }
  for (const alias of ALIASES) {
    const name = resolve(root, alias)
    try {
      if (lstatSync(name).isSymbolicLink() && readlinkSync(name) === 'AGENTS.md') continue
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    errors.push(`${alias} must be a symlink to its sibling AGENTS.md`)
  }
  return errors
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const errors = entrypointErrors(process.cwd())
    for (const error of errors) console.error(error)
    if (!errors.length) console.log('agent-entrypoints: bounded root with canonical aliases')
    process.exitCode = errors.length ? 1 : 0
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
