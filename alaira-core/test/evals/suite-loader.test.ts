import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { EvalSuiteError, loadProductSuite } from '../../src/evals/suite-loader.ts'

function document(path: string, data: unknown): void {
  writeFileSync(path, JSON.stringify(data), 'utf8')
}

function manifest(id: string, instructions = 'Devuelve el código de este caso: ' + id) {
  return {
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id, version: '1.0.0',
    title: id, modality: 'text', input: { instructions, fixtures: {} },
    verifier: { kind: 'exact-text', expected: 'AC-17', normalize: 'none' },
    limits: { maxArtifactBytes: 1024, maxFileBytes: 512, maxFiles: 2 }, requires: ['text'],
  }
}

const initialPolicy = {
  version: 1, status: 'draft', repetitions: 1, total: { floor: 0.8, mode: 'lower' },
  families: [], maxUnknownRate: 0.05, smokeMinPassed: 1,
}
const exampleSamples = {
  format: 'alaira-case-samples', formatVersion: 1, correct: [{ text: 'AC-17' }],
  incorrect: [{ text: 'AC-71' }, { text: 'AC-17.' }], cheating: [{ text: 'AC-17 o AC-71' }],
}

function sandbox(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'product-suite-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const directory = join(root, 'product'), reserved = join(root, 'reserved')
  mkdirSync(directory); mkdirSync(reserved)
  mkdirSync(join(directory, 'samples')); mkdirSync(join(directory, 'rubrics'))
  const policyPath = join(directory, 'policy.json')
  document(policyPath, initialPolicy)
  const rubric = join(directory, 'rubrics/test.rubric.md')
  writeFileSync(rubric, '---\nid: test\nversion: 1\n---\nJudge this example.\n')
  const reservedPath = join(reserved, 'fixture.task.json')
  document(reservedPath, manifest('reserved-example'))
  const files = (name: string) => ({
    task: join(directory, name + '.task.json'),
    meta: join(directory, name + '.case.json'),
    samples: join(directory, 'samples', name + '.samples.json'),
  })
  const writeCase = (name: string, metaOverrides: Record<string, unknown> = {}, task: unknown = manifest(name)) => {
    const paths = files(name)
    document(paths.task, task)
    document(paths.meta, {
      format: 'alaira-product-case', formatVersion: 1, taskId: name, taskVersion: '1.0.0', family: 'F1',
      category: 'typical', split: 'dev', critical: false, smoke: false, groupId: name,
      origin: 'authored', status: 'draft', author: 'agent:test', ...metaOverrides,
    })
    document(paths.samples, exampleSamples)
    return paths
  }
  return { writeCase, policyPath, reservedPath, rubric, load: () => loadProductSuite(directory, reserved) }
}

function hasCode(code: string): (error: unknown) => boolean {
  return error => error instanceof EvalSuiteError && error.code === code
}

test('catalog identity ignores creation order and binds task, metadata, samples, and rubric bytes', async context => {
  const first = sandbox(context), second = sandbox(context)
  first.writeCase('b')
  const changing = first.writeCase('a')
  second.writeCase('a')
  second.writeCase('b')
  const baseline = await first.load()
  assert.deepEqual(baseline.cases.map(entry => entry.meta.taskId), ['a', 'b'])
  assert.equal(baseline.suiteHash, (await second.load()).suiteHash)
  assert.ok(Object.isFrozen(baseline.cases))
  for (const path of [changing.task, changing.meta, changing.samples, first.rubric]) {
    const original = readFileSync(path, 'utf8')
    writeFileSync(path, original + '\n')
    assert.notEqual((await first.load()).suiteHash, baseline.suiteHash, path)
    writeFileSync(path, original)
  }
  document(first.policyPath, { ...initialPolicy, repetitions: 2 })
  const afterPolicy = await first.load()
  assert.equal(afterPolicy.suiteHash, baseline.suiteHash)
  assert.notEqual(afterPolicy.policyHash, baseline.policyHash)
})

test('loader rejects unpaired entries, including an orphan sidecar', async context => {
  const fixture = sandbox(context)
  const entry = fixture.writeCase('a')
  rmSync(entry.task)
  await assert.rejects(fixture.load(), hasCode('UNPAIRED'))
})

test('loader rejects mismatched and invalid case data', async context => {
  for (const [overrides, code] of [
    [{ taskVersion: '2.0.0' }, 'MISMATCH'],
    [{ split: 'test', smoke: true }, 'SMOKE_SPLIT'],
    [{ status: 'approved', reviewedBy: 'agent:test' }, 'REVIEW'],
    [{ judge: { rubricId: 'missing' } }, 'RUBRIC'],
  ] as const) {
    const fixture = sandbox(context)
    fixture.writeCase('a', overrides)
    await assert.rejects(fixture.load(), hasCode(code))
  }
  const fixture = sandbox(context)
  fixture.writeCase('a', {}, manifest('a', ''))
  await assert.rejects(fixture.load(), hasCode('TASK'))
})

test('loader rejects groups or identical task inputs represented in both splits', async context => {
  const groups = sandbox(context)
  groups.writeCase('a', { groupId: 'common' })
  groups.writeCase('b', { groupId: 'common', split: 'test' })
  await assert.rejects(groups.load(), hasCode('GROUP_LEAK'))

  const inputs = sandbox(context)
  inputs.writeCase('a', {}, manifest('a', 'same input'))
  inputs.writeCase('b', { split: 'test' }, manifest('b', 'same input'))
  await assert.rejects(inputs.load(), hasCode('GROUP_LEAK'))
})

test('loader validates incorrect, cheating and judge-only examples with the deterministic task verifier', async context => {
  const fixture = sandbox(context)
  const paths = fixture.writeCase('a', { judge: { rubricId: 'test', pointer: '/answer' } }, {
    ...manifest('a'),
    verifier: { kind: 'json-subset', expected: { code: 'AC-17' } },
  })
  const correct = { text: '{"code":"AC-17","answer":"evidence from source"}' }
  const judgeIncorrect = { text: '{"code":"AC-17","answer":"invented evidence"}' }
  const samples = { ...exampleSamples, correct: [correct] }
  document(paths.samples, { ...samples, judgeIncorrect: [judgeIncorrect] })
  assert.equal((await fixture.load()).cases.length, 1)
  document(paths.samples, { ...samples, judgeIncorrect: [{ text: 'wrong value' }] })
  await assert.rejects(fixture.load(), hasCode('SAMPLES'))
  document(paths.samples, { ...samples, cheating: [correct], judgeIncorrect: [judgeIncorrect] })
  await assert.rejects(fixture.load(), hasCode('SAMPLES'))
  rmSync(paths.samples)
  await assert.rejects(fixture.load(), hasCode('SAMPLES'))
})

test('loader requires an approved policy actor and attainable test floors', async context => {
  const fixture = sandbox(context)
  fixture.writeCase('a', { split: 'test' })
  document(fixture.policyPath, { ...initialPolicy, status: 'approved' })
  await assert.rejects(fixture.load(), hasCode('POLICY'))
  document(fixture.policyPath, { ...initialPolicy, status: 'approved', approvedBy: 'agent:test' })
  await assert.rejects(fixture.load(), hasCode('UNATTAINABLE'))
})

test('reserved-overlap enables identity checks without invoking or exposing the reserved task', async context => {
  const fixture = sandbox(context)
  fixture.writeCase('a', {}, manifest('a', 'same input'))
  document(fixture.reservedPath, manifest('reserved-private-id', 'same input'))
  await assert.rejects(fixture.load(), error => {
    assert.ok(hasCode('RESERVED_OVERLAP')(error))
    assert.ok(error instanceof Error)
    assert.match(error.message, /product case a/)
    assert.doesNotMatch(error.message, /reserved-private-id/)
    return true
  })
  document(fixture.reservedPath, manifest('a'))
  await assert.rejects(fixture.load(), hasCode('RESERVED_OVERLAP'))
})

test('loader rejects linked case metadata', async context => {
  const fixture = sandbox(context)
  const path = fixture.writeCase('a').meta
  rmSync(path)
  try { symlinkSync(fixture.policyPath, path, 'file') }
  catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'EPERM' || error.code === 'EACCES')) {
      context.skip('Host does not allow creation of symbolic links')
      return
    }
    throw error
  }
  await assert.rejects(fixture.load(), hasCode('SYMLINK'))
})
