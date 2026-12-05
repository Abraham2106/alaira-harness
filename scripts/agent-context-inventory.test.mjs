import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claimRanges, inventory, registeredReview } from './agent-context-inventory.mjs'

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'alaira-context-inventory-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
  const put = (path, body) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), body)
  }
  git('init', '-q')
  git('config', 'user.email', 'fixture@localhost')
  git('config', 'user.name', 'Fixture')
  put('AGENTS.md', '# Root\n\n- Prefer acción con juicio.\n')
  put('alaira/AGENTS.md', 'First rule\n')
  put('README.txt', 'Public guide\n')
  put('docs/architecture.md', 'This is enforced by a test.\n')
  put('docs/user/tutorial.md', 'Public tutorial\n')
  put('.cursor/rules/style.mdc', 'This is validated by a compiler.\n')
  put('.agents/skills/edit/SKILL.md', 'Prefer narrow diffs.\n')
  put('.agents/skills/edit/reference.md', 'Use review to weigh tradeoffs.\n')
  put('.agents/skills/edit/scripts/report.mjs', 'console.log(1)\n')
  put('packages/nested/testkit/assets/example/SKILL.md', 'Runtime docs.\n')
  put('packages/nested/testkit/assets/example/reference.md', 'Runtime reference.\n')
  put('packages/nested/testkit/tests/case/AGENTS.md', 'Fixture instructions.\n')
  put('docs/architecture.i18n.yaml', 'translations: {}\n')
  put('snapshots/session/demo/AGENTS.md', 'Metadata-only snapshot body\n')
  put('alaira/archivo/architecture.md', 'Metadata-only archive body\n')
  put('alaira/evidencias/sample.md', 'Metadata-only evidence body\n')
  put('.agents/notes/archived/architecture/old.md', 'Metadata-only archival agent note\n')
  put('vendor/example/AGENTS.md', 'Metadata-only vendored rule\n')
  symlinkSync('AGENTS.md', join(cwd, 'CLAUDE.md'))
  git('add', '.')
  git('commit', '-qm', 'fixture')
  return { cwd, git, put }
}

test('enumerates committed blob bytes, text surfaces, runtime assets, and symlink text separately', t => {
  const { cwd, git, put } = fixture(t)
  const commit = git('rev-parse', 'HEAD')
  put('AGENTS.md', 'Uncommitted different text\n')
  put('untracked.md', 'Not in the tree.\n')
  const rows = [...inventory({ cwd, revision: commit })]
  const byPath = new Map(rows.map(row => [row.path, row]))
  assert.equal(byPath.get('AGENTS.md').bytes, Buffer.byteLength('# Root\n\n- Prefer acción con juicio.\n'))
  assert.equal(byPath.get('AGENTS.md').claimStatus, 'inferred-only')
  assert.equal(byPath.get('AGENTS.md').claims[0].category, 'judgment')
  assert.equal(byPath.get('CLAUDE.md').mode, '120000')
  assert.equal(byPath.get('CLAUDE.md').bytes, 9)
  assert.equal(byPath.get('CLAUDE.md').claimStatus, 'metadata-only')
  assert.equal(byPath.has('untracked.md'), false)
  assert.equal(byPath.get('.cursor/rules/style.mdc').scope, 'maintainer-instruction')
  assert.equal(byPath.get('.agents/skills/edit/reference.md').scope, 'maintainer-skill')
  assert.equal(byPath.get('.agents/skills/edit/scripts/report.mjs').kind, 'skill-support')
  assert.equal(byPath.get('packages/nested/testkit/assets/example/reference.md').scope, 'runtime-skill')
  assert.equal(byPath.get('packages/nested/testkit/tests/case/AGENTS.md').scope, 'maintainer-instruction')
  assert.equal(byPath.get('docs/architecture.md').scope, 'active-architecture-spec')
  assert.equal(byPath.get('docs/user/tutorial.md').scope, 'human-product-doc')
  assert.equal(byPath.get('README.txt').scope, 'human-product-doc')
  for (const [path, scope] of Object.entries({
    'docs/architecture.i18n.yaml': 'active-architecture-spec',
    'snapshots/session/demo/AGENTS.md': 'fixture',
    'alaira/archivo/architecture.md': 'archive',
    'alaira/evidencias/sample.md': 'evidence',
    '.agents/notes/archived/architecture/old.md': 'archive',
    'vendor/example/AGENTS.md': 'vendor',
  })) {
    assert.equal(byPath.get(path).scope, scope)
    assert.equal(byPath.get(path).claimStatus, 'metadata-only')
    assert.deepEqual(byPath.get(path).claims, [])
  }
  assert.doesNotMatch(JSON.stringify(rows), /Metadata-only|Uncommitted|Prefer acción/)
  assert.deepEqual(rows, [...inventory({ cwd, revision: commit })])
})

test('exact and component prefix filters respect repository paths and metadata-only mode', t => {
  const { cwd } = fixture(t)
  const rows = [...inventory({ cwd, prefixes: ['alaira/', 'AGENTS.md'], claims: false })]
  assert.deepEqual(rows.map(row => row.path), ['AGENTS.md', 'alaira/AGENTS.md', 'alaira/archivo/architecture.md', 'alaira/evidencias/sample.md'])
  assert.ok(rows.every(row => row.claimStatus === 'metadata-only' && row.claims.length === 0))
  assert.throws(() => [...inventory({ cwd, revision: '--help' })])
})

test('candidate claims are attributed to line intervals but unsafe certainty is avoided', () => {
  const rows = claimRanges('# Title\n\n- Prefer an alternative\n  after describing a tradeoff.\n- Depends on local context.\n\n```sh\npnpm lint\n```\n')
  assert.deepEqual(rows.map(({ startLine, endLine, category, status }) => [startLine, endLine, category, status]),
    [[3, 4, 'judgment', 'inferred'], [5, 5, 'needs-review', 'inferred'], [7, 9, 'code-restatement', 'inferred']])
  assert.ok(registeredReview('90a642edd8dc9d9a636596b7ac21b439a9fa89bd').every(claim => claim.status === 'reviewed'))
  assert.deepEqual(registeredReview('not-the-original-blob'), [])
})

test('checked-in annotations are bound to exact paths and blobs and do not double-count split ranges', t => {
  const { cwd, git, put } = fixture(t)
  put('docs/architecture.md', 'Neither anchor nor heading.\nThis part is reviewed.\nAnother unchecked line.\n')
  put('docs/design.md', 'Neither anchor nor heading.\nThis part is reviewed.\nAnother unchecked line.\n')
  git('add', '.')
  git('commit', '-qm', 'baseline')
  const base = git('rev-parse', 'HEAD')
  const blob = git('rev-parse', 'HEAD:docs/architecture.md')
  const manifest = 'alaira/evidencias/agent-context-ablation/reviews'
  const entry = { path: 'docs/architecture.md', blob, claims: [[2, 2, 'mechanically-enforceable', 'Parser can decide this.']] }
  put(`${manifest}/one.json`, JSON.stringify({ files: [entry] }))
  const stale = { ...entry, blob: '0'.repeat(40), claims: [[1, 1, 'judgment', 'Prior version only.']] }
  put(`${manifest}/two.json`, JSON.stringify({ files: [entry, stale] }))
  git('add', '.')
  git('commit', '-qm', 'reviews')
  put(`${manifest}/untracked.json`, 'invalid JSON is not loaded')
  const reviewed = [...inventory({ cwd, revision: base, prefixes: ['docs/architecture.md'] })][0]
  assert.deepEqual(reviewed.claims.map(x => [x.startLine, x.endLine, x.status, x.category]), [
    [1, 1, 'inferred', 'needs-review'], [2, 2, 'reviewed', 'mechanically-enforceable'], [3, 3, 'inferred', 'needs-review'],
  ])
  assert.equal(reviewed.claimStatus, 'contains-reviewed-ranges')
  const alias = [...inventory({ cwd, revision: base, prefixes: ['docs/design.md'] })][0]
  assert.equal(alias.blob, blob)
  assert.equal(alias.claimStatus, 'inferred-only')
  const noReviewsYet = [...inventory({ cwd, revision: base, reviewsRevision: base, prefixes: ['docs/architecture.md'] })][0]
  assert.equal(noReviewsYet.claimStatus, 'inferred-only')
})

test('malformed committed reviews and ranges past the exact blob fail closed', t => {
  const { cwd, git, put } = fixture(t)
  const base = git('rev-parse', 'HEAD')
  const path = 'docs/architecture.md'
  const blob = git('rev-parse', `HEAD:${path}`)
  const src = 'alaira/evidencias/agent-context-ablation/reviews/bad.json'
  for (const [claims, expected] of [
    [[[1, 1, 'not-a-category', 'why']], /invalid claim review manifest/],
    [[[1, 2, 'judgment', 'why']], /extends past matching blob/],
    [[[1, 1, 'judgment', 'one'], [1, 1, 'judgment', 'two']], /conflicting claim review/],
  ]) {
    put(src, JSON.stringify({ files: [{ path, blob, claims }] }))
    git('add', '.')
    git('commit', '-qm', 'invalid review')
    assert.throws(() => [...inventory({ cwd, revision: base, prefixes: [path] })], expected)
  }
})

test('strict mode accounts for every review and never scans an evidence file even with exact annotations', t => {
  const { cwd, git, put } = fixture(t)
  const baseline = git('rev-parse', 'HEAD')
  const documents = 'alaira/evidencias/agent-context-ablation/reviews'
  const annotation = path => ({ path, blob: git('rev-parse', `${baseline}:${path}`), claims: [[1, 1, 'judgment', 'Explicit reviewed content.']] })
  const safe = annotation('docs/user/tutorial.md')
  put(`${documents}/one.json`, JSON.stringify({ files: [safe] }))
  git('add', '.'); git('commit', '-qm', 'safe review')
  const rows = [...inventory({ cwd, revision: baseline, requireReviewedBlobs: true })]
  assert.equal(rows.find(row => row.path === safe.path).claims[0].status, 'reviewed')
  const unsafe = annotation('alaira/evidencias/sample.md')
  put(`${documents}/two.json`, JSON.stringify({ files: [unsafe] }))
  git('add', '.'); git('commit', '-qm', 'unsafe review')
  assert.throws(() => [...inventory({ cwd, revision: baseline, requireReviewedBlobs: true })], /does not match an eligible baseline blob/)
  const fallback = [...inventory({ cwd, revision: baseline, prefixes: [unsafe.path] })][0]
  assert.equal(fallback.claimStatus, 'metadata-only')
})
