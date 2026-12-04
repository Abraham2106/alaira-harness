import { spawn } from 'node:child_process'
import { createWriteStream, mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { loopbackBaseUrl } from './client.ts'
import { requireNvidiaDevice } from './device.ts'

export interface LlamaTarget {
  readonly baseUrl: string
  readonly model: string
  readonly weights: string
  /** llama.cpp device id; it must name an NVIDIA GPU. */
  readonly device: string
  readonly reasoningBudget?: number
}

async function assertPortAvailable(host: string, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen({ port, host, exclusive: true }, () => {
      probe.close(error => error ? reject(error) : resolve())
    })
  })
}

async function healthy(baseUrl: string, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(baseUrl + '/health', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]), redirect: 'error',
    })
    await response.body?.cancel()
    return response.ok
  } catch {
    signal.throwIfAborted()
    return false
  }
}

/** Spawn and reap one owned model process under the surrounding CLI's GPU lock. */
export async function withLlama<T>(
  command: string, target: LlamaTarget, gpuLayers: number | 'auto', logPath: string, signal: AbortSignal,
  operation: () => Promise<T>,
): Promise<T> {
  const base = loopbackBaseUrl(target.baseUrl)
  const url = new URL(base)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const port = Number(url.port || 80)
  signal.throwIfAborted()
  await requireNvidiaDevice(command, target.device, signal)
  await assertPortAvailable(host, port)
  mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 })
  const log = createWriteStream(logPath, { flags: 'a', mode: 0o600 })
  const logReady = new Promise<void>((resolve, reject) => {
    log.once('open', () => resolve())
    log.once('error', reject)
  })
  await logReady
  const child = spawn(command, [
    '--device', target.device, '--host', host, '--port', String(port), '--model', target.weights, '--alias', target.model,
    '--n-gpu-layers', String(gpuLayers), '--ctx-size', '8192', '--threads', '4', '--parallel', '1',
    ...(gpuLayers === 'auto' ? ['--fit', 'on', '--fit-target', '512'] : []),
    ...(target.reasoningBudget === undefined ? [] : ['--reasoning-budget', String(target.reasoningBudget)]),
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.pipe(log, { end: false })
  child.stderr.pipe(log, { end: false })
  let startupFailure: Error | undefined
  child.once('error', error => { startupFailure = error })
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
  const ready = AbortSignal.any([signal, AbortSignal.timeout(150_000)])
  try {
    for (;;) {
      ready.throwIfAborted()
      if (startupFailure) throw startupFailure
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error('llama.cpp exited before readiness. See ' + logPath)
      }
      if (await healthy(base, ready)) break
      await delay(300, undefined, { signal: ready })
    }
    return await operation()
  } finally {
    child.kill()
    const force = setTimeout(() => child.kill('SIGKILL'), 4_000)
    force.unref()
    try { await closed }
    finally {
      clearTimeout(force)
      await new Promise<void>((resolve, reject) => {
        log.once('error', reject)
        log.end(resolve)
      })
    }
  }
}
