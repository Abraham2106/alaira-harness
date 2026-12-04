import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { OpenRouterCompletionError, type OpenRouterRequest } from '../../src/hosts/openrouter/client.ts'
import { OpenRouterTaskEvaluator, artifactFromReply, systemPromptFromPatch } from '../../src/hosts/openrouter/evaluator.ts'
import { parseLauncherConfig } from '../../src/launcher/config.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import { evaluateTask } from '../../src/tasks/runner.ts'
import { isCostBearingError } from '../../src/tasks/ports.ts'

const here = fileURLToPath(new URL('.', import.meta.url))
const task = (path: string) => parseTaskManifest(JSON.parse(readFileSync(join(here, path), 'utf8')))
const statusTask = task('../fixtures/launcher/catalog/status-1.task.json')
const filesTask = task('../../catalogs/product-v5/dev-f5-01-two-files.task.json')
const driver = { metadata: { apiVersion: 1, id: 'd', kind: 'model', tools: 'declarative', implementation: { name: 'openrouter', version: '1' } } }
const request = { provider: 'openrouter', model: 'provider/model' }
const authority = { signal: new AbortController().signal, alive: () => true }

function patch(files: Record<string, string>): string {
  const path = join(mkdtempSync(join(tmpdir(), 'alaira-or-eval-')), 'profile.json')
  writeFileSync(path, JSON.stringify({ format: 'alaira-profile-v0', profileDigest: 'x', files }))
  return path
}

function evaluator(reply: string, seen: OpenRouterRequest[] = []) {
  return new OpenRouterTaskEvaluator({
    maxTokens: 256, apiKey: () => 'test-key',
    complete: async input => {
      seen.push(input)
      return { text: reply, finishReason: 'stop', cost: { unit: 'tokens', total: 12, modelCalls: 1, complete: true },
        usage: { inputTokens: 10, outputTokens: 2 } }
    },
    verify: async (definition, artifact) => evaluateTask(definition, artifact),
  })
}

test('text task: profile prompts become the system message and the verifier decides', async () => {
  const seen: OpenRouterRequest[] = []
  const options = { patches: [patch({ 'userland/prompts/b.txt': 'Second.', 'userland/prompts/a.txt': 'First.' })] }
  const pass = await evaluator('{"status":"ok"}', seen).evaluate(statusTask, driver, request, authority, options)
  assert.equal(pass.verification.status, 'pass')
  assert.deepEqual(pass.cost, { unit: 'tokens', total: 12, modelCalls: 1, complete: true })
  assert.deepEqual(pass.usage, { inputTokens: 10, outputTokens: 2 })
  assert.equal(seen[0]!.messages[0]!.content, 'First.\n\nSecond.')
  assert.equal(seen[0]!.model, 'provider/model')
  assert.equal(seen[0]!.maxTokens, 256)
  const fail = await evaluator('{"status":"no"}').evaluate(statusTask, driver, request, authority, options)
  assert.equal(fail.verification.status, 'fail')
  // A reply that is not JSON is a verifier error, which the campaign counts against R5 (core semantics, unchanged).
  const error = await evaluator('status: ok').evaluate(statusTask, driver, request, authority, options)
  assert.equal(error.verification.status, 'error')
})

test('files task: fixtures are sent and the files object is verified', async () => {
  const seen: OpenRouterRequest[] = []
  const reply = JSON.stringify({ files: { 'output/VERSION': '1.0.0\n', 'output/CHANGELOG.md': '# Changelog\n- first release\n' } })
  const result = await evaluator(reply, seen).evaluate(filesTask, driver, request, authority, { patches: [patch({ 'userland/prompts/base.txt': 'Base.' })] })
  assert.equal(result.verification.status, 'pass')
  assert.match(seen[0]!.messages[0]!.content, /one key "files"/)
  assert.match(seen[0]!.messages[1]!.content, /version\.txt/)
})

test('artifactFromReply accepts fenced JSON and falls back to text', () => {
  assert.deepEqual(artifactFromReply(filesTask, '```json\n{"files":{"a":"b"}}\n```'), { files: { a: 'b' } })
  assert.deepEqual(artifactFromReply(filesTask, 'not json'), { text: 'not json' })
  assert.deepEqual(artifactFromReply(statusTask, '{"files":{}}'), { text: '{"files":{}}' })
})

test('failures: missing key, missing patch and API errors keep their cost', async () => {
  const options = { patches: [patch({ 'userland/prompts/base.txt': 'Base.' })] }
  const noKey = new OpenRouterTaskEvaluator({ maxTokens: 8, apiKey: () => undefined })
  await assert.rejects(noKey.evaluate(statusTask, driver, request, authority, options), /OPENROUTER_API_KEY/)
  await assert.rejects(evaluator('x').evaluate(statusTask, driver, request, authority, {}), /profile patch/)
  const budget = new OpenRouterTaskEvaluator({
    maxTokens: 8, apiKey: () => 'k',
    complete: async () => { throw new OpenRouterCompletionError('OpenRouter HTTP 402', 'BUDGET', { unit: 'tokens', total: 0, modelCalls: 1, complete: false }) },
  })
  await assert.rejects(budget.evaluate(statusTask, driver, request, authority, options), error => isCostBearingError(error))
  assert.throws(() => systemPromptFromPatch(patch({ a: 1 as unknown as string })), /not text/)
})

test('fingerprint is stable and depends on maxTokens', () => {
  const a = new OpenRouterTaskEvaluator({ maxTokens: 8, apiKey: () => 'k' })
  assert.equal(a.fingerprint(), new OpenRouterTaskEvaluator({ maxTokens: 8, apiKey: () => 'k' }).fingerprint())
  assert.notEqual(a.fingerprint(), new OpenRouterTaskEvaluator({ maxTokens: 9, apiKey: () => 'k' }).fingerprint())
})

test('launcher config accepts the openrouter host and rejects a command on it', () => {
  const base = {
    version: 1, campaignId: 'c', roots: { evaluator: join(tmpdir(), 'e'), proposer: join(tmpdir(), 'p') },
    model: { provider: 'openrouter', model: 'provider/model' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(tmpdir(), 'l') },
    loop: { maxRounds: 1, candidateCount: 1, tauPar: 1 }, gate: { rho: 0.1 },
  }
  assert.equal(parseLauncherConfig(JSON.stringify({ ...base, host: { kind: 'openrouter', maxTokens: 512 } })).host.kind, 'openrouter')
  assert.throws(() => parseLauncherConfig(JSON.stringify({ ...base, host: { kind: 'openrouter', maxTokens: 512, command: join(tmpdir(), 'x') } })))
})
