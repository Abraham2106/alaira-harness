#!/usr/bin/env node
import { spawn as spawnChild } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = resolve(SCRIPT_DIRECTORY, '..')
const ALAIRA_ENTRY = resolve(PROJECT_ROOT, 'bin/alaira.ts')

export function parseNightlyArgs(argv) {
  let configPath
  let split = 'test'
  let budgetMs
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]
    if (argument === '--split') {
      const value = argv[++index]
      if (value !== 'dev' && value !== 'test') throw new Error('--split must be dev or test')
      split = value
    } else if (argument === '--budget-ms') {
      const value = argv[++index]
      const parsed = Number(value)
      if (!value || !Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new Error('--budget-ms must be a positive safe integer')
      }
      budgetMs = parsed
    } else if (argument.startsWith('-')) {
      throw new Error('Unknown option: ' + argument)
    } else if (configPath === undefined) {
      configPath = argument
    } else {
      throw new Error('Only one config path is allowed')
    }
  }
  if (configPath === undefined) throw new Error('Usage: eval-nightly.mjs <config.json> [--split dev|test] [--budget-ms N]')
  return { configPath, split, ...(budgetMs === undefined ? {} : { budgetMs }) }
}

function readConfig(configPath) {
  let parsed
  try {
    parsed = JSON.parse(readFileSync(configPath, 'utf8'))
  } catch (error) {
    throw new Error('Cannot read eval config: ' + configPath, { cause: error })
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Eval config must be a JSON object')
  }
  return parsed
}

function runChild(args, options) {
  const remainingMs = options.deadline - options.now()
  if (remainingMs <= 0 || options.signal?.aborted) {
    return Promise.resolve({ code: 130, message: 'Nightly evaluation interrupted before phase start' })
  }

  return new Promise(resolveResult => {
    let timedOut = false
    let interrupted = false
    let settled = false
    let child
    let timer
    let graceTimer
    let cancellationRequested = false

    const finish = result => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (graceTimer !== undefined) clearTimeout(graceTimer)
      options.signal?.removeEventListener('abort', onAbort)
      resolveResult(result)
    }
    const requestCancellation = () => {
      if (cancellationRequested) return
      cancellationRequested = true
      if (child?.connected && typeof child.send === 'function') {
        try {
          child.send({ type: 'alaira-eval-cancel' })
        } catch (_closedIpc) {
          // Continue to the bounded termination fallback if IPC is closing.
        }
      }
      graceTimer = setTimeout(() => child?.kill('SIGTERM'), options.terminationGraceMs)
    }
    const onAbort = () => {
      interrupted = true
      requestCancellation()
    }

    try {
      child = options.spawn(process.execPath, [
        '--experimental-transform-types',
        '--no-warnings',
        ALAIRA_ENTRY,
        ...args,
      ], {
        cwd: options.cwd,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        windowsHide: true,
      })
    } catch (error) {
      finish({ code: 1, message: 'Could not start Alaira CLI: ' + String(error) })
      return
    }

    options.signal?.addEventListener('abort', onAbort, { once: true })
    if (options.signal?.aborted) onAbort()

    if (Number.isFinite(remainingMs)) {
      timer = setTimeout(() => {
        timedOut = true
        requestCancellation()
      }, remainingMs)
    }

    child.once('error', error => {
      finish({ code: 1, message: 'Alaira CLI process error: ' + error.message })
    })
    child.once('close', (code, signal) => {
      if (timedOut || interrupted || signal !== null || code === null) {
        finish({ code: 130, message: 'Nightly evaluation interrupted' })
      } else {
        finish({ code: code ?? 1, message: 'Alaira phase exited with code ' + String(code) })
      }
    })
  })
}

/** Run local eval phases sequentially; persisted CLI state makes reruns resume the same run. */
export async function runNightly(configPath, options = {}) {
  const split = options.split ?? 'test'
  if (split !== 'dev' && split !== 'test') throw new Error('split must be dev or test')
  const budgetMs = options.budgetMs
  const terminationGraceMs = options.terminationGraceMs ?? 8000
  if (!Number.isSafeInteger(terminationGraceMs) || terminationGraceMs <= 0) {
    throw new Error('terminationGraceMs must be a positive safe integer')
  }
  if (budgetMs !== undefined && (!Number.isSafeInteger(budgetMs) || budgetMs <= 0)) {
    throw new Error('budgetMs must be a positive safe integer')
  }

  const cwd = options.cwd ?? process.cwd()
  const resolvedConfig = isAbsolute(configPath) ? configPath : resolve(cwd, configPath)
  const config = readConfig(resolvedConfig)
  const now = options.now ?? (() => performance.now())
  const deadline = budgetMs === undefined ? Number.POSITIVE_INFINITY : now() + budgetMs
  const spawn = options.spawn ?? spawnChild
  const signal = options.signal
  const phases = [
    ['eval', 'run', resolvedConfig, '--split', split, '--phase', 'execute'],
    ...(config.judge === undefined || config.judge === null ? [] : [
      ['eval', 'run', resolvedConfig, '--split', split, '--phase', 'judge'],
    ]),
    ['eval', 'report', resolvedConfig, '--split', split],
  ]

  for (const args of phases) {
    const result = await runChild(args, { cwd, deadline, now, spawn, signal, terminationGraceMs })
    if (result.code === 130) return result
    const isReport = args[1] === 'report'
    if (isReport && result.code === 3) return result
    if (result.code !== 0) return result
  }

  return { code: 0, message: 'Nightly evaluation completed' }
}

export async function main(argv, options = {}) {
  let parsed
  try {
    parsed = parseNightlyArgs(argv)
  } catch (error) {
    return { code: 2, message: error instanceof Error ? error.message : String(error) }
  }
  try {
    return await runNightly(parsed.configPath, { ...options, split: parsed.split, ...(parsed.budgetMs === undefined ? {} : { budgetMs: parsed.budgetMs }) })
  } catch (error) {
    return { code: 1, message: error instanceof Error ? error.message : String(error) }
  }
}

const invokedPath = process.argv[1] === undefined ? undefined : resolve(process.argv[1])
if (invokedPath === fileURLToPath(import.meta.url)) {
  const controller = new AbortController()
  const interrupt = () => controller.abort()
  process.once('SIGINT', interrupt)
  try {
    const result = await main(process.argv.slice(2), { signal: controller.signal })
    process.stderr.write(result.message + '\n')
    process.exitCode = result.code
  } finally {
    process.removeListener('SIGINT', interrupt)
  }
}
