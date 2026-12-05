/** Track actual block-by-block decisions; previously inferred labels are not accepted as reviews. */
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { parseReviewDocuments } from './agent-context-reviews.mjs'

const decisions = new Set(['code-restatement', 'mechanically-enforceable', 'judgment', 'needs-review'])
const waves = /^manual-wave-\d{2,}-[a-z0-9-]+\.json$/u
const reviewDir = 'alaira/evidencias/agent-context-ablation/reviews'
const bounds = (a, b) => `${a}:${b}`
const key = (path, blob) => `${path}\0${blob}`
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

/** Fix the denominator to the exact inferred ranges in the delivered inventory. */
export function createQueue(lines) {
  const items = new Map()
  for (const line of lines) {
    if (!line.trim()) continue
    const row = JSON.parse(line)
    if (typeof row.path !== 'string' || !row.path || /[\0\r\n]/u.test(row.path) || !/^[0-9a-f]{40}$/u.test(row.blob) || !Array.isArray(row.claims)) {
      throw new Error('not an inventory record')
    }
    for (const claim of row.claims) {
      if (claim.status !== 'inferred') continue
      if (!Number.isSafeInteger(claim.startLine) || !Number.isSafeInteger(claim.endLine)
        || claim.startLine < 1 || claim.endLine < claim.startLine) throw new Error(`invalid baseline range: ${row.path}`)
      const original = bounds(claim.startLine, claim.endLine)
      const id = `${key(row.path, row.blob)}\0${original}`
      if (items.has(id)) throw new Error(`duplicate baseline range: ${row.path}:${original}`)
      items.set(id, { path: row.path, blob: row.blob, scope: row.scope, startLine: claim.startLine, endLine: claim.endLine })
    }
  }
  return items
}

/** Validate one individually justified decision per exact original block. */
export function withDecisions(queue, documents) {
  const applied = new Map()
  for (const file of documents) {
    const raw = JSON.parse(file.text)
    // Validate the original schema before looking up ranges or categories.
    parseReviewDocuments([file])
    for (const review of raw.files) {
      for (const [startLine, endLine, category, basis] of review.claims) {
        const id = `${key(review.path, review.blob)}\0${bounds(startLine, endLine)}`
        if (!queue.has(id) || !decisions.has(category)) throw new Error(`not an exact pending range: ${review.path}:${startLine}-${endLine}`)
        if (applied.has(id)) throw new Error(`block reviewed twice: ${review.path}:${startLine}-${endLine}`)
        applied.set(id, { category, basis: basis.trim() })
      }
    }
  }
  const result = []
  for (const [id, row] of queue) {
    const decision = applied.get(id)
    result.push({ ...row, status: !decision ? 'unread' : decision.category === 'needs-review' ? 'read-unresolved' : 'decided',
      ...(decision ?? {}) })
  }
  return result
}

const priority = path => path.startsWith('alaira/') || path.startsWith('alaira-core/') ? 0
  : path.startsWith('docs/') ? 1 : path.startsWith('.agents/skills/') ? 2
    : path.startsWith('.agents/notes/') ? 3 : 4

/** Count unread and read-unresolved separately, without changing the denominator. */
export function totals(rows) {
  const result = { baselineBlocks: rows.length, decided: 0, readUnresolved: 0, unread: 0 }
  for (const row of rows) {
    if (row.status === 'decided') result.decided++
    else if (row.status === 'read-unresolved') result.readUnresolved++
    else result.unread++
  }
  return result
}

/** Count files completely read without conflating unread blocks with unresolved decisions. */
export function fileTotals(rows) {
  const files = new Map()
  for (const row of rows) {
    const file = files.get(row.path) ?? { unread: 0, unresolved: 0 }
    if (row.status === 'unread') file.unread++
    if (row.status === 'read-unresolved') file.unresolved++
    files.set(row.path, file)
  }
  const result = { filesWithBaselineBlocks: files.size, filesRead: 0, filesDecided: 0, filesStillUnread: 0 }
  for (const item of files.values()) {
    if (item.unread) result.filesStillUnread++
    else {
      result.filesRead++
      if (!item.unresolved) result.filesDecided++
    }
  }
  return result
}

export function splitUnread(rows, size, prefix = '') {
  return splitStatus(rows, size, prefix, 'unread')
}

/** List claims that have been read but still need corroboration, without treating them as unread. */
export function splitUnresolved(rows, size, prefix = '') {
  return splitStatus(rows, size, prefix, 'read-unresolved')
}

function splitStatus(rows, size, prefix, status) {
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('batch size must be a positive integer')
  const pending = rows.filter(row => row.status === status && row.path.startsWith(prefix))
    .sort((a, b) => priority(a.path) - priority(b.path) || a.path.localeCompare(b.path) || a.startLine - b.startLine)
  return (function* () {
    for (let offset = 0; offset < pending.length; offset += size) yield pending.slice(offset, offset + size)
  })()
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [mode, inventoryFile, limit, prefix] = process.argv.slice(2)
  if (!inventoryFile || !['stats', 'next', 'unresolved', 'batches'].includes(mode)) throw new Error('usage: node scripts/manual-context-review-queue.mjs <stats|next|unresolved|batches> <baseline.jsonl.gz> [limit-or-batch-size] [path-prefix]')
  const bytes = readFileSync(inventoryFile)
  const inventory = (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString('utf8')
  const files = readdirSync(reviewDir).filter(name => waves.test(name)).sort().map(name => {
    const path = join(reviewDir, name)
    const file = lstatSync(path)
    if (!file.isFile() || file.size > 2 * 1024 * 1024) throw new Error(`invalid review file: ${path}`)
    return { path, text: readFileSync(path, 'utf8') }
  })
  const rows = withDecisions(createQueue(inventory.split('\n')), files)
  if (mode === 'stats') console.log(JSON.stringify({ inventorySHA256: sha(bytes), ...totals(rows), ...fileTotals(rows) }, null, 2))
  else {
    const select = mode === 'unresolved' ? splitUnresolved : splitUnread
    const batches = select(rows, Number(limit ?? 50), prefix ?? '')
    if (mode === 'next' || mode === 'unresolved') {
      for (const row of batches.next().value ?? []) console.log(JSON.stringify(row))
    } else {
      let index = 0
      for (const batch of batches) console.log(JSON.stringify({ batch: ++index, blocks: batch }))
    }
  }
}
