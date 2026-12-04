import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function atomicallyWrite(path: string, body: string): void {
  const parent = dirname(path)
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  if (!lstatSync(parent).isDirectory()) throw new Error('Expected regular evidence directory')
  const temporary = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temporary, body, { flag: 'wx', mode: 0o600, flush: true })
  try { renameSync(temporary, path) } catch (error) { unlinkSync(temporary); throw error }
}
