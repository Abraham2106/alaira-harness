/** Optional native Docker test: a scripted SDK process runs in the verified container. */
import { spawnSync } from 'node:child_process'
import { expect, it } from '../harness.ts'
import { DockerDshSdkRuntime } from '../../src/hosts/dsh-sdk/docker.ts'
import { DockerDshSdkTextEvaluator } from '../../src/hosts/dsh-sdk/docker-evaluator.ts'
import { RpcResponseError } from '../../src/hosts/dsh-sdk/jsonrpc.ts'
import { DockerEvaluationSession } from '../../src/tasks/isolation.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'

const executable = process.env.ALAIRA_EVAL_DOCKER
const image = process.env.ALAIRA_SDK_DOCKER_IMAGE
const realImage = process.env.ALAIRA_REAL_DSH_DOCKER_IMAGE
const native = it.skipIf(!executable || !image)
const real = it.skipIf(!executable || !realImage)
const config = () => ({ executable: executable!, image: image! })
const route = { provider: 'fixture', model: 'fixture-model' }
const bin = '/opt/alaira/dsh/bin.mjs'

it('rejects an SDK entry outside the immutable image before starting Docker', async () => {
  const error = await DockerDshSdkRuntime.start({ executable: 'docker', image: 'tag' }, '/work/agent.mjs', route)
    .then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toMatch(/image paths/)
})

it('rejects a patch outside the immutable image before starting Docker', async () => {
  const error = await DockerDshSdkRuntime.start({ executable: 'docker', image: 'tag' }, bin, route, {},
    { imagePatches: ['/work/candidate.yml'] }).then(() => undefined, (value: unknown) => value)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toMatch(/image paths/)
})

native('runs SDK stdio and workspace access inside a verified container', async () => {
  const old = process.env.ALAIRA_TEST_HOST_SECRET
  process.env.ALAIRA_TEST_HOST_SECRET = 'must-not-cross'
  let runtime: DockerDshSdkRuntime | undefined
  try {
    runtime = await DockerDshSdkRuntime.start(config(), bin, route, { 'fixture.txt': 'fixture input' })
    expect(await runtime.readFile('fixture.txt')).toBe('fixture input')
    const turn = await runtime.prompt('fixture-env', AbortSignal.timeout(20_000))
    expect(turn.finalResponse).toBe('absent')
    expect(turn.finishReason).toBe('completed')
    expect(turn.inputTokens).toBe(13)
    await runtime.prompt('fixture-write', AbortSignal.timeout(20_000))
    expect(await runtime.readFile('result.txt')).toBe('container output')
    await runtime.close()
    await runtime.close()
  } finally {
    if (old === undefined) delete process.env.ALAIRA_TEST_HOST_SECRET
    else process.env.ALAIRA_TEST_HOST_SECRET = old
    await runtime?.close()
  }
}, 60_000)

native('removes the container after a rejected SDK route', async () => {
  const error = await DockerDshSdkRuntime.start(config(), bin, { ...route, model: 'missing-model' })
    .then(async runtime => { await runtime.close(); return undefined }, (value: unknown) => value)
  expect(error).toBeInstanceOf(RpcResponseError)
}, 60_000)

native('removes the exact container when fixture admission fails', async () => {
  let name = ''
  const error = await DockerEvaluationSession.open(config(), { '../escape': 'no' }, undefined, value => { name = value })
    .then(async session => { await session.close(); return undefined }, (value: unknown) => value)
  expect(error).toBeInstanceOf(Error)
  expect(name).toMatch(/^alaira-eval-/)
  const endpoint = process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock'
  const inspected = spawnSync(executable!, ['--host', endpoint, 'inspect', name], { stdio: 'ignore' })
  expect(inspected.status).not.toBe(0)
}, 60_000)

native('does not create a container when its reservation is rejected', async () => {
  let name = ''
  const error = await DockerDshSdkRuntime.start(config(), bin, route, {}, {
    reserve: value => { name = value; throw new Error('reservation unavailable') },
  }).then(async runtime => { await runtime.close(); return undefined }, (value: unknown) => value)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toMatch(/reservation unavailable/)
  expect(name).toMatch(/^alaira-eval-/)
  const endpoint = process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock'
  expect(spawnSync(executable!, ['--host', endpoint, 'inspect', name], { stdio: 'ignore' }).status).not.toBe(0)
}, 60_000)

native('rejects an image entry symlinked into the writable workspace', async () => {
  const error = await DockerDshSdkRuntime.start(config(), '/opt/alaira/dsh/escape.mjs', route,
    { 'agent.mjs': 'throw new Error("must not run")' }).then(async runtime => { await runtime.close(); return undefined }, (value: unknown) => value)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toMatch(/not an immutable image file/)
}, 60_000)

native('removes the container after a cancelled SDK turn', async () => {
  const runtime = await DockerDshSdkRuntime.start(config(), bin, route)
  try {
    const error = await runtime.prompt('fixture-hang', AbortSignal.timeout(500))
      .then(() => undefined, (value: unknown) => value)
    expect(error).toBeInstanceOf(Error)
  } finally {
    await runtime.close()
  }
}, 60_000)

real('runs the published DSH SDK with a keyless model adapter inside Docker', async () => {
  const runtime = await DockerDshSdkRuntime.start(
    { executable: executable!, image: realImage! }, '/opt/alaira/node_modules/@deepseek-ai/dsh/lib/bin.js',
    { provider: 'time-context-mock', model: 'time-context-mock', maxTokens: 128 }, {},
    { imagePatches: ['/opt/alaira/mock.patch.yml'], timeouts: { initializeMs: 120_000 } },
  )
  try {
    const turn = await runtime.prompt('Give the fixture response.', AbortSignal.timeout(120_000))
    expect(turn.finalResponse).toBe('time context sampled')
    expect(turn.finishReason).toBe('completed')
    expect(turn.inputTokens).toBe(1)
    expect(turn.outputTokens).toBe(1)
  } finally {
    await runtime.close()
  }
}, 300_000)

real('applies ordered image patches to the published SDK inside Docker', async () => {
  const error = await DockerDshSdkRuntime.start(
    { executable: executable!, image: realImage! }, '/opt/alaira/node_modules/@deepseek-ai/dsh/lib/bin.js',
    { provider: 'time-context-mock', model: 'time-context-mock' }, {},
    { imagePatches: ['/opt/alaira/mock.patch.yml', '/opt/alaira/disable.patch.yml'], timeouts: { initializeMs: 120_000 } },
  ).then(async runtime => { await runtime.close(); return undefined }, (value: unknown) => value)
  expect(error).toBeInstanceOf(RpcResponseError)
  expect((error as Error).message).toMatch(/no adapter registered/)
}, 180_000)

real('evaluates and verifies a text task through the confined published SDK', async () => {
  const definition = parseTaskManifest({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'docker-sdk-text', version: '1.0.0',
    title: 'Return fixture response', modality: 'text', input: { instructions: 'Give the fixture response.', fixtures: {} },
    verifier: { kind: 'exact-text', expected: 'time context sampled', normalize: 'trim+crlf' },
    limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
    metric: { name: 'exact-match', unit: 'ratio' }, requires: ['text'],
  }, 'inline-docker-sdk-text')
  let reserved = ''
  const options = {
    isolation: { executable: executable!, image: realImage! },
    dshBin: '/opt/alaira/node_modules/@deepseek-ai/dsh/lib/bin.js',
    imagePatches: ['/opt/alaira/mock.patch.yml'], timeouts: { initializeMs: 120_000 },
    reserve: (name: string) => { reserved = name },
  }
  const evaluator = new DockerDshSdkTextEvaluator(options)
  const driver = { metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } } }
  const authority = { signal: new AbortController().signal, alive: () => true }
  const result = await evaluator.evaluate(definition, driver, { provider: 'time-context-mock', model: 'time-context-mock', maxTokens: 128 }, authority)
  expect(result.verification.status).toBe('pass')
  expect(result.cost).toEqual({ unit: 'tokens', total: 2, modelCalls: 1, complete: false })
  expect(reserved).toMatch(/^alaira-eval-/)
  const endpoint = process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock'
  expect(spawnSync(executable!, ['--host', endpoint, 'inspect', reserved], { stdio: 'ignore' }).status).not.toBe(0)
  expect(evaluator.fingerprint()).not.toBe(new DockerDshSdkTextEvaluator({ ...options, imagePatches: [] }).fingerprint())
}, 300_000)

it('requires audit deployment to match the exact immutable runtime and ordered policy patches', () => {
  const image = 'sha256:' + 'a'.repeat(64)
  const imagePatches = ['/opt/alaira/model.patch.yml', '/opt/alaira/audit.patch.yml']
  const options = { isolation: { executable: 'docker', image }, dshBin: bin, imagePatches, reserve() {} }
  const auditDeployment = { image, dshBin: bin, imagePatches }
  const audited = new DockerDshSdkTextEvaluator({ ...options, auditDeployment })
  const standard = new DockerDshSdkTextEvaluator(options)
  expect(audited.fingerprint()).not.toBe(standard.fingerprint())
  const initial = audited.fingerprint()
  imagePatches.reverse()
  expect(audited.fingerprint()).toBe(initial)
  expect(() => new DockerDshSdkTextEvaluator({ ...options, imagePatches: [...imagePatches].reverse(),
    auditDeployment })).toThrow('does not match the pinned image, entry or patches')
  expect(() => new DockerDshSdkTextEvaluator({ ...options, auditDeployment: { ...auditDeployment, image: 'latest' } }))
    .toThrow('does not match the pinned image, entry or patches')
  expect(() => new DockerDshSdkTextEvaluator({ ...options, auditDeployment: { ...auditDeployment, dshBin: '/opt/alaira/other.mjs' } }))
    .toThrow('does not match the pinned image, entry or patches')
  expect(() => new DockerDshSdkTextEvaluator({ ...options, imagePatches: [], auditDeployment: { ...auditDeployment, imagePatches: [] } }))
    .toThrow('does not match the pinned image, entry or patches')
})

it.skipIf(!executable || !process.env.ALAIRA_AUDITED_SDK_DOCKER_IMAGE)(
  'reads the scoped R2 result through the pinned, network-disabled SDK container', async () => {
    const auditedImage = process.env.ALAIRA_AUDITED_SDK_DOCKER_IMAGE!
    const imagePatches = ['/opt/alaira/dsh/audit.patch.yml']
    const evaluator = new DockerDshSdkTextEvaluator({
      isolation: { executable: executable!, image: auditedImage },
      dshBin: bin,
      imagePatches,
      auditDeployment: { image: auditedImage, dshBin: bin, imagePatches },
      reserve() {},
    })
    const task = parseTaskManifest({
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'pinned-audit', version: '1.0.0',
      title: 'Check isolated policy readback', modality: 'text', input: { instructions: 'Return the fixture response.', fixtures: {} },
      verifier: { kind: 'exact-text', expected: 'audit fixture' }, metric: { name: 'fixture', unit: 'ratio' }, requires: ['text'],
    }, 'pinned-audit-fixture')
    const driver = { metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative',
      implementation: { name: 'fixture', version: '1' } } } as const
    const result = await evaluator.evaluate(task, driver, route, { signal: AbortSignal.timeout(30_000), alive: () => true })
    expect(result.verification.status).toBe('pass')
    expect(result.policyAudit).toEqual({ state: 'complete', violations: 0 })
    expect(result.cost.complete).toBe(false)
  }, 60_000,
)
