import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { JudgePort, JudgeRequest } from '../../src/evals/ports.ts'
import { hashValue } from '../../src/tasks/canonical.ts'
import { loadCalibration, runCalibration } from '../../src/launcher/eval-calibration.ts'
import type { EvalConfig } from '../../src/launcher/eval-config.ts'
import type { PreparedEvaluation } from '../../src/launcher/eval-compose.ts'
import type { ProductSuite } from '../../src/evals/types.ts'

const rubric = 'Assess whether the answer follows the source.'

function suiteFor(pointer?: string): ProductSuite {
  return {
    rubrics: [{ id: 'fixture-rubric', version: 1, text: rubric }],
    cases: [{ meta: { judge: { rubricId: 'fixture-rubric', ...(pointer === undefined ? {} : { pointer }) } } }],
  } as unknown as ProductSuite
}

function makeLabels(field?: string | readonly (string | undefined)[]) {
  return {
    format: 'alaira-inline-judge-labels', formatVersion: 1, labeler: 'agent:calibration-fixture',
    labels: Array.from({ length: 40 }, (_, index) => {
      const selectedField = Array.isArray(field) ? field[index] : field
      return {
        id: 'example-' + index,
        rubricId: 'fixture-rubric',
        input: 'Input ' + index,
        answer: 'Answer ' + index,
        label: index < 15 ? 'incorrect' as const : 'correct' as const,
        ...(selectedField === undefined ? {} : { field: selectedField }),
      }
    }),
  }
}

function setup(context: TestContext, name: string, field?: string | readonly (string | undefined)[]) {
  const root = mkdtempSync(join(tmpdir(), 'alaira-calibration-field-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const evaluatorRoot = join(root, 'evaluator')
  mkdirSync(evaluatorRoot, { recursive: true })
  const labels = makeLabels(field)
  const labelsPath = join(root, name + '-labels.json')
  const lockPath = join(root, 'gpu.lock')
  const evidencePath = join(evaluatorRoot, name + '.json')
  writeFileSync(labelsPath, JSON.stringify(labels), 'utf8')

  const requests: JudgeRequest[] = []
  const judge: JudgePort = {
    identity: 'local/calibration-fixture-judge',
    fingerprint: () => 'fixture-judge-fingerprint',
    async judge(request) {
      requests.push(request)
      const index = Number(request.answer.slice('Answer '.length))
      const verdict = request.field === '/only-unknown' && index === 39
        ? 'unknown' : index < 15 ? 'incorrect' : 'correct'
      return {
        status: 'ok', verdict: { verdict, explanation: 'Fixture judgment.' },
        cost: { unit: 'tokens', total: 1, modelCalls: 1, complete: true },
      }
    },
  }
  const config = {
    roots: { evaluator: evaluatorRoot },
    gpu: { lockPath },
    host: { kind: 'dsh-sdk', command: process.execPath },
    judge: {
      kind: 'loopback', baseUrl: 'http://127.0.0.1:1234', provider: 'local',
      model: 'calibration-fixture-judge', calibrationPath: evidencePath,
    },
  } as EvalConfig
  const prepared = {
    directory: root,
    suite: suiteFor(typeof field === 'string' ? field : undefined),
    judge,
  } as unknown as PreparedEvaluation
  return { config, prepared, labels, labelsPath, requests, lockPath, evidencePath }
}

async function calibrate(fixture: ReturnType<typeof setup>) {
  return runCalibration(fixture.config, fixture.prepared, fixture.labelsPath, new AbortController().signal)
}

test('optional calibration field reaches the judge and changes the example identity hash', async context => {
  const answer = setup(context, 'answer', '/answer')
  await calibrate(answer)
  const result = setup(context, 'result', '/result')
  await calibrate(result)

  assert.equal(answer.labels.labels.length, 40)
  assert.equal(answer.labels.labels.filter(entry => entry.label === 'incorrect').length, 15)
  assert.equal(answer.requests.length, 40)
  assert.equal(result.requests.length, 40)
  assert.ok(answer.requests.every(request => request.field === '/answer'))
  assert.ok(result.requests.every(request => request.field === '/result'))

  const answerEvidence = JSON.parse(readFileSync(answer.evidencePath, 'utf8')) as {
    observations: readonly { artifactHash: string }[]
  }
  const resultEvidence = JSON.parse(readFileSync(result.evidencePath, 'utf8')) as {
    observations: readonly { artifactHash: string }[]
  }
  const input = answer.labels.labels[0]!.input
  const text = answer.labels.labels[0]!.answer
  assert.equal(answerEvidence.observations.length, 40)
  assert.equal(resultEvidence.observations.length, 40)
  assert.equal(answerEvidence.observations[0]?.artifactHash,
    hashValue({ input, answer: text, rubric, field: '/answer' }))
  assert.equal(resultEvidence.observations[0]?.artifactHash,
    hashValue({ input, answer: text, rubric, field: '/result' }))
  assert.notEqual(answerEvidence.observations[0]?.artifactHash, resultEvidence.observations[0]?.artifactHash)
  const judgeForLoading = answer.prepared.judge as Parameters<typeof loadCalibration>[1]
  const matched = loadCalibration(answer.config, judgeForLoading, answer.prepared.suite)
  const changedPointer = loadCalibration(answer.config, judgeForLoading, suiteFor('/result'))
  const unscoped = loadCalibration(answer.config, judgeForLoading, suiteFor())
  assert.equal(matched.calibrated, true)
  assert.equal(hashValue(answer.prepared.suite.rubrics), hashValue(suiteFor('/result').rubrics))
  assert.equal(changedPointer.calibrated, false)
  assert.equal(unscoped.calibrated, false)
  assert.ok(!existsSync(answer.lockPath))
  assert.ok(!existsSync(result.lockPath))
})

test('calibration without a field keeps the historical hash and omits the judge request property', async context => {
  const fixture = setup(context, 'unscoped')
  await calibrate(fixture)

  assert.equal(fixture.requests.length, 40)
  assert.ok(fixture.requests.every(request => !Object.hasOwn(request, 'field')))
  const evidence = JSON.parse(readFileSync(fixture.evidencePath, 'utf8')) as {
    observations: readonly { artifactHash: string }[]
  }
  const first = fixture.labels.labels[0]!
  assert.equal(evidence.observations.length, 40)
  assert.equal(evidence.observations[0]?.artifactHash,
    hashValue({ input: first.input, answer: first.answer, rubric }))
  const judgeForLoading = fixture.prepared.judge as Parameters<typeof loadCalibration>[1]
  assert.equal(loadCalibration(fixture.config, judgeForLoading, fixture.prepared.suite).calibrated, true)
  assert.ok(!existsSync(fixture.lockPath))
})

test('missing or malformed field coverage cannot authorize a judge calibration', async context => {
  const fixture = setup(context, 'coverage', '/answer')
  await calibrate(fixture)
  const judgeForLoading = fixture.prepared.judge as Parameters<typeof loadCalibration>[1]
  const validEvidence = JSON.parse(readFileSync(fixture.evidencePath, 'utf8')) as Record<string, unknown>

  const withoutCoverage = { ...validEvidence }
  delete withoutCoverage.coverage
  writeFileSync(fixture.evidencePath, JSON.stringify(withoutCoverage), 'utf8')
  assert.equal(loadCalibration(fixture.config, judgeForLoading, fixture.prepared.suite).calibrated, false)

  writeFileSync(fixture.evidencePath, JSON.stringify({
    ...validEvidence, coverage: [{ rubricId: 'fixture-rubric', field: 7 }],
  }), 'utf8')
  assert.equal(loadCalibration(fixture.config, judgeForLoading, fixture.prepared.suite).calibrated, false)
})

test('an unknown response cannot be the only evidence authorizing its field', async context => {
  const fields = Array.from({ length: 40 }, (_, index) => index === 39 ? '/only-unknown' : '/answer')
  const fixture = setup(context, 'unknown-only-field', fields)
  await calibrate(fixture)

  assert.equal(fixture.requests.length, 40)
  assert.equal(fixture.requests[39]?.field, '/only-unknown')
  const evidence = JSON.parse(readFileSync(fixture.evidencePath, 'utf8')) as {
    observations: readonly { verdict: string }[]
    coverage: readonly { rubricId: string, field?: string }[]
  }
  assert.equal(evidence.observations[39]?.verdict, 'unknown')
  assert.ok(evidence.coverage.some(entry => entry.field === '/answer'))
  assert.ok(!evidence.coverage.some(entry => entry.field === '/only-unknown'))
  const judgeForLoading = fixture.prepared.judge as Parameters<typeof loadCalibration>[1]
  assert.equal(loadCalibration(fixture.config, judgeForLoading, suiteFor('/only-unknown')).calibrated, false)
})
