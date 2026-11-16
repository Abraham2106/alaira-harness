// Verify the installed core resolves every Alaira declaration re-export under NodeNext.
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packages = ['experiment-ledger', 'gate', 'harness-profile', 'proposer', 'protocol', 'self-improving', 'task-suite', 'userland']
const options = {
  module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024, noEmit: true, skipLibCheck: false, types: ['node'],
}
const declarations = new Set()
let count = 0
for (const name of packages) {
  const dir = join(root, 'packages/alaira', name, 'lib/types')
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.d.ts')) continue
    const path = join(dir, file)
    for (const match of (await readFile(path, 'utf8')).matchAll(/['"](@alaira\/core\/[^'"]+)['"]/g)) {
      const specifier = match[1]
      const result = ts.resolveModuleName(specifier, path, options, ts.sys).resolvedModule
      if (!result || !result.resolvedFileName.endsWith('.d.ts')) throw new Error(`${path}: cannot resolve declaration ${specifier}`)
      declarations.add(result.resolvedFileName)
      count++
    }
  }
}
if (count === 0) throw new Error('No Alaira core declaration imports found; build the packages first')
const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([...declarations], options))
if (diagnostics.length) {
  const host = { getCurrentDirectory: ts.sys.getCurrentDirectory, getCanonicalFileName: name => name, getNewLine: () => ts.sys.newLine }
  throw new Error(ts.formatDiagnostics(diagnostics, host))
}
console.log(`verify-alaira-core-types: ${count} imports resolve and their declarations compile under NodeNext`)
