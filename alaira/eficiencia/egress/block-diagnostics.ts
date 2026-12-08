import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BlockMatch, ForbiddenContent } from './policy.ts'
import { CREDENTIAL_PATTERNS } from './upstream.ts'

function excerpt(match: BlockMatch, forbidden: ForbiddenContent, key: string): string {
  const { text, start, length, rule } = match
  const from = Math.max(0, start - 40)
  const to = Math.min(text.length, start + (rule === 'forbidden-content' ? length : 0) + 40)
  const masks: { start: number, end: number }[] = []
  const mask = (start: number, length: number) => {
    if (length > 0 && start < to && start + length > from) {
      masks.push({ start: Math.max(start, from), end: Math.min(start + length, to) })
    }
  }

  if (rule === 'forbidden-content') mask(start, length)
  for (const value of new Set([...forbidden.strings, key])) {
    if (!value) continue
    for (const literal of new Set([value, JSON.stringify(value).slice(1, -1)])) {
      let index = text.indexOf(literal, Math.max(0, from - literal.length + 1))
      while (index !== -1 && index < to) {
        mask(index, literal.length)
        index = text.indexOf(literal, index + 1)
      }
    }
  }
  for (const pattern of new Set([...CREDENTIAL_PATTERNS, ...forbidden.patterns])) {
    const all = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, '') + 'g')
    for (const hit of text.matchAll(all)) {
      if (hit.index >= to) break
      mask(hit.index, hit[0].length)
    }
  }

  // Clip only after finding sensitive spans so a window edge cannot expose part of a token.
  let cursor = from, result = ''
  for (const span of masks.sort((a, b) => a.start - b.start)) {
    if (span.start >= cursor) result += text.slice(cursor, span.start) + '…'
    cursor = Math.max(cursor, span.end)
  }
  return result + text.slice(cursor, to)
}

export function writeBlockDiagnostics(dir: string, matches: readonly BlockMatch[], forbidden: ForbiddenContent, key: string): void {
  const diagnostics = matches.map(match => ({
    rule: match.rule, forbidden: match.forbidden, message: match.location, excerpt: excerpt(match, forbidden, key),
  }))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, 'egress-block-' + randomUUID() + '.json'), JSON.stringify(diagnostics) + '\n', { mode: 0o600, flag: 'wx' })
}
