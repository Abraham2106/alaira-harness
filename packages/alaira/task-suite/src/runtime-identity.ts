/** Fingerprint the evaluator's own runtime files in the current source or artifact plane. */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/** @returns SHA-256 over the runtime file names, bytes and Node version; no authoring/profile files. */
export function evaluatorRuntimeDigest(): string {
  const directory = dirname(fileURLToPath(import.meta.url))
  const extension = import.meta.url.endsWith('.ts') ? '.ts' : '.js'
  const files = readdirSync(directory).filter(name => name.endsWith(extension) && !name.endsWith('.d.ts')).sort()
  const hash = createHash('sha256').update(process.version)
  for (const name of files) {
    const content = readFileSync(join(directory, name))
    hash.update(JSON.stringify([name, content.length])).update(content)
  }
  return hash.digest('hex')
}
