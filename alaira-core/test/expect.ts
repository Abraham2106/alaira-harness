/** Minimal assertion helpers over node:assert, so core tests run with `node --test` and no test framework. */
import assert from 'node:assert/strict'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** True when `actual` contains every property of `expected`, recursively (arrays compare element-wise). */
function matchesObject(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length
      && expected.every((item, index) => matchesObject(actual[index], item))
  }
  if (isObject(expected)) {
    return isObject(actual) && Object.entries(expected).every(([key, value]) => matchesObject(actual[key], value))
  }
  return Object.is(actual, expected)
}

function thrownMatches(error: unknown, expected?: string | RegExp | (new (...args: never[]) => unknown)): boolean {
  if (expected === undefined) return true
  const message = error instanceof Error ? error.message : String(error)
  if (typeof expected === 'string') return message.includes(expected)
  if (expected instanceof RegExp) return expected.test(message)
  return error instanceof expected
}

interface Matchers {
  toBe(expected: unknown): void
  toEqual(expected: unknown): void
  toStrictEqual(expected: unknown): void
  toMatchObject(expected: unknown): void
  toBeCloseTo(expected: number, digits?: number): void
  toBeGreaterThan(expected: number): void
  toBeGreaterThanOrEqual(expected: number): void
  toBeLessThan(expected: number): void
  toBeLessThanOrEqual(expected: number): void
  toBeNull(): void
  toBeUndefined(): void
  toBeDefined(): void
  toBeTruthy(): void
  toBeFalsy(): void
  toContain(expected: unknown): void
  toHaveLength(expected: number): void
  toMatch(expected: string | RegExp): void
  toThrow(expected?: string | RegExp | (new (...args: never[]) => unknown)): void
  toHaveBeenCalled(): void
  toBeInstanceOf(expected: new (...args: never[]) => unknown): void
}

function matchers(actual: unknown, negate: boolean): Matchers {
  const check = (passed: boolean, message: string) => {
    if (passed === negate) assert.fail(`${negate ? 'not ' : ''}${message}`)
  }
  const show = (value: unknown) => {
    try { return JSON.stringify(value) } catch { return String(value) }
  }
  return {
    toBe: expected => check(Object.is(actual, expected), `expected ${show(actual)} to be ${show(expected)}`),
    toEqual: expected => {
      let equal = true
      try { assert.deepStrictEqual(JSON.parse(JSON.stringify(actual ?? null)), JSON.parse(JSON.stringify(expected ?? null))) } catch { equal = false }
      check(equal, `expected ${show(actual)} to equal ${show(expected)}`)
    },
    toStrictEqual: expected => {
      let equal = true
      try { assert.deepStrictEqual(actual, expected) } catch { equal = false }
      check(equal, `expected ${show(actual)} to strictly equal ${show(expected)}`)
    },
    toMatchObject: expected => check(matchesObject(actual, expected), `expected ${show(actual)} to match ${show(expected)}`),
    toBeCloseTo: (expected, digits = 2) => check(
      typeof actual === 'number' && Math.abs(actual - expected) < 10 ** -digits / 2,
      `expected ${show(actual)} to be close to ${expected}`,
    ),
    toBeGreaterThan: expected => check(typeof actual === 'number' && actual > expected, `expected ${show(actual)} > ${expected}`),
    toBeGreaterThanOrEqual: expected => check(typeof actual === 'number' && actual >= expected, `expected ${show(actual)} >= ${expected}`),
    toBeLessThan: expected => check(typeof actual === 'number' && actual < expected, `expected ${show(actual)} < ${expected}`),
    toBeLessThanOrEqual: expected => check(typeof actual === 'number' && actual <= expected, `expected ${show(actual)} <= ${expected}`),
    toBeNull: () => check(actual === null, `expected ${show(actual)} to be null`),
    toBeUndefined: () => check(actual === undefined, `expected ${show(actual)} to be undefined`),
    toBeDefined: () => check(actual !== undefined, 'expected value to be defined'),
    toBeTruthy: () => check(Boolean(actual), `expected ${show(actual)} to be truthy`),
    toBeFalsy: () => check(!actual, `expected ${show(actual)} to be falsy`),
    toContain: expected => check(
      typeof actual === 'string' ? typeof expected === 'string' && actual.includes(expected)
        : Array.isArray(actual) && actual.includes(expected),
      `expected ${show(actual)} to contain ${show(expected)}`,
    ),
    toHaveLength: expected => check(
      (typeof actual === 'string' || Array.isArray(actual)) && actual.length === expected,
      `expected length ${expected}, got ${show((actual as { length?: unknown } | null)?.length)}`,
    ),
    toMatch: expected => check(
      typeof actual === 'string' && (typeof expected === 'string' ? actual.includes(expected) : expected.test(actual)),
      `expected ${show(actual)} to match ${String(expected)}`,
    ),
    toHaveBeenCalled: () => check(
      typeof actual === 'object' && actual !== null && Array.isArray((actual as { calls?: unknown }).calls)
        && (actual as { calls: unknown[] }).calls.length > 0,
      'expected spy to have been called',
    ),
    toBeInstanceOf: expected => check(actual instanceof expected, `expected instance of ${expected.name}`),
    toThrow: expected => {
      if (typeof actual !== 'function') assert.fail('toThrow expects a function')
      let thrown: { error: unknown } | undefined
      try { (actual as () => unknown)() } catch (error) { thrown = { error } }
      check(thrown !== undefined && thrownMatches(thrown.error, expected), `expected function to throw ${String(expected ?? '')}`)
    },
  }
}

interface Expectation extends Matchers {
  readonly not: Matchers
  readonly rejects: {
    toThrow(expected?: string | RegExp | (new (...args: never[]) => unknown)): Promise<void>
    toBeInstanceOf(expected: new (...args: never[]) => unknown): Promise<void>
    toMatchObject(expected: unknown): Promise<void>
    toBe(expected: unknown): Promise<void>
  }
  readonly resolves: {
    toEqual(expected: unknown): Promise<void>
    toBe(expected: unknown): Promise<void>
    toMatchObject(expected: unknown): Promise<void>
  }
}

async function rejection(actual: unknown): Promise<unknown> {
  try { await (typeof actual === 'function' ? (actual as () => unknown)() : actual) } catch (error) { return error }
  return assert.fail('expected a rejection')
}

export function expect(actual: unknown): Expectation {
  return {
    ...matchers(actual, false),
    not: matchers(actual, true),
    rejects: {
      async toThrow(expected) {
        const error = await rejection(actual)
        if (!thrownMatches(error, expected)) assert.fail(`expected rejection ${String(expected ?? '')}, got ${String(error)}`)
      },
      async toBeInstanceOf(expected) {
        const error = await rejection(actual)
        if (!(error instanceof expected)) assert.fail(`expected rejection instance of ${expected.name}, got ${String(error)}`)
      },
      async toMatchObject(expected) { expect(await rejection(actual)).toMatchObject(expected) },
      async toBe(expected) { expect(await rejection(actual)).toBe(expected) },
    },
    resolves: {
      async toEqual(expected) { expect(await actual).toEqual(expected) },
      async toBe(expected) { expect(await actual).toBe(expected) },
      async toMatchObject(expected) { expect(await actual).toMatchObject(expected) },
    },
  }
}
