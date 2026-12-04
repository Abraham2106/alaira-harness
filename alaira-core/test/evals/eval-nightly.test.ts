import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

interface NightlyResult {
  readonly code: number
  readonly message: string
}

interface FakeChild extends EventEmitter {
  connected: boolean
  killSignals: string[]
  sentMessages: unknown[]
  send(message: unknown): boolean
  kill(signal?: string): boolean
}

interface SpawnOptions {
  readonly cwd: string
  readonly stdio: readonly ['ignore', 'inherit', 'inherit', 'ipc']
  readonly windowsHide: boolean
}

type SpawnFunction = (command: string, args: string[], options: SpawnOptions) => FakeChild

interface NightlyOptions {
  readonly cwd?: string
  readonly split?: 'dev' | 'test'
  readonly budgetMs?: number
  readonly terminationGraceMs?: number
  readonly spawn?: SpawnFunction
  readonly now?: () => number
  readonly signal?: AbortSignal
}

interface NightlyModule {
  readonly parseNightlyArgs: (argv: readonly string[]) => {
    readonly configPath: string
    readonly split: 'dev' | 'test'
    readonly budgetMs?: number
  }
  readonly runNightly: (configPath: string, options?: NightlyOptions) => Promise<NightlyResult>
}

const moduleUrl = new URL('../../scripts/eval-nightly.mjs', import.meta.url).href
const nightly = await import(moduleUrl) as NightlyModule

function tempConfig(config: unknown): { readonly root: string; readonly path: string; readonly cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'alaira eval nightly '))
  const path = join(root, 'eval.json')
  writeFileSync(path, JSON.stringify(config))
  return { root, path, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

interface FakeSpawnResult {
  readonly spawn: SpawnFunction
  readonly calls: { readonly command: string; readonly args: readonly string[]; readonly options: SpawnOptions }[]
  readonly children: readonly FakeChild[]
}

function fakeSpawn(
  exitCodes: readonly (number | null)[],
  options: { readonly supportsIpc?: boolean; readonly closeOnCancel?: boolean } = {},
): FakeSpawnResult {
  const calls: { command: string; args: readonly string[]; options: SpawnOptions }[] = []
  const children: FakeChild[] = []
  let nextCode = 0

  const spawn: SpawnFunction = (command, args, spawnOptions) => {
    calls.push({ command, args, options: spawnOptions })
    const child = new EventEmitter() as FakeChild
    child.connected = options.supportsIpc ?? true
    child.killSignals = []
    child.sentMessages = []
    child.send = message => {
      child.sentMessages.push(message)
      if (options.closeOnCancel ?? true) {
        queueMicrotask(() => child.emit('close', 0, null))
      }
      return true
    }
    child.kill = signal => {
      child.killSignals.push(signal ?? '')
      queueMicrotask(() => child.emit('close', null, signal ?? 'SIGTERM'))
      return true
    }
    children.push(child)

    const exitCode = exitCodes[nextCode++]
    if (exitCode !== null && exitCode !== undefined) {
      queueMicrotask(() => child.emit('close', exitCode, null))
    }
    return child
  }

  return { spawn, calls, children }
}

test('defaults to test split and runs execute then report with inherited output', async () => {
  const config = tempConfig({})
  try {
    const fake = fakeSpawn([0, 0])
    const result = await nightly.runNightly(config.path, { cwd: config.root, spawn: fake.spawn })

    assert.equal(result.code, 0)
    assert.equal(fake.calls.length, 2)
    assert.deepEqual(fake.calls.map(call => call.args.slice(3)), [
      ['eval', 'run', config.path, '--split', 'test', '--phase', 'execute'],
      ['eval', 'report', config.path, '--split', 'test'],
    ])
    assert.ok(fake.calls[0]?.args.includes('execute'))
    assert.ok(fake.calls.every(call => call.args.includes('--split') && call.args.includes('test')))
    assert.ok(fake.calls.every(call => call.options.stdio[0] === 'ignore'))
    assert.ok(fake.calls.every(call => call.options.stdio[1] === 'inherit'))
    assert.ok(fake.calls.every(call => call.options.stdio[3] === 'ipc'))
    assert.ok(fake.calls.every(call => call.options.cwd === config.root))
  } finally {
    config.cleanup()
  }
})

test('runs execute, judge, and report when config contains a judge', async () => {
  const config = tempConfig({ judge: { kind: 'local' } })
  try {
    const fake = fakeSpawn([0, 0, 0])
    const result = await nightly.runNightly(config.path, {
      cwd: config.root,
      split: 'dev',
      spawn: fake.spawn,
    })

    assert.equal(result.code, 0)
    assert.equal(fake.calls.length, 3)
    assert.deepEqual(fake.calls.map(call => call.args.slice(3)), [
      ['eval', 'run', config.path, '--split', 'dev', '--phase', 'execute'],
      ['eval', 'run', config.path, '--split', 'dev', '--phase', 'judge'],
      ['eval', 'report', config.path, '--split', 'dev'],
    ])
  } finally {
    config.cleanup()
  }
})

test('does not start later phases after a run failure', async () => {
  const config = tempConfig({ judge: { kind: 'local' } })
  try {
    const fake = fakeSpawn([7])
    const result = await nightly.runNightly(config.path, { cwd: config.root, spawn: fake.spawn })

    assert.equal(result.code, 7)
    assert.equal(fake.calls.length, 1)
  } finally {
    config.cleanup()
  }
})

test('returns report exit 3 as the task result', async () => {
  const config = tempConfig({})
  try {
    const fake = fakeSpawn([0, 3])
    const result = await nightly.runNightly(config.path, { cwd: config.root, spawn: fake.spawn })

    assert.equal(result.code, 3)
    assert.equal(fake.calls.length, 2)
  } finally {
    config.cleanup()
  }
})

test('requests graceful IPC cancellation on budget expiry and waits for child close', async () => {
  const config = tempConfig({})
  try {
    const fake = fakeSpawn([null], { supportsIpc: true, closeOnCancel: true })
    const result = await nightly.runNightly(config.path, {
      cwd: config.root,
      budgetMs: 100,
      terminationGraceMs: 20,
      spawn: fake.spawn,
    })

    assert.equal(result.code, 130)
    assert.deepEqual(fake.children[0]?.sentMessages, [{ type: 'alaira-eval-cancel' }])
    assert.deepEqual(fake.children[0]?.killSignals, [])
    assert.equal(fake.calls.length, 1)
  } finally {
    config.cleanup()
  }
})

test('falls back to killing the owned child after grace when IPC is unavailable', async () => {
  const config = tempConfig({})
  try {
    const fake = fakeSpawn([null], { supportsIpc: false })
    const result = await nightly.runNightly(config.path, {
      cwd: config.root,
      budgetMs: 100,
      terminationGraceMs: 5,
      spawn: fake.spawn,
    })

    assert.equal(result.code, 130)
    assert.deepEqual(fake.children[0]?.sentMessages, [])
    assert.deepEqual(fake.children[0]?.killSignals, ['SIGTERM'])
    assert.equal(fake.calls.length, 1)
  } finally {
    config.cleanup()
  }
})

test('throws for invalid split or budget flags', () => {
  assert.throws(() => nightly.parseNightlyArgs(['config.json', '--split', 'sealed']))
  assert.throws(() => nightly.parseNightlyArgs(['config.json', '--budget-ms', '0']))
})
