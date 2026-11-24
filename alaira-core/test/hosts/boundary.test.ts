/** ADR-D9: host adapters stay at the edge — nothing outside src/hosts imports them, so they can move to a package. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from '../harness.ts'

const src = fileURLToPath(new URL('../../src/', import.meta.url))

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? files(path) : entry.name.endsWith('.ts') ? [path] : []
  })
}

it('no core module outside src/hosts imports a host adapter, except the launcher composition root (ADR-D4)', () => {
  const hosts = resolve(src, 'hosts') + sep
  const launcher = resolve(src, 'launcher') + sep
  const offenders: string[] = []
  for (const path of files(src)) {
    if (path.startsWith(hosts) || path.startsWith(launcher)) continue
    for (const match of readFileSync(path, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      if (resolve(path, '..', match[1]!).startsWith(hosts)) offenders.push(relative(src, path))
    }
  }
  expect(offenders).toEqual([])
})

it('the core never imports the optional integration packages (ADR-D8)', () => {
  const packages = resolve(src, '..', 'packages') + sep
  const offenders = files(src).filter(path => [...readFileSync(path, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)]
    .some(match => resolve(path, '..', match[1]!).startsWith(packages)))
  expect(offenders).toEqual([])
})
