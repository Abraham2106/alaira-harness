/** Require exactly one final LF on changed maintainer instruction text, not fixtures or historical records. */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** Decide whether a tracked path contains maintained repository instructions. */
export function isMaintainedText(path) {
  if (/^(?:vendor\/|snapshots\/|alaira\/(?:archivo|evidencias)\/|\.agents\/notes\/archived\/)/u.test(path)
    || /(?:^|\/)(?:fixtures?|node_modules|\.git)(?:\/|$)/u.test(path)) return false
  if (/(?:^|\/)(?:AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules|\.windsurfrules)$/iu.test(path)) return true
  return /^(?:\.agents\/skills\/|\.cursor\/rules\/|docs\/|alaira\/docs\/|alaira-core\/docs\/)/u.test(path)
    && /\.(?:md|mdx|mdc|rst|adoc|txt)$/iu.test(path)
}

/** Return whether the final logical line break is present, unique and LF-terminated. */
export function validEnding(bytes) {
  return bytes.length > 0 && bytes.at(-1) === 10 && bytes.at(-2) !== 10 && bytes.at(-2) !== 13
}

/** Check changed regular files as committed, not as a platform-specific worktree. */
export function check(root, base, head) {
  const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024 })
  const commit = revision => git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').toString().trim()
  const before = commit(base), after = commit(head)
  const files = git('diff', '--name-only', '--diff-filter=AMT', '--no-renames', '-z', before, after, '--')
    .toString('utf8').split('\0').filter(isMaintainedText)
  const bad = []
  for (const path of files) {
    const meta = git('ls-tree', '-z', after, '--', ':(literal)' + path).toString('utf8')
    const match = /^100(?:644|755) blob ([0-9a-f]+)\t/u.exec(meta)
    if (!match) continue // Symlink index bytes are the link target, not prose.
    if (!validEnding(git('cat-file', 'blob', match[1]))) bad.push(path)
  }
  return bad.sort()
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    if (process.argv.length !== 4) throw new Error('usage: node scripts/verify-agent-text-eof.mjs <base> <head>')
    const bad = check(process.cwd(), process.argv[2], process.argv[3])
    for (const file of bad) console.error(`${JSON.stringify(file)}: expected exactly one final LF`)
    process.exitCode = bad.length === 0 ? 0 : 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
