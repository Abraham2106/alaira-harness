/**
 * H2.4 (complete cost): the evaluation overlay disables delegation; only then does the SDK evaluator report the root
 * session's usage as complete. The real-runtime case runs against a built DeepSeek Harness when ALAIRA_REAL_DSH_BIN
 * names its `bin.js`, using a deterministic model adapter that answers with the tools it was offered.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import { DshSdkEvaluationError, DshSdkTaskEvaluator, RpcProcess } from '../../src/hosts/dsh-sdk/index.ts'
import { DshSdkRuntime } from '../../src/hosts/dsh-sdk/runtime.ts'
import { profilePatchText, profilePersonaSuffix, SDK_PERSONA_PREFIX, writeProfilePatch } from '../../src/hosts/dsh-sdk/profile-patch.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import type { ModelDriverPort } from '../../src/tasks/ports.ts'

const fake = fileURLToPath(new URL('./fake-dsh.mjs', import.meta.url))
const noDelegation = fileURLToPath(new URL('../../hosts-patches/evaluation-no-delegation.cordis.patch.yml', import.meta.url))
const probeModel = fileURLToPath(new URL('../../hosts-patches/tool-probe-model.mjs', import.meta.url))
const DELEGATION_TOOLS = ['list_agents', 'send_message', 'subagent', 'subagent_fork', 'wait_agent', 'workflow']

const driver: ModelDriverPort = {
  metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
}
const task = parseTaskManifest({
  suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'h24-json', version: '1.0.0', title: 'Reply with status JSON', modality: 'text',
  input: { instructions: 'Reply with {"status":"ok"} and nothing else.', fixtures: {} },
  verifier: { kind: 'json-subset', expected: { status: 'ok' } },
  limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
  metric: { name: 'subset-match', unit: 'ratio' }, requires: ['text'],
}, 'inline-h24')
const request = { provider: 'local', model: 'fixture-model', maxTokens: 128 }
const authority = () => ({ signal: new AbortController().signal, alive: () => true })

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function evaluator(script: Record<string, unknown>, noDelegationPatch?: string) {
  const workRoot = temp('alaira-h24-')
  const recordTo = join(workRoot, 'launch.json')
  return {
    recordTo,
    sut: new DshSdkTaskEvaluator({
      launch: { nodePath: process.execPath, dshBin: fake, env: { ...process.env, FAKE_DSH_SCRIPT: JSON.stringify({ ...script, recordTo }) } },
      workRoot, timeouts: { initializeMs: 20_000, requestMs: 20_000 },
      ...(noDelegationPatch === undefined ? {} : { noDelegationPatch }),
    }),
  }
}

it('cost is complete only with the no-delegation overlay and full usage, and the overlay is applied last', async () => {
  const without = await evaluator({ text: '{"status":"ok"}' }).sut.evaluate(task, driver, request, authority())
  expect(without.cost.complete).toBe(false)
  const { sut, recordTo } = evaluator({ text: '{"status":"ok"}' }, noDelegation)
  const candidate = join(temp('alaira-h24-patch-'), 'candidate.yml')
  writeFileSync(candidate, '[]\n')
  const result = await sut.evaluate(task, driver, request, authority(), { patches: [candidate] })
  expect(result.cost).toEqual({ unit: 'tokens', total: 18, modelCalls: 1, complete: true })
  const argv = (JSON.parse(readFileSync(recordTo, 'utf8')) as { argv: string[] }).argv
  expect(argv.slice(-4, -1)).toEqual(['--patch', candidate, '--patch'])
  expect(basename(argv.at(-1) ?? '')).toBe('evaluation-no-delegation.cordis.patch.yml')
  expect(argv.at(-1)).not.toBe(noDelegation)
  const unmetered = await evaluator({ text: '{"status":"ok"}', usage: false }, noDelegation).sut.evaluate(task, driver, request, authority())
  expect(unmetered.cost.complete).toBe(false)
})

it.each([
  ['a missing final usage after a metered step', { toolStep: true, usage: false }, 14, 2],
  ['an invalid cache counter', { invalidCache: true }, 16, 1],
  ['an unmetered settled attempt', { failedAttempt: true }, 18, 2],
  ['an interrupted message', { interrupted: true }, 18, 1],
  ['an inconsistent provider total', { badTotal: true }, 18, 1],
  ['a retry notification', { retry: true }, 18, 1],
  ['no assistant event', { noAnswer: true }, 0, 0],
] as const)('reports only observed cost for %s even with delegation disabled', async ([, script, total, modelCalls]) => {
  const result = await evaluator({ text: '{"status":"ok"}', ...script }, noDelegation).sut.evaluate(task, driver, request, authority())
  expect(result.cost).toEqual({ unit: 'tokens', total, modelCalls, complete: false })
  expect(result.usage).toBe(undefined)
})

it('keeps the last usage snapshot from an uncommitted attempt, without leaking stream content', async () => {
  const result = await evaluator({ text: '{"status":"ok"}', meteredAttempt: true }, noDelegation).sut.evaluate(task, driver, request, authority())
  expect(result.cost).toEqual({ unit: 'tokens', total: 32, modelCalls: 2, complete: false })
  expect(result.metering?.retryEvents).toBe(1)
  expect(result.metering?.retriesStarted).toBe(1)
  expect(result.metering?.attempts[0]).toEqual({
    state: 'uncommitted', turn: 1, step: 1, finishReason: 'error', generationId: null,
    uncachedInputTokens: 3, outputTokens: 4, cacheReadTokens: 2, cacheWriteTokens: 5, reportedTotalTokens: 14,
  })
  expect(result.metering?.attempts[1]?.cacheWriteTokens).toBe(null)
  expect(JSON.stringify(result.metering).includes('not-for-receipt')).toBe(false)
})

it('the overlay content enters the evaluator fingerprint', () => {
  const dir = temp('alaira-h24-fp-')
  const copy = join(dir, 'overlay.yml')
  copyFileSync(noDelegation, copy)
  const make = (patch?: string) => new DshSdkTaskEvaluator({ launch: { nodePath: process.execPath, dshBin: fake }, workRoot: dir, ...(patch ? { noDelegationPatch: patch } : {}) })
  const first = make(copy).fingerprint()
  expect(first).not.toBe(make().fingerprint())
  writeFileSync(copy, `${readFileSync(copy, 'utf8')}# changed\n`)
  expect(make(copy).fingerprint()).not.toBe(first)
})

it('dispatches the exact host overlay bytes pinned in the fingerprint, not later edits to the source', async () => {
  const copy = join(temp('alaira-h24-pin-'), 'overlay.yml')
  copyFileSync(noDelegation, copy)
  const digest = createHash('sha256').update(readFileSync(copy)).digest('hex')
  const { sut, recordTo } = evaluator({ text: '{"status":"ok"}', lastPatchSha256: true }, copy)
  const fingerprint = sut.fingerprint()
  writeFileSync(copy, '[]\n')
  const result = await sut.evaluate(task, driver, request, authority())
  const receipt = JSON.parse(readFileSync(recordTo, 'utf8')) as { lastPatchSha256: string }
  expect(receipt.lastPatchSha256).toBe(digest)
  expect(sut.fingerprint()).toBe(fingerprint)
  expect(result.cost.complete).toBe(true)
})

const dshBin = process.env.ALAIRA_REAL_DSH_BIN
const real = dshBin ? it : it.skip

real('on a real DeepSeek Harness, the overlay removes every delegation tool the agent is offered', async () => {
  const dir = temp('alaira-h24-real-')
  const probePatch = join(dir, 'probe.patch.yml')
  writeFileSync(probePatch, `- insert:\n    - id: alaira-tool-probe\n      name: ${probeModel.replaceAll('\\', '/')}\n`)
  const offered = async (extra: readonly string[]) => {
    const home = mkdtempSync(join(dir, 'home-')), cwd = mkdtempSync(join(dir, 'cwd-'))
    const runtime = await DshSdkRuntime.start({
      nodePath: process.execPath, dshBin: dshBin!, dshHome: home, patches: [probePatch, ...extra],
      env: { ...process.env, DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED' },
    }, cwd, { provider: 'alaira-tool-probe', model: 'tool-probe' }, { initializeMs: 240_000, requestMs: 120_000 })
    try {
      const turn = await runtime.prompt('list tools', new AbortController().signal)
      expect(turn.finishReason).toBe('completed')
      return (JSON.parse(turn.finalResponse) as { tools: string[] }).tools
    } finally { await runtime.close() }
  }
  const plain = await offered([])
  for (const tool of ['subagent', 'subagent_fork']) expect(plain).toContain(tool)
  const evaluation = await offered([noDelegation])
  for (const tool of DELEGATION_TOOLS) expect(evaluation).not.toContain(tool)
  expect(evaluation).toContain('write')
  expect(evaluation).toContain('read')
})

// H2.5 (i): a profile revision reaches DSH as a Cordis patch on the system-prompt row.
it('profile patch puts prompt files in personaSuffix, keeps the sdk prefix and refuses interpolation markers', async () => {
  const root = temp('alaira-h25-')
  mkdirSync(join(root, 'userland', 'prompts'), { recursive: true })
  writeFileSync(join(root, 'userland', 'prompts', 'base.txt'), 'Follow the task.\n')
  writeFileSync(join(root, 'userland', 'prompts', 'format.txt'), 'Reply with exact JSON.\n')
  const suffix = profilePersonaSuffix(root, [{ path: 'userland/prompts/format.txt' }, { path: 'userland/prompts/base.txt' }, { path: 'userland/tools/x.json' }])
  expect(suffix.indexOf('base.txt') < suffix.indexOf('format.txt')).toBe(true)
  expect(suffix).toContain('Reply with exact JSON.')
  const text = profilePatchText(suffix)
  expect(text).toContain(`personaPrefix: ${JSON.stringify(SDK_PERSONA_PREFIX)}`)
  writeFileSync(join(root, 'userland', 'prompts', 'bad.txt'), 'use {{model}}\n')
  expect(() => profilePersonaSuffix(root, [{ path: 'userland/prompts/bad.txt' }])).toThrow('{{')
})

real('on a real DeepSeek Harness, the profile patch reaches the system prompt and the sdk prefix is unchanged', async () => {
  const dir = temp('alaira-h25-real-')
  const probePatch = join(dir, 'probe.patch.yml')
  writeFileSync(probePatch, `- insert:\n    - id: alaira-tool-probe\n      name: ${probeModel.replaceAll('\\', '/')}\n`)
  const marker = `profile-marker-${Date.now()}`
  mkdirSync(join(dir, 'snapshot', 'userland', 'prompts'), { recursive: true })
  writeFileSync(join(dir, 'snapshot', 'userland', 'prompts', 'base.txt'), `Always mention ${marker}.\n`)
  const profilePatch = await writeProfilePatch(join(dir, 'snapshot'), [{ path: 'userland/prompts/base.txt' }], join(dir, 'profile.patch.yml'))
  const home = mkdtempSync(join(dir, 'home-')), cwd = mkdtempSync(join(dir, 'cwd-'))
  const runtime = await DshSdkRuntime.start({
    nodePath: process.execPath, dshBin: dshBin!, dshHome: home, patches: [probePatch, profilePatch, noDelegation],
    env: { ...process.env, DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED' },
  }, cwd, { provider: 'alaira-tool-probe', model: 'tool-probe' }, { initializeMs: 240_000, requestMs: 120_000 })
  let system: string
  try {
    system = (JSON.parse((await runtime.prompt('show system', new AbortController().signal)).finalResponse) as { system: string }).system
  } finally { await runtime.close() }
  expect(system).toContain(marker)
  expect(system).toContain('You are a coding agent powered by the tool-probe model.')

  const dump = spawnSync(process.execPath, [dshBin!, '--profile', 'sdk', '--dump-config'], {
    encoding: 'utf8', env: { ...process.env, DSH_HOME: mkdtempSync(join(dir, 'dump-')), DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED' },
  })
  expect(dump.status).toBe(0)
  expect(dump.stdout).toContain(`personaPrefix: ${SDK_PERSONA_PREFIX}`)
})

it('passes a canonical profile value to its own SDK process without sharing a source path', async () => {
  const { sut, recordTo } = evaluator({ text: '{"status":"ok"}', lastPatchSha256: true })
  const original = profilePatchText('Literal original prompt with accents: sí.')
  const options = { canonicalProfilePatch: original }
  const pending = sut.evaluate(task, driver, request, authority(), options)
  options.canonicalProfilePatch = profilePatchText('Later host alias edit.')
  const result = await pending
  const receipt = JSON.parse(readFileSync(recordTo, 'utf8')) as { lastPatchSha256: string; argv: string[] }
  expect(receipt.lastPatchSha256).toBe(createHash('sha256').update(original).digest('hex'))
  expect(basename(receipt.argv.at(-1)!)).toBe('profile.cordis.patch.yml')
  expect(result.verification.status).toBe('pass')
  await expect(sut.evaluate(task, driver, request, authority(), { canonicalProfilePatch: original, patches: ['/unexpected'] }))
    .rejects.toThrow('cannot mix a canonical profile')
  await expect(sut.evaluate(task, driver, request, authority(), { canonicalProfilePatch: '# noncanonical\n'+original }))
    .rejects.toThrow('canonical prompt profile')
})


it.each(['no-ack','malformed-ack','nonzero'] as const)(
  'does not certify an audited turn after non-orderly runtime shutdown: %s', async shutdown => {
    const workRoot = temp('alaira-audit-close-')
    const sut = new DshSdkTaskEvaluator({
      launch: { nodePath: process.execPath, dshBin: fake, env: {
        FAKE_DSH_SCRIPT: JSON.stringify({ text: '{"status":"ok"}', audit: { state: 'complete', violations: 0 }, shutdown }),
      } },
      workRoot, turnTimeoutMs: 20_000, noDelegationPatch: noDelegation, readPolicyAudit: true,
    })
    let artifact = false
    const error = await sut.evaluate(task, driver, request, authority(), { onArtifact() { artifact = true } }).catch((value:unknown) => value)
    expect(error).toBeInstanceOf(DshSdkEvaluationError)
    if (!(error instanceof DshSdkEvaluationError)) throw new Error('Expected a shutdown failure')
    expect(error.message).toContain('did not acknowledge shutdown and exit cleanly')
    expect(error.cost).toEqual({ unit:'tokens', total:18, modelCalls:1, complete:true })
    expect(error.metering?.attempts).toHaveLength(1)
    expect(artifact).toBe(false)
  },
)

it('reaps an acknowledged but stalled child without letting the audited caller certify it', async () => {
  const rpc = new RpcProcess({ command: process.execPath, args:[fake], env:{ FAKE_DSH_SCRIPT: JSON.stringify({ shutdown:'stall-after-ack' }) } })
  try {
    await rpc.request('initialize',{cwd:temp('alaira-rpc-close-'),provider:'local', model:'fixture-model'},20_000)
    const cleanup = rpc.close(100,true)
    await expect(cleanup).rejects.toThrow('did not acknowledge shutdown and exit cleanly')
    await expect(rpc.close()).resolves.toBe(undefined)
  } finally { await rpc.close() }
})
