// Trace TypeScript symbols across core, CLI, Alaira plugins and tests. Does not execute any project module.
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'

const root = resolve('alaira-core')
const files = ts.sys.readDirectory(root, ['.ts', '.mts', '.mjs'], ['node_modules', 'types'],
  ['src/**/*', 'test/**/*', 'bin/**/*', 'scripts/**/*', 'packages/*/src/**/*', 'packages/*/test/**/*'])
const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const paths = Object.fromEntries(Object.entries(manifest.exports).filter(([, value]) => value.default).map(([key, value]) =>
  [key.replace(/^\./, '@alaira/core'), [resolve(root, value.default)]]))
const plugins = resolve('packages/alaira')
files.push(...ts.sys.readDirectory(plugins, ['.ts'], ['node_modules'], ['*/src/**/*', '*/tests/**/*']))
for (const pkg of ts.sys.readDirectory(plugins, ['.json'], ['node_modules'], ['*/package.json'])) {
  const { name } = JSON.parse(readFileSync(pkg, 'utf8'))
  paths[name] = [resolve(pkg, '../src/index.ts')]
}
const options = {
  module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ESNext, allowJs: true,
  paths, allowImportingTsExtensions: true, noEmit: true, types: [],
}
const host = ts.createCompilerHost(options)
// Keep the graph bounded to this product. Framework and third-party sources are outside the audit.
host.resolveModuleNameLiterals = (imports, file) => imports.map(({ text }) => {
  if (!text.startsWith('.') && !text.startsWith('@alaira/core/') && !paths[text]) return { resolvedModule: undefined }
  return ts.resolveModuleName(text, file, options, host)
})
const program = ts.createProgram(files, options, host)
const checker = program.getTypeChecker()
const sources = program.getSourceFiles().filter(f => !f.isDeclarationFile && files.includes(f.fileName))
const rows = new Map()
const name = file => relative(root, file.fileName).replaceAll('\\', '/')
const unwrap = symbol => symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
const entries = new Set(Object.values(manifest.exports)
  .map(e => e.default?.replace(/^\.\//, '')))
const api = new Set()
for (const file of sources) {
  if (!name(file).startsWith('src/')) continue
  const module = checker.getSymbolAtLocation(file)
  if (!module) continue
  for (const exported of checker.getExportsOfModule(module)) {
    const symbol = unwrap(exported)
    if (entries.has(name(file))) api.add(symbol)
    if (symbol?.valueDeclaration?.getSourceFile() !== file || rows.has(symbol)) continue
    rows.set(symbol, { file: name(file), symbol: exported.name, local: false, consumers: new Set() })
  }
}
const dynamic = []
for (const file of sources) {
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node)) return
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      dynamic.push({ file: name(file), literal: !!node.arguments[0] && ts.isStringLiteral(node.arguments[0]) })
    // A destructured dynamic import binds a fresh local symbol. Resolve the property on the
    // imported module type instead of attributing the reference to that binding.
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) {
      const type = checker.getTypeAtLocation(node.initializer)
      for (const binding of node.name.elements) {
        const key = binding.propertyName ?? binding.name
        if (ts.isIdentifier(key)) {
          const row = rows.get(unwrap(type.getProperty(key.text)))
          if (row && row.file !== name(file)) row.consumers.add(name(file))
        }
      }
    }
    if (ts.isIdentifier(node)) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node)
      const row = rows.get(unwrap(symbol))
      if (row && row.file !== name(file)) row.consumers.add(name(file))
      else if (row && node !== unwrap(symbol).valueDeclaration.name) row.local = true
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
}
if (!rows.size) throw new Error('No core symbols resolved')
const exports = [...rows].map(([symbol, row]) => {
  const consumers = [...row.consumers].sort()
  const scope = consumers.some(p => !/(^|\/)tests?\//.test(p)) ? 'source' : consumers.length ? 'test' : 'unseen'
  return { ...row, consumers, scope, explicitAPI: api.has(symbol) }
})
console.log(JSON.stringify({ files: sources.length, dynamic, exports }, null, 2))
