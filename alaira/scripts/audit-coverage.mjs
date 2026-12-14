// Aggregate process-local V8 data without reading source maps or logging task data.
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, relative } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const dir = process.argv[2]
if (!dir) throw new Error('Pass the fresh NODE_V8_COVERAGE directory for one suite')
const root = resolve('alaira-core/src')
const prefix = pathToFileURL(root).href + '/'
const modules = new Map(readdirSync(root, { recursive: true }).filter(p => p.endsWith('.ts'))
  .map(p => [p, { loaded: false, functions: new Map() }]))
let incomplete = 0, reports = 0
for (const file of readdirSync(dir)) {
  if (!/^coverage-.*\.json$/.test(file)) continue
  const content = readFileSync(resolve(dir, file), 'utf8')
  if (!content.trim()) {
    incomplete++
    continue
  }
  reports++
  for (const script of JSON.parse(content).result) {
    if (!script.url.startsWith(prefix)) continue
    const row = modules.get(relative(root, fileURLToPath(script.url)))
    if (!row) continue
    row.loaded = true
    for (const { functionName, ranges } of script.functions) {
      if (!functionName) continue
      const { startOffset, endOffset, count } = ranges[0]
      const key = JSON.stringify([functionName, startOffset, endOffset])
      row.functions.set(key, { functionName, startOffset, called: count > 0 || row.functions.get(key)?.called === true })
    }
  }
}
if (![...modules.values()].some(row => row.loaded)) throw new Error('No coverage from core source files')
const results = [...modules].map(([file, row]) => {
  const functions = [...row.functions.values()]
  return { file, loaded: row.loaded, named: functions.length, unseen: functions.filter(f => !f.called) }
})
console.log(JSON.stringify({ reports, incomplete, results }, null, 2))
