#!/usr/bin/env node
/** Inventories committed documentation and proposes claim ranges without exporting prose. */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { overlayReviewClaims, parseReviewDocuments } from './agent-context-reviews.mjs'

const MAX_BUFFER = 128 * 1024 * 1024
const maintainerSkills = /^(?:\.agents|\.claude|\.codex|\.cursor)\/skills\//
const structural = /^(?:arch(?:itecture)?|adr|design|spec(?:ification)?|decisi(?:on|ones)|protocol(?:o|os|s)?|contract|roadmap|plan)(?:[./_-]|$)/i
const ruleName = /(?:^|\/)(?:AGENTS(?:\.override)?\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules|\.windsurfrules|copilot-instructions\.md|[^/]+\.instructions\.md)$/i
const ruleDirectory = /(?:^|\/)(?:\.cursor\/rules|\.windsurf\/rules|\.github\/instructions|\.claude\/rules|\.codex\/rules)\//
const docExt = /\.(?:md|markdown|mdx|mdc|adoc|rst)$/i
const manualName = /(?:^|\/)(?:README|CONTRIBUTING|GUIDE|MANUAL|CHANGELOG|SECURITY|LICENSE|COPYING|NOTICE)(?:\.[a-z-]+)?(?:\.txt)?$/i
const metadata = /\.i18n\.ya?ml$/i
const skillName = /(?:^|\/)SKILL\.md$/i
const explicitAlias = /(?:^|\/)(?:\.claude|\.codex|\.cursor)\/skills$/
const needsReview = 'needs-review'

function git(cwd, args, input) {
  return execFileSync('git', args, { cwd, input, maxBuffer: MAX_BUFFER, stdio: ['pipe', 'pipe', 'pipe'] })
}

function scopeOf(path, skills) {
  if (/^(?:alaira\/archivo\/|\.agents\/notes\/(?:archived|rejected)\/)|(?:^|\/)(?:archives?|postmortem)\//i.test(path)) return 'archive'
  if (/(?:^|\/)(?:snapshots?|__snapshots__|fixtures|test-fixtures|__fixtures__)\//.test(path)
    || (/(?:^|\/)(?:test|tests)\//.test(path) && !ruleName.test(path))) return 'fixture'
  if (path.startsWith('vendor/')) return 'vendor'
  if (path.startsWith('alaira/evidencias/') || /^alaira-core\/docs\/.*\/evidencia(?:s)?\//i.test(path)) return 'evidence'
  if (maintainerSkills.test(path) || explicitAlias.test(path)) return 'maintainer-skill'
  if (skills.some(root => path.startsWith(root))) return 'runtime-skill'
  if (ruleName.test(path) || ruleDirectory.test(path) || path.endsWith('.mdc')) return 'maintainer-instruction'
  if (/^(?:docs\/(?:persistence-changes|upgrade-guide)\/)/.test(path)) return 'versioned-record'
  if (/^(?:alaira\/docs\/|alaira-core\/docs\/|docs\/(?:defensive-patterns|core-guidelines|subsystems|alaira)\/|\.agents\/notes\/(?:implemented|proposed)\/)/.test(path)
    || structural.test(path.split('/').at(-1) ?? '') || path === 'alaira-core/README.md') return 'active-architecture-spec'
  return 'human-product-doc'
}

function kindOf(path) {
  if (skillName.test(path)) return 'skill-entry'
  if (explicitAlias.test(path)) return 'skill-alias'
  if (ruleName.test(path) || ruleDirectory.test(path) || path.endsWith('.mdc')) return 'rule'
  if (metadata.test(path)) return 'doc-metadata'
  if (docExt.test(path) || manualName.test(path)) return 'document'
  return undefined
}

const claimScopes = new Set(['maintainer-instruction', 'maintainer-skill', 'active-architecture-spec', 'runtime-skill'])
// This review is tied to exact Git blobs, not applied by filename after edits.
const reviewed = (rows) => rows.map(([startLine, endLine, category, basis]) => ({
  startLine, endLine, category, status: 'reviewed', basis,
}))
const code = 'code-restatement', mechanical = 'mechanically-enforceable', judgment = 'judgment'
const reviews = new Map([
  ['90a642edd8dc9d9a636596b7ac21b439a9fa89bd', reviewed([
    [3, 3, judgment, 'Architecture reading is task routing, not an acceptance criterion.'],
    [7, 7, mechanical, 'Persistence catalog, change, release, and format gates cover related predicates; verify exact subset before removal.'],
    [7, 7, judgment, 'When consumers and on-disk compatibility need coordinated migration warrants review.'],
    [9, 9, code, 'Redundant with the preceding acknowledgment and the named persistence change gate.'],
    [11, 11, judgment, 'What is externally perceptible is semantic even if upgrade-guide structure can be checked.'],
    [13, 13, mechanical, 'Application entry point and supported profile inventory can be checked statically.'],
    [17, 79, code, 'Git tree/package manifests give current directory layout; the table is derivable.'],
    [81, 81, code, 'Product/experimental classification resides in scripts/product-package-policy.ts.'],
    [85, 109, code, 'The package scripts, engines field, and Makefile are executable sources of truth.'],
    [113, 113, judgment, 'Whether remediation needs user-approved escalation depends on evidence and permission.'],
    [117, 120, judgment, 'Select checks that match the risk of the changed surface.'],
    [121, 121, code, 'Root scripts and coverage workflow define the CI coverage entry point.'],
    [122, 122, mechanical, 'A build gate can bind checks to current artifacts; when to run locally still depends on scope.'],
    [123, 123, judgment, 'Opting into a native-picker-specific comparison depends on the task.'],
    [127, 127, judgment, 'Platform-specific signing workflow is need-to-read routing.'],
    [129, 129, mechanical, 'Config tags and metadata syntax belong to parser tests; credential handling is also a separate permission concern.'],
    [133, 133, mechanical, 'Existing verify-package-meta, verify-package-dependencies, and verify-package-paths checks cover machine-readable portions.'],
    [134, 134, mechanical, 'ESM/TypeScript import and build-plane metadata are checkable; verify-cordis-config already checks plugin resolver dependencies.'],
    [135, 135, mechanical, 'Registration lifecycle can use a disposer-returning API and reversible-registration test.'],
    [136, 136, mechanical, 'Event tags and docs are statically checkable; executable reader-compatibility samples can cover deliberate legacy cases.'],
    [137, 137, mechanical, 'Closed vs extensible union behavior can be represented and tested through TypeScript.'],
    [138, 138, judgment, 'Delegation vs intentional short circuit is semantic; accept only narrower typed or behavior-tested rules.'],
    [139, 139, mechanical, 'A replay parity probe can compare the same recorded and observed model request for specific inputs.'],
    [140, 140, judgment, 'Task routing to the projection skill; test actual value separately.'],
    [141, 141, mechanical, 'A path-triggered architecture review/check is possible; plugin design itself is judgment.'],
    [142, 144, judgment, 'Seam ownership, dependency tradeoffs, and placement of defaults involve design choices.'],
    [145, 147, mechanical, 'Config validation, error-on-invalid-input behavior, and branded identifiers are candidates for executable enforcement.'],
    [148, 148, judgment, 'Recognizing an actual trust boundary requires domain context.'],
    [149, 149, mechanical, 'Existing verify-no-unknown-casts verifies the legacy exception baseline.'],
    [150, 151, mechanical, 'Compiler graph and source/artifact import plans can be verified by clean builds.'],
    [152, 152, judgment, 'Error containment and user-actionable ownership require design review beyond error class constraints.'],
    [153, 153, mechanical, 'Existing verify-empty-catch is a direct check; compare actual coverage first.'],
    [154, 154, judgment, 'Whether a comment restates behavior or explains an obligation is semantic.'],
    [155, 155, mechanical, 'Existing verify-concrete-terms gate covers this terminology rule.'],
    [156, 157, judgment, 'Parallel-value symmetry and useful test descriptions require review.'],
    [158, 158, mechanical, 'Archived note immutability has a dedicated existing checker.'],
    [158, 159, judgment, 'New durable rationale and designer approval are human judgments.'],
    [160, 160, mechanical, 'Locale ownership is enforced by verify-client-ui-i18n; copy style is separable.'],
    [160, 162, judgment, 'UI style, design entry points, and whether a preview materially shows the change depend on scope.'],
    [163, 163, mechanical, 'Snapshot vendor/platform and ownership conventions can be checked for specific changed surfaces.'],
    [163, 165, judgment, 'Deciding non-trivial visibility and lifecycle coverage is not reducible to pathname matching alone.'],
    [166, 166, mechanical, 'A changed-surface detector can require both SDK projections and assert emitted parity.'],
    [167, 167, judgment, 'Branch topology and rewrite authorization remain external to source checks.'],
    [168, 168, mechanical, 'PR label taxonomy can be validated by a read-only metadata check.'],
    [169, 170, judgment, 'PR narrative and urgency labels are semantic.'],
    [171, 171, mechanical, 'A byte-level final-newline check is needed; git diff --check alone does not enforce exactly one.'],
    [175, 177, judgment, 'Review/reading choices depend on the surface and cannot be proved by a success status.'],
    [181, 181, mechanical, 'Compiler options and export JSDoc structure already have source configurations and a named checker.'],
    [181, 185, judgment, 'Non-obvious obligations, useful bilingual documentation, and justified exceptions require review.'],
    [189, 189, mechanical, 'Symlink targets and documentation budgets can be checked from Git and the existing budget gate.'],
    [193, 193, judgment, 'Vendor patch retirement or reapplication depends on the diff and upstream behavior.'],
  ])],
  ['4fa5598063973621e0ab5681edb2724e0702acdf', reviewed([
    [3, 3, code, 'Directory ownership and paths can be derived from the worktree; archive-reading policy is separable.'],
    [3, 3, judgment, 'Historical access and scope are intent/authorization, not a lint.'],
    [6, 7, judgment, 'Remote publication and external accounts require current user authorization; text cannot grant it.'],
    [8, 8, mechanical, 'Verify an offline profile and absence of telemetry/session export using a runtime probe.'],
    [9, 9, judgment, 'Access to private sessions is a permission obligation, not something a repo test can authorize.'],
    [10, 10, mechanical, 'GPU model and no-fallback behavior can be enforced in launch preflight.'],
    [11, 11, mechanical, 'Check disallowed commit trailers in the intended integration scope.'],
    [12, 16, judgment, 'Delegation, environment selection, and credential use depend on current approval.'],
    [18, 19, mechanical, 'The verifier is executable and can distinguish fixture and real-inference counts.'],
    [20, 21, judgment, 'Work coordination and deciding whether an adjacent defect is the same require judgment.'],
    [22, 23, judgment, 'Prioritization and an external source of intent are not mechanically provable.'],
  ])],
])
export function registeredReview(blob) { return reviews.get(blob) ?? [] }

function classify(text, code) {
  if (code || /^\s*(?:pnpm|npm|make|node)\s+/.test(text)) {
    return { category: 'code-restatement', basis: 'command-or-code-example; confirm whether illustrative or the only contract' }
  }
  if (/\b(?:lint|linter|script|test|type|compiler|schema|checker|ci)\b.{0,55}\b(?:enforc|reject|guarantee|require|validat|checks?)/i.test(text)
    || /\b(?:enforced|checked|validated|rejected) by\b/i.test(text)) {
    return { category: 'mechanically-enforceable', basis: 'static or test enforcement signal; identify the actual check and demonstrate a failing input' }
  }
  if (/\b(?:trade-?offs?|judg(?:e|ment)|prefer|consider|where appropriate|decide|weigh|deliberate|designer approval)\b|\b(?:prefi[ei]r|criterio|decidir|juicio)\b/i.test(text)) {
    return { category: 'judgment', basis: 'discretionary language; verify whether an enforceable subclaim can be separated' }
  }
  if (/\b(?:must|always|never|required|forbid|do not|only when|ensure)\b|\b(?:debe[nr]?|prohibid[oa]|nunca|siempre)\b/i.test(text)) {
    return { category: 'mechanically-enforceable', basis: 'normative language only; check feasibility, approval, and exceptions before acting' }
  }
  return { category: needsReview, basis: 'no reliable automatic classification' }
}

/** Return candidate claim ranges, including examples; do not serialize human or model text. */
export function claimRanges(document) {
  const lines = document.split(/\r?\n/)
  const ranges = []
  let start = -1, parts = [], fence
  const emit = () => {
    if (start < 0) return
    const code = Boolean(fence)
    ranges.push({ startLine: start + 1, endLine: start + parts.length, status: 'inferred', ...classify(parts.join(' '), code) })
    start = -1
    parts = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const boundary = line.match(/^ {0,3}(`{3,}|~{3,})/)
    if (fence) {
      parts.push(line)
      if (boundary?.[1][0] === fence[0] && boundary[1].length >= fence.length) { emit(); fence = undefined }
      continue
    }
    if (boundary) {
      emit()
      start = i
      parts = [line]
      fence = boundary[1]
      continue
    }
    if (!line.trim() || /^ {0,3}#{1,6}(?:\s|$)/.test(line) || /^ {0,3}(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      emit()
      continue
    }
    // Separate list assertions and table rows, while retaining wrapped continuation text.
    if (/^\s*(?:(?:[-+*]|\d+[.)])\s+|\|)/.test(line)) emit()
    if (start < 0) start = i
    parts.push(line)
  }
  emit()
  return ranges
}

function blobContents(cwd, rows) {
  const input = rows.map(row => row.blob).join('\n') + '\n'
  const output = git(cwd, ['cat-file', '--batch'], input)
  const result = new Map()
  let off = 0
  for (const row of rows) {
    const end = output.indexOf(10, off)
    if (end < off) throw new Error('git cat-file response ended before its header')
    const header = output.toString('ascii', off, end)
    if (header !== `${row.blob} blob ${row.bytes}`) throw new Error(`unexpected blob header for ${row.path}`)
    off = end + 1
    result.set(row.blob, output.toString('utf8', off, off + row.bytes))
    off += row.bytes
    if (output[off++] !== 10) throw new Error(`missing blob separator for ${row.path}`)
  }
  if (off !== output.length) throw new Error('git cat-file returned trailing bytes')
  return result
}

function* chunks(rows) {
  let part = [], bytes = 0
  for (const row of rows) {
    if (bytes + row.bytes > 4 * 1024 * 1024 && part.length) { yield part; part = []; bytes = 0 }
    part.push(row)
    bytes += row.bytes
  }
  if (part.length) yield part
}

const reviewDir = 'alaira/evidencias/agent-context-ablation/reviews'

function checkedInReviews(cwd, revision) {
  const commit = git(cwd, ['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`]).toString().trim()
  const entries = git(cwd, ['ls-tree', '-r', '-l', '-z', commit, '--', `${reviewDir}/`]).toString('utf8')
    .split('\0').filter(Boolean)
  const documents = []
  for (const entry of entries) {
    const separator = entry.indexOf('\t')
    const path = entry.slice(separator + 1)
    const name = path.slice(reviewDir.length + 1)
    if (!path.startsWith(reviewDir + '/') || name.includes('/') || !name.endsWith('.json')) continue
    const [mode, objectType, blob, bytes] = entry.slice(0, separator).trim().split(/\s+/)
    if (mode !== '100644' || objectType !== 'blob' || !/^[0-9a-f]{40}$/.test(blob) ||
      !/^\d+$/.test(bytes) || Number(bytes) > 4 * 1024 * 1024) throw new Error(`invalid claim review blob: ${path}`)
    documents.push({ path, text: git(cwd, ['cat-file', 'blob', blob]).toString('utf8') })
  }
  return parseReviewDocuments(documents)
}

/** Return Git-tracked documentation metadata; private archives and snapshots are never opened. */
export function* inventory({ cwd = process.cwd(), revision = 'HEAD', reviewsRevision = 'HEAD', prefixes = [], claims = true, requireReviewedBlobs = false } = {}) {
  const commit = git(cwd, ['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`]).toString().trim()
  const paths = git(cwd, ['ls-tree', '-r', '-l', '-z', commit]).toString('utf8').split('\0').filter(Boolean)
  const entries = paths.map(entry => {
    const match = /^([0-7]+) blob ([0-9a-f]+)\s+(\d+)\t([\s\S]+)$/.exec(entry)
    if (!match) return undefined
    const [, mode, blob, size, path] = match
    return { path, bytes: Number(size), mode, blob, kind: kindOf(path) }
  }).filter(Boolean)
  const skillRoots = entries.filter(entry => entry.kind === 'skill-entry')
    .map(entry => entry.path.slice(0, entry.path.lastIndexOf('/') + 1)).filter(Boolean)
  const documents = entries.flatMap(entry => {
    if (entry.kind) return [entry]
    if (entry.mode === '120000') return [{ ...entry, kind: 'symlink' }]
    if (maintainerSkills.test(entry.path) || skillRoots.some(root => entry.path.startsWith(root))) {
      return [{ ...entry, kind: 'skill-support' }]
    }
    return []
  })
  const annotations = claims ? checkedInReviews(cwd, reviewsRevision) : new Map()
  const reviewKey = row => `${row.path}\0${row.blob}`
  const eligibleForClaims = row => row.mode !== '120000' && !['doc-metadata', 'skill-support'].includes(row.kind) &&
    (claimScopes.has(row.scope) || row.scope === 'human-product-doc' && annotations.has(reviewKey(row)))
  const scoped = documents.map(row => ({ ...row, scope: scopeOf(row.path, skillRoots) }))
  if (requireReviewedBlobs) {
    if (!claims) throw new Error('--require-reviewed-blobs requires claim classification')
    const eligible = new Set(scoped.filter(eligibleForClaims).map(reviewKey))
    for (const key of annotations.keys()) {
      if (!eligible.has(key)) throw new Error(`review does not match an eligible baseline blob: ${key.split('\0')[0]}`)
    }
  }
  const scopes = prefixes.map(prefix => prefix.replace(/\/$/, ''))
  for (const part of chunks(scoped.filter(e => !scopes.length || scopes.some(prefix => e.path === prefix || e.path.startsWith(prefix + '/'))))) {
    const selected = claims ? part.filter(eligibleForClaims) : []
    const contents = selected.length ? blobContents(cwd, selected) : new Map()
    const eligible = new Set(selected)
    for (const row of part) {
      const text = eligible.has(row) ? contents.get(row.blob) : undefined
      const reviewed = text === undefined ? [] : [
        ...registeredReview(row.blob), ...(annotations.get(`${row.path}\0${row.blob}`) ?? []),
      ]
      const ranges = text === undefined ? [] : overlayReviewClaims(claimRanges(text), reviewed, text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0))
      yield {
        commit, ...row,
        claimStatus: text === undefined ? 'metadata-only' : ranges.some(range => range.status === 'reviewed')
          ? 'contains-reviewed-ranges' : 'inferred-only',
        claims: ranges,
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = { prefixes: [] }
  const args = process.argv.slice(2)
  while (args.length) {
    const arg = args.shift()
    if (arg === '--require-reviewed-blobs') options.requireReviewedBlobs = true
    else if (arg === '--metadata-only') options.claims = false
    else if (arg === '--rev' && args.length) options.revision = args.shift()
    else if (arg === '--reviews-rev' && args.length) options.reviewsRevision = args.shift()
    else if (arg === '--path' && args.length) options.prefixes.push(args.shift())
    else throw new Error('Usage: node scripts/agent-context-inventory.mjs [--rev REV] [--reviews-rev REV] [--path PATH]... [--metadata-only] [--require-reviewed-blobs]')
  }
  for (const entry of inventory(options)) process.stdout.write(JSON.stringify(entry) + '\n')
}
