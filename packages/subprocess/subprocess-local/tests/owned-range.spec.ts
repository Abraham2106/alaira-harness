import { Context } from '@deepseek-ai/cordis'
import type { SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import LocalSubprocessRuntime from '../src/index.ts'
import { expect, it, vi } from 'vitest'

function spec(command: string, overrides: Partial<SubprocessSpawnSpec> = {}): SubprocessSpawnSpec {
  return {
    argv: [process.execPath, '-e', command === 'echo managed' ? 'console.log("managed")' : ''],
    cwd: process.cwd(), graceMs: 200,
    stdio: { stdin: 'ignore', stdout: { maxBytes: 1024 }, stderr: { maxBytes: 1024 } },
    ...overrides,
  }
}

it('rejects a required owned range before launching a fallback target', async () => {
  const ctx = new Context()
  const warning = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
  const fiber = await ctx.plugin(LocalSubprocessRuntime)
  const runtime = ctx.subprocess as LocalSubprocessRuntime
  const spawn = vi.fn(() => { throw new Error('Unexpected fallback target') })
  runtime.internals = { platform: 'darwin', spawn }
  try {
    expect(() => runtime.spawn(spec('true', { requireOwnedRange: true }))).toThrow('OS-owned process range is required')
    expect(spawn).not.toHaveBeenCalled()
    const invalid = spec('true')
    Reflect.set(invalid, 'requireOwnedRange', 'true')
    expect(() => runtime.spawn(invalid)).toThrow('Invalid process range requirement')
    expect(spawn).not.toHaveBeenCalled()
  } finally { warning.mockRestore(); await fiber.dispose() }
})

it.skipIf(process.platform !== 'win32')('honors a required owned range with the native Windows provider', async () => {
  const ctx = new Context()
  const fiber = await ctx.plugin(LocalSubprocessRuntime)
  try {
    const child = ctx.subprocess.spawn(spec('echo managed', { requireOwnedRange: true }))
    expect((await child.done).exitCode).toBe(0)
    expect(await child.waitForExit(AbortSignal.timeout(5000))).toBe(true)
    expect(child.collected.stdout?.readFrom(0).text.trim()).toBe('managed')
  } finally { await fiber.dispose() }
})
