// Checks the layer map in architecture.json (ADR-D5): which layer each source file belongs to, which layers it may
// import, where I/O built-ins are allowed, and that no import cycle exists. Barrels (index.ts) take the highest layer
// of what they re-export, so importing a barrel cannot hide an adapter.
//
//   node scripts/check-architecture.mjs            fail on any violation not listed in "exceptions"
//   node scripts/check-architecture.mjs --report   print every violation and exit 0
//   node scripts/check-architecture.mjs --freeze   rewrite "exceptions" with the current violations, dated today
//   --root=<dir>                                   check another tree (used by the tests)
//
// A listed exception that no longer occurs also fails the check, so the list only shrinks.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootArgument = process.argv.find(argument => argument.startsWith('--root='))
const root = rootArgument ? resolve(rootArgument.slice('--root='.length)) : fileURLToPath(new URL('..', import.meta.url))
const mapPath = join(root, 'architecture.json')
const map = JSON.parse(readFileSync(mapPath, 'utf8'))
const mode = process.argv.includes('--freeze') ? 'freeze' : process.argv.includes('--report') ? 'report' : 'check'
const posix = path => path.split('\\').join('/')

function walk(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    return statSync(path).isDirectory() ? walk(path) : name.endsWith('.ts') ? [posix(relative(root, path))] : []
  })
}

function patternRegex(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')
  return new RegExp(`^${escaped}$`)
}

const patterns = Object.entries(map.modules)
  .map(([pattern, layer]) => ({ pattern, layer, regex: patternRegex(pattern), specificity: pattern.replace(/\*/g, '').length }))
  .sort((left, right) => right.specificity - left.specificity)

function declaredLayer(file) {
  return patterns.find(entry => entry.regex.test(file))?.layer
}

const specifier = /(?:\bfrom\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g
const files = walk(join(root, 'src')).sort()
const imports = new Map()
for (const file of files) {
  const text = readFileSync(join(root, file), 'utf8')
  const typeOnly = new Set()
  for (const match of text.matchAll(/import\s+type\s+[^;]*?from\s*['"]([^'"]+)['"]/g)) typeOnly.add(match[1])
  for (const match of text.matchAll(/export\s+type\s+[^;]*?from\s*['"]([^'"]+)['"]/g)) typeOnly.add(match[1])
  const list = []
  for (const match of text.matchAll(specifier)) {
    const value = match[1]
    if (value.startsWith('.')) {
      list.push({ kind: 'file', target: posix(relative(root, resolve(dirname(join(root, file)), value))), raw: value, typeOnly: typeOnly.has(value) })
    } else list.push({ kind: 'builtin', target: value, raw: value, typeOnly: typeOnly.has(value) })
  }
  imports.set(file, list)
}

const order = map.order
const rank = layer => order.indexOf(layer)
const effective = new Map()
function effectiveLayer(file, visiting = new Set()) {
  if (effective.has(file)) return effective.get(file)
  const declared = declaredLayer(file)
  if (!file.endsWith('/index.ts')) { effective.set(file, declared); return declared }
  if (visiting.has(file)) return declared
  visiting.add(file)
  let highest = declared ?? order[0]
  for (const entry of imports.get(file) ?? []) {
    if (entry.kind !== 'file' || !imports.has(entry.target)) continue
    const layer = effectiveLayer(entry.target, visiting)
    if (layer && rank(layer) > rank(highest)) highest = layer
  }
  effective.set(file, highest)
  return highest
}

const violations = []
for (const file of files) {
  const layer = effectiveLayer(file)
  if (!layer) { violations.push({ file, import: '(none)', rule: 'unmapped', detail: 'file has no layer in architecture.json' }); continue }
  const allowed = new Set(map.layers[layer].mayImport)
  // Only adapters may read the clock or ambient randomness; everything else receives Clock / IdSource.
  if (!map.ioOnlyIn.includes(layer)) {
    const code = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
    const ambient = code.match(/\bnew Date\(\s*\)|\bDate\.now\(|\bMath\.random\(|\brandomUUID\(/)
    if (ambient) violations.push({ file, import: ambient[0], rule: 'ambient-time', detail: `${layer} reads the clock or randomness directly` })
  }
  for (const entry of imports.get(file)) {
    if (entry.kind === 'builtin') {
      if (map.ioModules.includes(entry.target) && !map.ioOnlyIn.includes(layer) && !entry.typeOnly) {
        violations.push({ file, import: entry.target, rule: 'io-outside-adapter', detail: `${layer} imports I/O built-in` })
      }
      continue
    }
    if (!imports.has(entry.target)) {
      violations.push({ file, import: entry.raw, rule: 'unresolved', detail: 'relative import does not resolve to a source file' })
      continue
    }
    const targetLayer = effectiveLayer(entry.target)
    if (targetLayer && !allowed.has(targetLayer) && !entry.typeOnly) {
      violations.push({ file, import: entry.target, rule: 'layer', detail: `${layer} imports ${targetLayer}` })
    }
  }
}

// Cycles among non-barrel files, following value imports only.
const graph = new Map(files.map(file => [file, (imports.get(file) ?? [])
  .filter(entry => entry.kind === 'file' && !entry.typeOnly && imports.has(entry.target) && !entry.target.endsWith('/index.ts'))
  .map(entry => entry.target)]))
const state = new Map()
const stack = []
function visit(file) {
  state.set(file, 'open')
  stack.push(file)
  for (const next of graph.get(file) ?? []) {
    if (state.get(next) === 'open') {
      const cycle = stack.slice(stack.indexOf(next))
      violations.push({ file: cycle[0], import: next, rule: 'cycle', detail: [...cycle, next].join(' -> ') })
    } else if (!state.has(next)) visit(next)
  }
  stack.pop()
  state.set(file, 'done')
}
for (const file of files) if (!state.has(file)) visit(file)

const key = violation => `${violation.rule}|${violation.file}|${violation.import}`
const unique = [...new Map(violations.map(violation => [key(violation), violation])).values()]

if (mode === 'report') {
  for (const violation of unique) console.log(`${violation.rule.padEnd(18)} ${violation.file} -> ${violation.import}  (${violation.detail})`)
  console.log(`check-architecture: ${unique.length} violation(s) in ${files.length} file(s)`)
  process.exit(0)
}

if (mode === 'freeze') {
  const today = new Date().toISOString().slice(0, 10)
  const previous = new Map((map.exceptions ?? []).map(entry => [key(entry), entry]))
  map.exceptions = unique.map(violation => previous.get(key(violation)) ?? { ...violation, since: today, reason: 'existing before the layer map; retire per docs/proyecto/03 §6' })
  writeFileSync(mapPath, `${JSON.stringify(map, null, 2)}\n`)
  console.log(`check-architecture: froze ${map.exceptions.length} exception(s)`)
  process.exit(0)
}

const allowedKeys = new Set((map.exceptions ?? []).map(key))
const fresh = unique.filter(violation => !allowedKeys.has(key(violation)))
const current = new Set(unique.map(key))
const stale = (map.exceptions ?? []).filter(entry => !current.has(key(entry)))
for (const violation of fresh) console.error(`new violation  ${violation.rule}: ${violation.file} -> ${violation.import} (${violation.detail})`)
for (const entry of stale) console.error(`retired exception still listed: ${entry.rule}: ${entry.file} -> ${entry.import}; remove it from architecture.json`)
if (fresh.length > 0 || stale.length > 0) process.exit(1)
console.log(`check-architecture: ${files.length} file(s), ${unique.length} frozen exception(s), no new violations`)
