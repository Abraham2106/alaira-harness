/** `it`/`describe`/`onTestFinished` over node:test, so ported specs keep their structure. Tests in a file run sequentially. */
import { describe as nodeDescribe, test as nodeTest, type TestContext } from 'node:test'

import { assertNode24 } from '../scripts/rules.mjs'

assertNode24()

export { expect } from './expect.ts'

let current: { context: TestContext, cleanups: (() => unknown)[] } | undefined

type Body = () => unknown | Promise<unknown>

function run(name: string, body: Body, options: { timeout?: number } = {}) {
  return nodeTest(name, options, async context => {
    const previous = current
    const frame = { context, cleanups: [] as (() => unknown)[] }
    current = frame
    try { await body() } finally {
      current = previous
      // Like vitest, cleanups run last-registered first, so resources close before their directories are removed.
      for (const cleanup of frame.cleanups.reverse()) await cleanup()
    }
  })
}

interface It {
  (name: string, body: Body, timeout?: number): void
  (name: string, options: { timeout?: number }, body: Body): void
  each<T>(cases: readonly T[]): (name: string, body: (value: T) => unknown, timeout?: number) => void
  skip(name: string, body?: Body): void
  skipIf(condition: unknown): It
}


export const it = ((name: string, second: Body | { timeout?: number }, third?: Body | number) => {
  if (typeof second === 'function') void run(name, second, typeof third === 'number' ? { timeout: third } : {})
  else if (typeof third === 'function') void run(name, third, second)
}) as It

it.each = <T>(cases: readonly T[]) => (name: string, body: (value: T) => unknown, timeout?: number) => {
  for (const value of cases) {
    const label = name.replace('%s', String(Array.isArray(value) ? value[0] : value)).replace('%j', JSON.stringify(value))
    void run(label, () => body(value), timeout === undefined ? {} : { timeout })
  }
}

it.skip = (name: string) => { void nodeTest(name, { skip: true }, () => {}) }
it.skipIf = (condition: unknown) => (condition ? Object.assign(
  (name: string) => it.skip(name),
  { each: <T>(cases: readonly T[]) => (name: string) => { for (const value of cases) it.skip(name.replace('%s', String(value))) }, skip: it.skip, skipIf: it.skipIf },
) as It : it)

/** A recorded spy: the replaced method keeps its behaviour and records each call's arguments. */
export interface Spy {
  readonly calls: unknown[][]
  mockRestore(): void
}

const stubbedEnv = new Map<string, string | undefined>()

/** The subset of vitest's `vi` the core tests use. */
export const vi = {
  spyOn(target: object, method: string): Spy {
    const record = target as Record<string, unknown>
    const original = record[method]
    if (typeof original !== 'function') throw new Error(`spyOn: ${method} is not a function`)
    const calls: unknown[][] = []
    record[method] = function (this: unknown, ...args: unknown[]) {
      calls.push(args)
      return (original as (...values: unknown[]) => unknown).apply(this, args)
    }
    return { calls, mockRestore: () => { record[method] = original } }
  },
  stubEnv(name: string, value: string): void {
    if (!stubbedEnv.has(name)) stubbedEnv.set(name, process.env[name])
    process.env[name] = value
  },
  unstubAllEnvs(): void {
    for (const [name, value] of stubbedEnv) {
      if (value === undefined) Reflect.deleteProperty(process.env, name)
      else process.env[name] = value
    }
    stubbedEnv.clear()
  },
}

export function describe(name: string, body: () => void): void {
  void nodeDescribe(name, body)
}

/** Register cleanup for the running test; throws outside a test body. */
export function onTestFinished(cleanup: () => unknown | Promise<unknown>): void {
  if (!current) throw new Error('onTestFinished called outside a test')
  current.cleanups.push(cleanup)
}
