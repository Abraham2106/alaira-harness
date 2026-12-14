// From the workspace root. Report locations and counts only, never source excerpts.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 16 << 20 }).split('\0').filter(Boolean)
const modules = tracked.filter(p => /^(alaira-core\/src|packages\/alaira\/[^/]+\/src|alaira)\//.test(p)
  && !/^alaira\/(archivo|evidencias)\//.test(p) && !/\.(test|spec|d)\.[^.]+$/.test(p)
  && /\.[cm]?[jt]sx?$/.test(p))
const bodies = new Map()
const identifiers = new Map()
const exported = []
const functions = []
const flags = new Set()
const branches = new Set([ts.SyntaxKind.IfStatement, ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.ForInStatement, ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CaseClause, ts.SyntaxKind.CatchClause, ts.SyntaxKind.ConditionalExpression])
for (const path of modules) {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  if (file.parseDiagnostics.length) throw new Error('Cannot parse ' + path)
  function visit(node, owner, depth) {
    if (ts.isIdentifier(node)) identifiers.set(node.text, (identifiers.get(node.text) ?? 0) + 1)
    if (ts.isPropertyAccessExpression(node) && node.expression.getText(file) === 'process.env') flags.add(node.name.text)
    if (ts.isFunctionLike(node) && node.body) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
      const location = path + ':' + line
      owner = { location, branches: 0, depth: 0 }
      functions.push(owner)
      depth = 0
      const body = node.body.getText(file)
      if (body.length >= 100) {
        if (!bodies.has(body)) bodies.set(body, [])
        bodies.get(body).push(location)
      }
      if (node.name && ts.isFunctionDeclaration(node) && node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword))
        exported.push({ name: node.name.text, location })
    }
    if (owner && branches.has(node.kind)) {
      owner.branches++
      owner.depth = Math.max(owner.depth, ++depth)
    }
    ts.forEachChild(node, child => visit(child, owner, depth))
  }
  visit(file, undefined, 0)
}
console.log(JSON.stringify({
  tracked: tracked.length, modules, flags: [...flags].sort(), functionCount: functions.length,
  duplicateBodies: [...bodies.values()].filter(group => group.length > 1),
  singleMentionExports: exported.filter(e => identifiers.get(e.name) === 1),
  functions: functions.sort((a, b) => b.branches - a.branches),
}, null, 2))
