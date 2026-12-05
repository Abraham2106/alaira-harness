/** Optional wire conformance smoke against a local DSH checkout and its keyless mock adapter. */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, it } from '../harness.ts'
import { DshSdkRuntime } from '../../src/hosts/dsh-sdk/runtime.ts'
import { RpcResponseError } from '../../src/hosts/dsh-sdk/jsonrpc.ts'

const checkout = process.env.ALAIRA_DSH_CHECKOUT

it.skipIf(!checkout)('runs a keyless turn, rejects an invalid route and applies a later patch', async () => {
  if (!checkout) throw new Error('ALAIRA_DSH_CHECKOUT is required')
  const dsh = resolve(checkout)
  const root = await mkdtemp(join(tmpdir(), 'alaira-dsh-conformance-'))
  const workspace = join(root, 'workspace'), home = join(root, 'home'), invalidHome = join(root, 'invalid-home'), patch = join(root, 'mock.patch.yml')
  const disabledHome = join(root, 'disabled-home'), disabledPatch = join(root, 'disable.patch.yml')
  const fixture = join(dsh, 'packages/context/time-context/tests/fixtures/mock-llm.ts')
  await mkdir(workspace)
  await mkdir(home)
  await mkdir(invalidHome)
  await mkdir(disabledHome)
  await writeFile(patch, `- insert:\n    - id: alaira-conformance-mock\n      name: ${JSON.stringify(fixture)}\n`)
  await writeFile(disabledPatch, '- id: alaira-conformance-mock\n  disabled: true\n')
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
    DSH_TELEMETRY_DISABLED: '1', TSX_TSCONFIG_PATH: join(dsh, 'apps/cli/tsconfig.json'),
  }
  let runtime: DshSdkRuntime | undefined
  try {
    const launch = {
      nodePath: process.execPath,
      nodeArgs: ['--import', pathToFileURL(join(dsh, 'node_modules/tsx/dist/esm/index.mjs')).href],
      dshBin: join(dsh, 'apps/cli/src/bin.ts'),
      dshHome: home,
      patches: [join(dsh, 'apps/cli/src/sdk-source.cordis.patch.yml'), patch],
      env,
    }
    runtime = await DshSdkRuntime.start(launch, workspace, { provider: 'time-context-mock', model: 'time-context-mock', maxTokens: 128 }, { initializeMs: 120_000 })
    const turn = await runtime.prompt('Give the fixture response.', AbortSignal.timeout(120_000))
    expect(turn.finishReason).toBe('completed')
    expect(turn.finalResponse).toBe('time context sampled')
    expect(turn.modelCalls).toBe(1)
    expect(turn.usageComplete).toBe(true)
    expect(turn.inputTokens).toBe(1)
    expect(turn.outputTokens).toBe(1)
    await runtime.close()
    runtime = undefined
    const invalid = await DshSdkRuntime.start({ ...launch, dshHome: invalidHome }, workspace,
      { provider: 'alaira-missing-provider', model: 'missing' }, { initializeMs: 120_000 })
      .then(async unexpected => { await unexpected.close(); return undefined }, (error: unknown) => error)
    expect(invalid).toBeInstanceOf(RpcResponseError)
    expect((invalid as Error).message).toMatch(/no adapter registered/)
    const disabled = await DshSdkRuntime.start({ ...launch, dshHome: disabledHome, patches: [...launch.patches, disabledPatch] }, workspace,
      { provider: 'time-context-mock', model: 'time-context-mock' }, { initializeMs: 120_000 })
      .then(async unexpected => { await unexpected.close(); return undefined }, (error: unknown) => error)
    expect(disabled).toBeInstanceOf(RpcResponseError)
    expect((disabled as Error).message).toMatch(/no adapter registered/)
  } finally {
    await runtime?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}, 300_000)

it.skipIf(!checkout)('reads R2 through the source DSH CLI and a locked host evaluation overlay', async () => {
  if (!checkout) throw new Error('ALAIRA_DSH_CHECKOUT is required')
  const dsh = resolve(checkout)
  const implementation = fileURLToPath(new URL('../../../', import.meta.url))
  for (const [model, capacity, violations] of [['clean', 100, 0], ['denied', 100, 1], ['clean', 1, null]] as const) {
    const root = await mkdtemp(join(tmpdir(), 'alaira-dsh-audit-conformance-'))
    const workspace = join(root, 'workspace'), home = join(root, 'home'), patch = join(root, 'audit.patch.yml')
    await mkdir(workspace)
    await mkdir(home)
    const fixture = join(implementation, 'alaira-core/test/fixtures/dsh-audit/runtime-model.mjs')
    const audit = join(dsh, 'packages/alaira/audit/src/index.ts')
    const policy = join(implementation, 'packages/alaira/tool-policy/src/index.ts')
    const bridge = join(implementation, 'alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs')
    await writeFile(patch, `- insert:
    - id: alaira-conformance-mock
      name: ${JSON.stringify(fixture)}
    - id: alaira-audit
      name: ${JSON.stringify(audit)}
      config:
        path: ${JSON.stringify(join(root, 'policy.sqlite'))}
        maxRecords: ${capacity}
    - id: alaira-tool-policy
      name: ${JSON.stringify(policy)}
      config:
        revision: locked-test
        classes: {}
    - id: alaira-sdk-locked-evaluation-policy
      name: ${JSON.stringify(bridge)}
    - id: alaira-audited-sdk-server
      name: ${JSON.stringify(join(implementation, 'packages/sdk/server/src/index.ts'))}
      inject: [sdkAppStartup, loader, sdkEvaluationPolicy]
      config:
        requireEvaluationPolicy: true
- id: sdk-jsonrpc-server
  disabled: true
- id: schedule
  disabled: true
- id: tool-plugin-manager
  disabled: true
- id: plugin-manager
  disabled: true
- id: session-log-deepseek
  config:
    enabled: false
`)
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
      DSH_TELEMETRY_DISABLED: '1', TSX_TSCONFIG_PATH: join(dsh, 'apps/cli/tsconfig.json'),
    }
    let runtime: DshSdkRuntime | undefined
    try {
      runtime = await DshSdkRuntime.start({
        nodePath: process.execPath,
        nodeArgs: ['--import', pathToFileURL(join(dsh, 'node_modules/tsx/dist/esm/index.mjs')).href],
        dshBin: join(dsh, 'apps/cli/src/bin.ts'),
        dshHome: home,
        patches: [
          join(dsh, 'apps/cli/src/sdk-source.cordis.patch.yml'), patch,
          join(dsh, 'alaira-core/hosts-patches/evaluation-no-delegation.cordis.patch.yml'),
        ],
        env,
      }, workspace, { provider: 'alaira-sdk-audit-fixture', model, maxTokens: 128 }, { initializeMs: 120_000 })
      const signal = AbortSignal.timeout(120_000)
      if (violations === null) {
        await expect(runtime.prompt('Give the fixture response.', signal)).rejects.toThrow('turn did not complete')
      } else {
        const turn = await runtime.prompt('Give the fixture response.', signal)
        expect(turn.finalResponse).toBe('audited fixture response')
        expect(await runtime.readEvaluationAudit(turn.sessionId, signal)).toEqual({ state: 'complete', violations })
      }
    } finally {
      await runtime?.close()
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}, 300_000)
