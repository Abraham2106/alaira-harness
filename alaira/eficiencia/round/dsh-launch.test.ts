import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { auditedDshOptions } from './dsh-launch.ts'

const root = resolve('fixture checkout')
const inheritedEnv = {
  PATH: join(root, 'bin'),
  Path: join(root, 'other-bin'),
  SystemRoot: join(root, 'system'),
  TEMP: join(root, 'temp'),
  TMP: join(root, 'tmp'),
}

for (const taskDeadlineMs of [undefined, 600_000]) {
  test(`EvaluationEnvironment.bind with task deadline ${taskDeadlineMs}`, () => {
    const dir = join(root, 'round')
    const name = 'base'
    const home = join(dir, 'neutral-home')
    const route = join(dir, name + '.route.yml')
    const overlay = join(dir, 'evaluation-context.yml')
    const observer = join(dir, name + '.observer.yml')
    const env = {
      DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: 'egress-local', TZ: 'UTC',
      USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
      ...inheritedEnv,
    }

    assert.deepEqual(auditedDshOptions({
      root, routePatch: route, extraPatches: [overlay, observer], env,
      workRoot: join(dir, name + '-work'), timeouts: { initializeMs: 240_000, requestMs: 300_000 },
      turnTimeoutMs: taskDeadlineMs, bridge: 'v2', revision: 'rsi-auditado-v2',
    }), {
      launch: { nodePath: process.execPath, nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
        dshBin: join(root, 'apps/cli/src/bin.ts'), env: { ...env, TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') },
        patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), route,
          join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'), overlay, observer] },
      workRoot: join(dir, name + '-work'), timeouts: { initializeMs: 240_000, requestMs: 300_000 }, turnTimeoutMs: taskDeadlineMs,
      isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'), policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
        lockedBridge: join(root, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v2.mjs'),
        sdkServer: join(root, 'packages/sdk/server/src/index.ts'), revision: 'rsi-auditado-v2', maxRecords: 10_000,
        classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' } },
    })
  })
}

for (const bridge of ['v1', 'v2'] as const) {
  for (const [name, journal] of [['capture', 'replay.jsonl'], ['live', undefined], ['live', 'replay.jsonl']] as const) {
    test(`rsi-auditado ${bridge} ${name} with journal setting ${journal}`, () => {
      const evaluatorRoot = join(root, 'evaluator')
      const gatewayDir = join(evaluatorRoot, 'campaigns', 'fixture', 'gateway')
      const route = join(gatewayDir, name + '.route.yml')
      const overlay = join(gatewayDir, 'evaluation-context.yml')
      const home = join(gatewayDir, 'neutral-home')
      const env = {
        DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: 'egress-local', TZ: 'UTC',
        USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
        ...inheritedEnv,
      }

      assert.deepEqual(auditedDshOptions({
        root, routePatch: route, extraPatches: [overlay], env,
        workRoot: join(evaluatorRoot, name === 'live' ? 'work' : 'capture-work'),
        timeouts: { initializeMs: 60_000, requestMs: 300_000 },
        ...(name === 'live' && journal ? { replayJournal: resolve(journal) } : {}),
        turnTimeoutMs: 1_800_000, bridge, revision: bridge === 'v1' ? 'rsi-auditado-v1' : 'rsi-auditado-v2',
      }), {
        launch: {
          nodePath: process.execPath,
          nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
          dshBin: join(root, 'apps/cli/src/bin.ts'),
          patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), route,
            join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'), overlay],
          env: { ...env, TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') },
        },
        workRoot: join(evaluatorRoot, name === 'live' ? 'work' : 'capture-work'),
        timeouts: { initializeMs: 60_000, requestMs: 300_000 },
        ...(name === 'live' && journal ? { replayJournal: resolve(journal) } : {}),
        turnTimeoutMs: 1_800_000,
        isolatedAudit: {
          auditModule: join(root, 'packages/alaira/audit/src/index.ts'),
          policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
          lockedBridge: join(root, 'alaira-core/hosts-patches', bridge === 'v1' ? 'sdk-workspace-evaluation-policy.mjs' : 'sdk-workspace-evaluation-policy-v2.mjs'),
          sdkServer: join(root, 'packages/sdk/server/src/index.ts'),
          revision: bridge === 'v1' ? 'rsi-auditado-v1' : 'rsi-auditado-v2',
          maxRecords: 10_000,
          classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' },
        },
      })
    })
  }
}

const prefixRoot = join(root, '.runtime/xray', 'prefix-fixture')
const prefixRoute = join(prefixRoot, 'route.yml')
const boundary = join(prefixRoot, 'boundary.yml')
const inherited = join(prefixRoot, 'inherited-off.yml')
const lean = join(prefixRoot, 'lean.yml')
const campaign = [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), prefixRoute,
  join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')]

for (const [arm, extraPatches, patches] of [
  ['campaign', [], campaign],
  ['campaign+boundary', [boundary], [...campaign, boundary]],
  ['campaign+boundary+lean', [boundary, lean], [...campaign, boundary, lean]],
  ['campaign+profile-components', [], campaign],
  ['campaign+inherited-off', [inherited], [...campaign, inherited]],
] as const) {
  test(`prefix-xray ${arm}`, () => {
    const home = join(prefixRoot, 'neutral-home')
    const env = {
      DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: 'xray-local',
      ...inheritedEnv, USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
    }

    assert.deepEqual(auditedDshOptions({
      root, routePatch: prefixRoute, extraPatches, env, workRoot: join(prefixRoot, 'work-' + arm.replace(/\W/g, '-')),
      timeouts: { initializeMs: 240000, requestMs: 60000 }, turnTimeoutMs: 300000,
      bridge: 'v1', revision: 'rsi-auditado-v1', maxRecords: 1000,
    }), {
      launch: { nodePath: process.execPath, nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
        dshBin: join(root, 'apps/cli/src/bin.ts'), patches, env: { ...env, TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') } },
      workRoot: join(prefixRoot, 'work-' + arm.replace(/\W/g, '-')),
      timeouts: { initializeMs: 240000, requestMs: 60000 }, turnTimeoutMs: 300000,
      isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'),
        policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
        lockedBridge: join(root, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'),
        sdkServer: join(root, 'packages/sdk/server/src/index.ts'), revision: 'rsi-auditado-v1', maxRecords: 1000,
        classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' } },
    })
  })
}

const bridges = { v1: 'sdk-workspace-evaluation-policy.mjs', v2: 'sdk-workspace-evaluation-policy-v2.mjs' }
for (const revision of ['v1', 'v2'] as const) {
  test(`bridge-repro ${revision}`, () => {
    const runRoot = join(root, '.runtime/xray', 'bridge-fixture')
    const routePatch = join(runRoot, 'route.yml')
    const home = join(root, 'operator-home')
    const env = {
      DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', OPENROUTER_API_KEY: 'repro-local',
      ...inheritedEnv, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
    }

    assert.deepEqual(auditedDshOptions({
      root, routePatch, env, workRoot: join(runRoot, 'work-' + revision),
      timeouts: { initializeMs: 240000, requestMs: 60000 }, turnTimeoutMs: 300000,
      bridge: revision, revision: 'bridge-repro-' + revision, maxRecords: 1000,
    }), {
      launch: { nodePath: process.execPath, nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
        dshBin: join(root, 'apps/cli/src/bin.ts'), env: { ...env, TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') },
        patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), routePatch, join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')] },
      workRoot: join(runRoot, 'work-' + revision), timeouts: { initializeMs: 240000, requestMs: 60000 }, turnTimeoutMs: 300000,
      isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'), policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
        lockedBridge: join(root, 'alaira-core/hosts-patches', bridges[revision]), sdkServer: join(root, 'packages/sdk/server/src/index.ts'),
        revision: 'bridge-repro-' + revision, maxRecords: 1000, classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' } },
    })
  })
}

test('toolOutputCap adds the read-cap overlay after no-shell and before host extras; off by default', async () => {
  const route = join(root, 'cap', 'route.yml')
  const extra = join(root, 'cap', 'context.yml')
  const input = { root, routePatch: route, extraPatches: [extra], env: {}, workRoot: join(root, 'cap', 'work'),
    timeouts: { initializeMs: 1, requestMs: 1 }, turnTimeoutMs: undefined, bridge: 'v2' as const, revision: 'cap-v2' }
  const noShell = join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml')
  const cap = join(root, 'alaira-core/hosts-patches/evaluation-tool-output.cordis.patch.yml')
  const sdk = join(root, 'apps/cli/src/sdk-source.cordis.patch.yml')
  assert.deepEqual(auditedDshOptions(input).launch.patches, [sdk, route, noShell, extra])
  assert.deepEqual(auditedDshOptions({ ...input, toolOutputCap: false }).launch.patches, [sdk, route, noShell, extra])
  assert.deepEqual(auditedDshOptions({ ...input, toolOutputCap: true }).launch.patches, [sdk, route, noShell, cap, extra])
})

test('taskTokenBudget selects the budget-enforcing v3 bridge and passes the budget to the evaluator; v1 refuses it', () => {
  const input = { root, routePatch: join(root, 'budget', 'route.yml'), env: {}, workRoot: join(root, 'budget', 'work'),
    timeouts: { initializeMs: 1, requestMs: 1 }, turnTimeoutMs: undefined, bridge: 'v2' as const, revision: 'budget-v2' }
  const plain = auditedDshOptions(input)
  assert.equal(plain.taskTokenBudget, undefined)
  assert.equal(plain.isolatedAudit!.lockedBridge, join(root, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v2.mjs'))
  const budgeted = auditedDshOptions({ ...input, taskTokenBudget: 40_000 })
  assert.equal(budgeted.taskTokenBudget, 40_000)
  assert.equal(budgeted.isolatedAudit!.lockedBridge, join(root, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v3.mjs'))
  // The evaluator writes the budget into the bridge config itself; the deployment stays the same otherwise.
  assert.deepEqual({ ...budgeted.isolatedAudit, lockedBridge: undefined }, { ...plain.isolatedAudit, lockedBridge: undefined })
  assert.throws(() => auditedDshOptions({ ...input, bridge: 'v1', revision: 'budget-v1', taskTokenBudget: 40_000 }), /requires bridge v2/)
})

test('the read-cap overlay targets the dsh-base tool-fs row and validates against its real Config', async () => {
  const { readFileSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const repo = fileURLToPath(new URL('../../../', import.meta.url))
  const { parse } = await import(pathToFileURL(join(repo, 'packages/boot/plugin-manager/node_modules/yaml/dist/index.js')).href)
  const { Config } = await import(pathToFileURL(join(repo, 'packages/fs/tool-fs/src/index.ts')).href)
  const rows = parse(readFileSync(join(repo, 'alaira-core/hosts-patches/evaluation-tool-output.cordis.patch.yml'), 'utf8'))
  assert.deepEqual(rows, [{ id: 'tool-fs', config: { readMaxBytes: 16384 } }])
  // A patch config replaces the whole row config: dsh-base must not configure tool-fs, or this overlay would drop it.
  const base = parse(readFileSync(join(repo, 'packages/bundle/base/cordis.patch.yml'), 'utf8')) as unknown
  const baseRows = JSON.stringify(base)
  assert.match(baseRows, /"id":"tool-fs","name":"@deepseek-ai\/dsh-tool-fs"\}/)
  const resolved = Config(rows[0].config)
  assert.equal(resolved.readMaxBytes, 16384)
  assert.equal(resolved.readLimit, 2000)
  assert.equal(resolved.read, true)
})
