/** Deterministic verifier coverage; artifacts are explicit data and no candidate content is executed. */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from '../harness.ts'
import {
  DEFAULT_LIMITS,
  TaskCatalog,
  TaskSuiteError,
  evaluateTask,
  hashValue,
  loadTaskCatalog,
  normalizeArtifact,
  normalizeTaskPath,
  parseTaskManifest,
  stableStringify,
  type TaskDefinition,
} from '../../src/tasks/index.ts'

const packageRoot = join(import.meta.dirname, '../..')
const taskDir = join(packageRoot, 'tasks')
const fixtureDir = join(import.meta.dirname, 'fixtures')

function loadOnly(name: string): TaskDefinition {
  const catalog = loadTaskCatalog(join(fixtureDir, name))
  const definition = catalog.list()[0]
  if (definition === undefined) throw new Error(`Fixture catalog ${name} is empty`)
  return definition
}

function inline(overrides: Record<string, unknown> = {}): TaskDefinition {
  return parseTaskManifest({
    suite: 'alaira-task-suite',
    suiteVersion: '1.0.0',
    id: 'inline-task',
    version: '1.0.0',
    title: 'Inline task',
    modality: 'text',
    input: { fixtures: {} },
    verifier: { kind: 'exact-text', expected: 'ok', normalize: 'none' },
    requires: [],
    ...overrides,
  }, 'inline.task.json')
}

function thrown(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error('Expected the call to throw')
}

describe('catalog', () => {
  it('loads every task in deterministic id order with a stable hash', () => {
    const first = loadTaskCatalog(taskDir)
    const second = loadTaskCatalog(taskDir)
    expect(first.list().map(entry => `${entry.manifest.id}@${entry.manifest.version}`)).toEqual([
      'files-greeting@1.0.0',
      'git-snapshot@1.0.0',
      'git-snapshot@1.0.1',
      'json-status@1.0.0',
      'text-checks@1.0.0',
      'text-greeting@1.0.0',
    ])
    expect(first.hash).toMatch(/^[a-f0-9]{64}$/)
    expect(second.hash).toBe(first.hash)
    expect(Object.isFrozen(first.list())).toBe(true)
  })

  it('resolves exact revisions and rejects unknown ones', () => {
    const catalog = loadTaskCatalog(taskDir)
    expect(catalog.get('text-greeting', '1.0.0').manifest.title).toBe('Return the canonical greeting')
    expect(thrown(() => catalog.get('text-greeting', '9.9.9'))).toMatchObject({ code: 'TASK_NOT_FOUND' })
  })

  it('rejects empty, malformed, unsafe and mismatched catalogs', () => {
    expect(thrown(() => loadTaskCatalog(join(fixtureDir, 'empty')))).toMatchObject({ code: 'EMPTY_CATALOG' })
    expect(thrown(() => loadTaskCatalog(join(fixtureDir, 'invalid-manifest')))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => loadTaskCatalog(join(fixtureDir, 'traversal')))).toMatchObject({ code: 'UNSAFE_PATH' })
    expect(thrown(() => loadTaskCatalog(join(fixtureDir, 'mismatch')))).toMatchObject({ code: 'INVALID_MANIFEST' })
    const error = thrown(() => loadTaskCatalog(join(fixtureDir, 'traversal')))
    expect(error).toBeInstanceOf(TaskSuiteError)
  })

  it('rejects duplicate task identities', () => {
    expect(thrown(() => loadTaskCatalog(join(fixtureDir, 'duplicate')))).toMatchObject({ code: 'DUPLICATE_TASK' })
  })

  it('builds a different hash when a manifest revision changes', () => {
    const first = TaskCatalog.from([inline()])
    const second = TaskCatalog.from([inline({ title: 'Changed title' })])
    expect(first.hash).not.toBe(second.hash)
  })
})

describe('path normalization', () => {
  it('normalizes separators and rejects absolute, empty, traversal and NUL forms', () => {
    expect(normalizeTaskPath('a\\b.txt')).toBe('a/b.txt')
    for (const path of ['', '/a', 'C:/a', 'C:\\a', 'a//b', 'a/./b', 'a/../b', './a', 'a\0b']) {
      expect(thrown(() => normalizeTaskPath(path))).toMatchObject({ code: 'UNSAFE_PATH' })
    }
  })

  it('rejects unsafe fixture paths during manifest parsing', () => {
    expect(thrown(() => inline({ input: { fixtures: { '../escape.txt': 'x' } } }))).toMatchObject({ code: 'UNSAFE_PATH' })
    expect(thrown(() => inline({ input: { fixtures: { 'C:\\escape.txt': 'x' } } }))).toMatchObject({ code: 'UNSAFE_PATH' })
    expect(thrown(() => inline({ input: { fixtures: { 'a\\b.txt': 'x', 'a/b.txt': 'y' } } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
  })
})

describe('unsupported declarations', () => {
  it('returns unsupported for an unimplemented verifier without inspecting the artifact', async () => {
    const definition = loadOnly('unsupported-verifier')
    expect(definition.unsupportedReason).toBe('verifier-kind:regex-match')
    const result = await evaluateTask(definition, { text: 'anything' })
    expect(result).toMatchObject({
      status: 'unsupported',
      detail: 'verifier-kind:regex-match',
      artifactHash: null,
      baseline: false,
      evidenceKind: 'synthetic',
      metricValue: null,
    })
    expect(result.checks).toEqual([])
  })

  it('returns unsupported for missing capabilities and modalities', async () => {
    const capability = await evaluateTask(loadOnly('unsupported-capability'), { text: 'anything' })
    expect(capability).toMatchObject({ status: 'unsupported', detail: 'capability:network', metricValue: null })
    const modality = await evaluateTask(loadOnly('unsupported-modality'), { text: 'anything' })
    expect(modality).toMatchObject({ status: 'unsupported', detail: 'modality:image', metricValue: null })
  })
})

describe('exact-text verifier', () => {
  it('passes after the declared normalization', async () => {
    const definition = loadTaskCatalog(taskDir).get('text-greeting', '1.0.0')
    const result = await evaluateTask(definition, { text: '\r\nHello, Alaira!   \r\n' })
    expect(result.status).toBe('pass')
    expect(result.checks).toEqual([{ id: 'text.exact', status: 'pass', detail: null }])
    expect(result.metricValue).toBe(1)
  })

  it('reports a mismatch as fail with hashes but no content dump', async () => {
    const definition = loadTaskCatalog(taskDir).get('text-greeting', '1.0.0')
    const result = await evaluateTask(definition, { text: 'hello' })
    expect(result.status).toBe('fail')
    expect(result.metricValue).toBe(0)
    expect(result.detail).toBeNull()
    expect(result.checks).toHaveLength(1)
    expect(result.checks[0]?.status).toBe('fail')
    expect(result.checks[0]?.detail).toMatch(/^expectedSha256=[a-f0-9]{64} actualSha256=[a-f0-9]{64}$/)
  })

  it('reports malformed artifacts as error without an artifact hash', async () => {
    const definition = loadTaskCatalog(taskDir).get('text-greeting', '1.0.0')
    const result = await evaluateTask(definition, { text: 42 })
    expect(result).toMatchObject({
      status: 'error',
      detail: 'INVALID_ARTIFACT: Artifact text must be a string',
      artifactHash: null,
      metricValue: null,
    })
    expect(result.checks).toEqual([])
  })
})

describe('json-subset verifier', () => {
  it('accepts extra fields and rejects a changed primitive', async () => {
    const definition = loadTaskCatalog(taskDir).get('json-status', '1.0.0')
    const pass = await evaluateTask(definition, { text: '{"status":"ok","count":2,"extra":true}' })
    expect(pass.status).toBe('pass')
    const fail = await evaluateTask(definition, { text: '{"status":"ok","count":3}' })
    expect(fail.status).toBe('fail')
    expect(fail.checks.map(entry => entry.status)).toEqual(['pass', 'fail'])
    expect(fail.checks[1]?.detail).toBe('mismatch=$.count')
  })

  it('treats invalid JSON as an evaluation error', async () => {
    const definition = loadTaskCatalog(taskDir).get('json-status', '1.0.0')
    const result = await evaluateTask(definition, { text: '{not json' })
    expect(result.status).toBe('error')
    expect(result.metricValue).toBeNull()
    expect(result.checks).toEqual([{ id: 'json.parse', status: 'error', detail: 'Candidate text is not valid JSON' }])
  })

  it('requires the same array length and order', async () => {
    const definition = inline({ verifier: { kind: 'json-subset', expected: { items: [1, 2] } } })
    const result = await evaluateTask(definition, { text: '{"items":[2,1]}' })
    expect(result.status).toBe('fail')
    expect(result.checks[1]?.detail).toBe('mismatch=$.items[0]')
  })

  it('can reject extra object keys recursively when allowExtra is false', async () => {
    const definition = inline({
      verifier: { kind: 'json-subset', expected: { status: 'ok', nested: { count: 2 }, items: [1, 2] }, allowExtra: false },
    })
    const exact = await evaluateTask(definition, { text: '{"status":"ok","nested":{"count":2},"items":[1,2]}' })
    expect(exact.status).toBe('pass')

    const rootExtra = await evaluateTask(definition, { text: '{"status":"ok","nested":{"count":2},"items":[1,2],"extra":true}' })
    expect(rootExtra.status).toBe('fail')
    expect(rootExtra.checks[1]?.detail).toBe('mismatch=$.extra')

    const nestedExtra = await evaluateTask(definition, { text: '{"status":"ok","nested":{"count":2,"extra":true},"items":[1,2]}' })
    expect(nestedExtra.status).toBe('fail')
    expect(nestedExtra.checks[1]?.detail).toBe('mismatch=$.nested.extra')
  })
})

describe('text-checks verifier', () => {
  it('checks literals and a line ceiling independently', async () => {
    const definition = loadTaskCatalog(taskDir).get('text-checks', '1.0.0')
    const pass = await evaluateTask(definition, { text: 'Alaira\nsecond\nthird' })
    expect(pass.status).toBe('pass')
    const fail = await evaluateTask(definition, { text: 'TODO Alaira\nsecond\nthird\nfourth' })
    expect(fail.status).toBe('fail')
    expect(fail.checks.map(entry => `${entry.id}:${entry.status}`)).toEqual([
      'text.required:0:pass',
      'text.forbidden:0:fail',
      'text.lines:fail',
    ])
  })

  it('does not count a single trailing newline as an extra line', async () => {
    const definition = inline({ verifier: { kind: 'text-checks', required: [], forbidden: [], maxLines: 1 } })
    expect((await evaluateTask(definition, { text: 'one\n' })).status).toBe('pass')
    expect((await evaluateTask(definition, { text: 'one\ntwo' })).status).toBe('fail')
  })

  it('keeps literal matching case-sensitive by default and supports opt-in ignoreCase', async () => {
    const strict = inline({ verifier: { kind: 'text-checks', required: ['unknown'], forbidden: ['database'] } })
    const caseSensitive = await evaluateTask(strict, { text: 'UNKNOWN; DATABASE cause' })
    expect(caseSensitive.status).toBe('fail')
    expect(caseSensitive.checks.map(entry => `${entry.id}:${entry.status}`)).toEqual([
      'text.required:0:fail',
      'text.forbidden:0:pass',
    ])
    expect((await evaluateTask(strict, { text: 'UNKNOWN only' })).status).toBe('fail')

    const insensitive = inline({
      verifier: { kind: 'text-checks', required: ['search'], forbidden: ['cafeteria'], ignoreCase: true },
    })
    const pass = await evaluateTask(insensitive, { text: 'Search service is unavailable.' })
    expect(pass.status).toBe('pass')
    const forbidden = await evaluateTask(insensitive, { text: 'SEARCH is unavailable near the CAFETERIA.' })
    expect(forbidden.status).toBe('fail')
    expect(forbidden.checks.map(entry => `${entry.id}:${entry.status}`)).toEqual([
      'text.required:0:pass',
      'text.forbidden:0:fail',
    ])
  })

  it('preserves defaults for in-memory definitions that omit new options', async () => {
    const legacyJson = structuredClone(inline({
      verifier: { kind: 'json-subset', expected: { status: 'ok' }, allowExtra: true },
    }))
    delete (legacyJson.manifest.verifier as { allowExtra?: boolean }).allowExtra
    expect((await evaluateTask(legacyJson, { text: '{"status":"ok","extra":true}' })).status).toBe('pass')

    const legacyText = structuredClone(inline({
      verifier: { kind: 'text-checks', required: ['unknown'], forbidden: ['database'] },
    }))
    delete (legacyText.manifest.verifier as { ignoreCase?: boolean }).ignoreCase
    expect((await evaluateTask(legacyText, { text: 'unknown DATABASE' })).status).toBe('pass')
  })
})

describe('file-set verifier', () => {
  it('passes the expected text file and rejects missing or extra files', async () => {
    const definition = loadTaskCatalog(taskDir).get('files-greeting', '1.0.0')
    const pass = await evaluateTask(definition, { files: { 'src/greeting.txt': 'Hello, Alaira!\n' } })
    expect(pass.status).toBe('pass')
    expect(pass.checks.map(entry => entry.status)).toEqual(['pass', 'pass'])
    const missing = await evaluateTask(definition, { files: {} })
    expect(missing.status).toBe('fail')
    expect(missing.checks).toEqual([{ id: 'file.present:src/greeting.txt', status: 'fail', detail: 'missing' }])
    const extra = await evaluateTask(definition, {
      files: { 'src/greeting.txt': 'Hello, Alaira!\n', 'notes.txt': 'extra' },
    })
    expect(extra.status).toBe('fail')
    expect(extra.checks.at(-1)).toEqual({ id: 'file.extra:notes.txt', status: 'fail', detail: 'unexpected' })
  })

  it('normalizes candidate separators before matching', async () => {
    const definition = loadTaskCatalog(taskDir).get('files-greeting', '1.0.0')
    const result = await evaluateTask(definition, { files: { 'src\\greeting.txt': 'Hello, Alaira!\n' } })
    expect(result.status).toBe('pass')
  })

  it('compares a SHA-256 expectation', async () => {
    const digest = createHash('sha256').update('abc').digest('hex')
    const definition = inline({
      modality: 'files',
      verifier: { kind: 'file-set', expected: { 'a.txt': { kind: 'sha256', digest } }, allowExtra: false },
    })
    expect((await evaluateTask(definition, { files: { 'a.txt': 'abc' } })).status).toBe('pass')
    const fail = await evaluateTask(definition, { files: { 'a.txt': 'abd' } })
    expect(fail.status).toBe('fail')
    expect(fail.checks[1]?.detail).toMatch(/^expectedSha256=[a-f0-9]{64} actualSha256=[a-f0-9]{64}$/)
  })

  it('rejects a missing file artifact, traversal and non-string content', async () => {
    const definition = loadTaskCatalog(taskDir).get('files-greeting', '1.0.0')
    expect(await evaluateTask(definition, { text: 'not files' })).toMatchObject({
      status: 'error',
      detail: 'INVALID_ARTIFACT: File-set task requires a files artifact',
    })
    expect(await evaluateTask(definition, { files: { '../a.txt': 'x' } })).toMatchObject({
      status: 'error',
      detail: 'UNSAFE_PATH: Path contains an empty, current or parent segment: ../a.txt',
    })
    expect(await evaluateTask(definition, { files: { 'a.txt': 42 } })).toMatchObject({
      status: 'error',
      detail: 'INVALID_ARTIFACT: File a.txt must be a string',
    })
  })
})

describe('git-snapshot verifier', () => {
  it('does not accept a diff header forged inside an added content line',async()=>{
    const definition=inline({ modality:'git-snapshot',verifier:{ kind:'git-snapshot',diff:{ requiredPaths:['src/greeting.txt'] } } })
    const result=await evaluateTask(definition,{ git:{ diff:'+diff --git a/src/greeting.txt b/src/greeting.txt\n' } })
    expect(result.checks.find(row=>row.id==='git.diff.required:0')?.status).toBe('fail')
  })
  const diff = [
    'diff --git a/src/greeting.txt b/src/greeting.txt',
    '--- a/src/greeting.txt',
    '+++ b/src/greeting.txt',
    '@@ -1 +1 @@',
    '-Hello',
    '+Hello, Alaira!',
  ].join('\n')

  it('checks captured status, required paths, forbidden paths and required lines', async () => {
    const definition = loadTaskCatalog(taskDir).get('git-snapshot', '1.0.0')
    const pass = await evaluateTask(definition, { git: { status: '?? src/greeting.txt\n', diff } })
    expect(pass.status).toBe('pass')
    const crlf = await evaluateTask(definition, { git: { status: '?? src/greeting.txt\r\n', diff: diff.replaceAll('\n', '\r\n') } })
    expect(crlf.status).toBe('pass')
    const forbidden = await evaluateTask(definition, {
      git: { status: '?? src/greeting.txt\n', diff: `${diff}\ndiff --git a/package.json b/package.json` },
    })
    expect(forbidden.status).toBe('fail')
    expect(forbidden.checks.some(entry => entry.id === 'git.diff.forbidden:0' && entry.status === 'fail')).toBe(true)
  })

  it('reports missing captures as fail and a missing git artifact as error', async () => {
    const definition = loadTaskCatalog(taskDir).get('git-snapshot', '1.0.0')
    const missingStatus = await evaluateTask(definition, { git: { diff } })
    expect(missingStatus.status).toBe('fail')
    expect(missingStatus.checks[0]).toEqual({ id: 'git.status', status: 'fail', detail: 'missing' })
    const missingDiff = await evaluateTask(definition, { git: { status: '?? src/greeting.txt\n' } })
    expect(missingDiff.status).toBe('fail')
    expect(missingDiff.checks.at(-1)).toEqual({ id: 'git.diff', status: 'fail', detail: 'missing' })
    expect(await evaluateTask(definition, { text: 'no git' })).toMatchObject({
      status: 'error',
      detail: 'INVALID_ARTIFACT: Git task requires a git artifact',
    })
  })
})

describe('artifact limits', () => {
  it('enforces file count, per-file bytes and total bytes', async () => {
    const filesTask = inline({
      modality: 'files',
      verifier: { kind: 'file-set', expected: { 'a.txt': { kind: 'text', text: 'a' } }, allowExtra: true },
      limits: { maxArtifactBytes: 1024, maxFileBytes: 16, maxFiles: 1 },
    })
    expect(await evaluateTask(filesTask, { files: { 'a.txt': 'a', 'b.txt': 'b' } })).toMatchObject({
      status: 'error',
      detail: 'LIMIT_EXCEEDED: Artifact exceeds 1 files',
    })
    const fileSizeTask = inline({
      modality: 'files',
      verifier: { kind: 'file-set', expected: { 'a.txt': { kind: 'text', text: 'a' } }, allowExtra: true },
      limits: { maxArtifactBytes: 1024, maxFileBytes: 3, maxFiles: 4 },
    })
    expect(await evaluateTask(fileSizeTask, { files: { 'a.txt': 'abcd' } })).toMatchObject({
      status: 'error',
      detail: 'LIMIT_EXCEEDED: File a.txt exceeds 3 bytes',
    })
    const totalTask = inline({ limits: { maxArtifactBytes: 5, maxFileBytes: 16, maxFiles: 4 } })
    expect(await evaluateTask(totalTask, { text: 'abcdef' })).toMatchObject({
      status: 'error',
      detail: 'LIMIT_EXCEEDED: Artifact exceeds 5 bytes',
    })
  })

  it('accepts manifests that tighten limits and rejects values above the hard caps', () => {
    expect(inline({ limits: { maxArtifactBytes: 10, maxFileBytes: 5, maxFiles: 1 } }).manifest.limits).toEqual({
      maxArtifactBytes: 10,
      maxFileBytes: 5,
      maxFiles: 1,
    })
    expect(inline().manifest.limits).toEqual(DEFAULT_LIMITS)
    for (const limits of [
      { maxArtifactBytes: 16_777_217 },
      { maxFileBytes: 4_194_305 },
      { maxFiles: 1_025 },
      { maxFiles: 0 },
      { maxFileBytes: 1.5 },
    ]) {
      expect(thrown(() => inline({ limits }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    }
  })

  it('hashes a normalized artifact deterministically', () => {
    const first = normalizeArtifact({ text: 'hello' }, DEFAULT_LIMITS)
    const second = normalizeArtifact({ text: 'hello' }, DEFAULT_LIMITS)
    expect(first.hash).toBe(second.hash)
    expect(first.artifact.text).toBe('hello')
  })
})

describe('synthetic result invariants', () => {
  it('marks every status as synthetic and never as a baseline', async () => {
    const pass = await evaluateTask(loadTaskCatalog(taskDir).get('text-greeting', '1.0.0'), { text: 'Hello, Alaira!' })
    const fail = await evaluateTask(loadTaskCatalog(taskDir).get('text-greeting', '1.0.0'), { text: 'no' })
    const error = await evaluateTask(loadTaskCatalog(taskDir).get('text-greeting', '1.0.0'), {})
    const unsupported = await evaluateTask(loadOnly('unsupported-capability'), {})
    for (const result of [pass, fail, error, unsupported]) {
      expect(result.evidenceKind).toBe('synthetic')
      expect(result.baseline).toBe(false)
      expect(Object.isFrozen(result)).toBe(true)
      expect(Object.isFrozen(result.checks)).toBe(true)
    }
    expect([pass.metricValue, fail.metricValue, error.metricValue, unsupported.metricValue]).toEqual([1, 0, null, null])
  })

  it('produces identical results for identical explicit inputs', async () => {
    const definition = loadTaskCatalog(taskDir).get('json-status', '1.0.0')
    const artifact = { text: '{"status":"ok","count":2}' }
    expect(await evaluateTask(definition, artifact)).toEqual(await evaluateTask(definition, artifact))
  })

  it('never executes candidate text that resembles a host command', async () => {
    const marker = join(tmpdir(), `alaira-task-suite-${randomUUID()}.txt`)
    writeFileSync(marker, 'keep', 'utf8')
    try {
      const definition = inline({ verifier: { kind: 'exact-text', expected: marker, normalize: 'none' } })
      const result = await evaluateTask(definition, { text: `Remove-Item -LiteralPath '${marker}' -Force` })
      expect(result.status).toBe('fail')
      expect(existsSync(marker)).toBe(true)
      expect(readFileSync(marker, 'utf8')).toBe('keep')
    } finally {
      rmSync(marker, { force: true })
    }
  })
})

describe('manifest validation', () => {
  it('rejects malformed identities, metrics and empty assertions', () => {
    expect(thrown(() => inline({ id: '../bad' }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ version: 'one' }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ metric: { name: 'm', unit: 'percent' } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ verifier: { kind: 'text-checks', required: [], forbidden: [], maxLines: null } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ verifier: { kind: 'json-subset', expected: {}, allowExtra: 'false' } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ verifier: { kind: 'text-checks', required: ['x'], ignoreCase: 'true' } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ modality: 'files', verifier: { kind: 'file-set', expected: {} } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ modality: 'git-snapshot', verifier: { kind: 'git-snapshot' } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
    expect(thrown(() => inline({ verifier: { kind: 'exact-text', expected: 'ok', normalize: 'upper' } }))).toMatchObject({ code: 'INVALID_MANIFEST' })
  })

  it('serializes canonical JSON with sorted keys', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}')
  })
})


describe('review regressions', () => {
  it('owns immutable definitions, catalog entries and result details', async () => {
    const expected = { nested: { value: 'original' } }
    const definition = inline({ verifier: { kind: 'json-subset', expected }, metric: { name: 'success', unit: 'ratio' } })
    const hash = definition.manifestHash
    expected.nested.value = 'changed'
    expect(await evaluateTask(definition, { text: '{"nested":{"value":"original"}}' })).toMatchObject({ status: 'pass', manifestHash: hash })
    expect(Object.isFrozen(definition.manifest.verifier)).toBe(true)
    const mutable = structuredClone(definition)
    const catalog = TaskCatalog.from([mutable])
    Object.assign(mutable.manifest, { title: 'changed' })
    expect(catalog.list()[0]?.manifest.title).toBe('Inline task')
    expect(Object.isFrozen(catalog)).toBe(true)
    expect(Object.isFrozen(catalog.list()[0]?.manifest)).toBe(true)
    const result = await evaluateTask(definition, { text: '{}' })
    expect(Object.isFrozen(result.checks[0])).toBe(true)
    expect(Object.isFrozen(result.metric)).toBe(true)
    expect(Object.isFrozen(DEFAULT_LIMITS)).toBe(true)
  })

  it('retains prototype-named JSON keys in hashes and subset assertions', async () => {
    const expected = JSON.parse('{"__proto__":{"x":1}}') as unknown
    expect(hashValue(expected)).not.toBe(hashValue({}))
    expect(hashValue({ nested: expected })).not.toBe(hashValue({ nested: {} }))
    const definition = inline({ verifier: { kind: 'json-subset', expected } })
    expect(await evaluateTask(definition, { text: '{}' })).toMatchObject({ status: 'fail' })
    expect(await evaluateTask(definition, { text: '{"__proto__":{"x":1}}' })).toMatchObject({ status: 'pass' })
  })

  it.each([
    { unexpected: true },
    { input: { fixtures: {}, unexpected: true } },
    { limits: { unexpected: true } },
    { metric: { name: 'ok', unit: 'ratio', unexpected: true } },
    { verifier: { kind: 'exact-text', expected: 'ok', unexpected: true } },
    { verifier: { kind: 'json-subset', expected: {}, unexpected: true } },
    { verifier: { kind: 'text-checks', required: ['ok'], unexpected: true } },
    { modality: 'files', verifier: { kind: 'file-set', expected: { 'a.txt': { kind: 'text', text: 'ok', unexpected: true } } } },
    { modality: 'files', verifier: { kind: 'file-set', expected: { 'a.txt': { kind: 'sha256', digest: 'a'.repeat(64), unexpected: true } } } },
    { modality: 'files', verifier: { kind: 'file-set', expected: { 'a.txt': { kind: 'text', text: 'ok' } }, unexpected: true } },
    { modality: 'git-snapshot', verifier: { kind: 'git-snapshot', status: '', unexpected: true } },
    { modality: 'git-snapshot', verifier: { kind: 'git-snapshot', diff: { requiredLines: ['ok'], unexpected: true } } },
    { suiteVersion: '2.0.0' },
  ])('rejects unrecognized schema fields or versions: %j', (overrides) => {
    expect(thrown(() => inline(overrides))).toMatchObject({ code: 'INVALID_MANIFEST' })
  })

  it('rejects empty catalogs from both entry points', () => {
    expect(thrown(() => TaskCatalog.from([]))).toMatchObject({ code: 'EMPTY_CATALOG' })
    expect(thrown(() => loadTaskCatalog(join(fixtureDir, 'empty')))).toMatchObject({ code: 'EMPTY_CATALOG' })
  })

  it('rejects cyclic, sparse or non-JSON hash input', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    for (const value of [cyclic, new Array(1), new Date(), { value: undefined }]) {
      expect(thrown(() => hashValue(value))).toMatchObject({ code: 'INVALID_MANIFEST' })
    }
  })
})
