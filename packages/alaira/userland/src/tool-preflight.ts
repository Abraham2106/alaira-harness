import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ToolEffect } from './loader.ts'
import type { ModelHarnessProfile } from './types.ts'
import {
  executeUserlandCode,
  readProfileSurfaceFiles,
  type UserlandIsolatedExecutor,
} from './isolated-execution.ts'

export type UserlandToolManifest = {
  readonly version: 1
  readonly name: string
  readonly effect: ToolEffect
  /** Relative path from the tool directory to an automated test entry (Node script). */
  readonly test: string
  /** Relative handler for an admitted effect; dispatch requires the OS-confined userland executor. */
  readonly handler?: string
  /** Model-visible description; required together with `handler` for a callable tool. */
  readonly description?: string
  /** JSON Schema object for model arguments. */
  readonly parameters?: Record<string, unknown>
}

/** Effects currently admitted into the model-callable tool list. */
export const CALLABLE_USERLAND_TOOL_EFFECTS = Object.freeze(['read-only', 'workspace-write'] as const)

export type CallableUserlandToolEffect = (typeof CALLABLE_USERLAND_TOOL_EFFECTS)[number]

export const KERNEL_RESERVED_TOOL_NAMES = Object.freeze(['run_isolated', 'read_file', 'write_file'] as const)

export function isCallableUserlandToolEffect(effect: ToolEffect): effect is CallableUserlandToolEffect {
  return (CALLABLE_USERLAND_TOOL_EFFECTS as readonly string[]).includes(effect)
}

export type ToolPreflightResult = {
  readonly tool: string
  readonly effect: ToolEffect
  readonly passed: boolean
  readonly detail: string
}

export class ToolPreflightRejectedError extends Error {
  readonly code = 'tool-preflight-rejected' as const

  constructor(readonly results: readonly ToolPreflightResult[]) {
    const failed = results.filter(result => !result.passed).map(result => result.tool).join(', ')
    super(`Userland tool preflight rejected: ${failed}`)
    this.name = 'ToolPreflightRejectedError'
  }
}

const EFFECTS = new Set<ToolEffect>(['read-only', 'workspace-write', 'network', 'process', 'admin'])

function parseManifest(raw: unknown, manifestPath: string): UserlandToolManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${manifestPath}: expected manifest object`)
  const record = raw as Record<string, unknown>
  if (record.version !== 1) throw new Error(`${manifestPath}: unsupported manifest version`)
  if (typeof record.name !== 'string' || record.name.length < 1) throw new Error(`${manifestPath}: missing tool name`)
  if (typeof record.test !== 'string' || record.test.length < 1) throw new Error(`${manifestPath}: missing test script`)
  if (typeof record.effect !== 'string' || !EFFECTS.has(record.effect as ToolEffect)) {
    throw new Error(`${manifestPath}: invalid or missing effect`)
  }
  const handler = record.handler
  const description = record.description
  const parameters = record.parameters
  if (handler !== undefined && (typeof handler !== 'string' || handler.length < 1)) {
    throw new Error(`${manifestPath}: handler must be a relative path`)
  }
  if (description !== undefined && typeof description !== 'string') {
    throw new Error(`${manifestPath}: description must be a string`)
  }
  if (parameters !== undefined && (!parameters || typeof parameters !== 'object' || Array.isArray(parameters))) {
    throw new Error(`${manifestPath}: parameters must be a JSON Schema object`)
  }
  return {
    version: 1,
    name: record.name,
    effect: record.effect as ToolEffect,
    test: record.test,
    ...(typeof handler === 'string' ? { handler } : {}),
    ...(typeof description === 'string' ? { description } : {}),
    ...(parameters !== undefined ? { parameters: parameters as Record<string, unknown> } : {}),
  }
}

/** Parse a userland tool manifest at a digest-bound snapshot path. */
export function parseUserlandToolManifest(raw: unknown, manifestPath: string): UserlandToolManifest {
  return parseManifest(raw, manifestPath)
}

async function listToolDirectories(workspaceRoot: string): Promise<string[]> {
  const toolsRoot = join(workspaceRoot, 'userland', 'tools')
  let entries: string[]
  try {
    entries = await readdir(toolsRoot)
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }
  const directories: string[] = []
  for (const entry of entries) {
    const absolute = join(toolsRoot, entry)
    if ((await stat(absolute)).isDirectory()) directories.push(entry)
  }
  return directories.sort()
}

async function preflightOneTool(
  workspaceRoot: string,
  toolName: string,
  options: PreflightUserlandToolsOptions,
): Promise<ToolPreflightResult> {
  const timeoutMs = options.timeoutMs ?? 30_000
  if (!/^[A-Za-z0-9_-]+$/.test(toolName)) {
    return { tool: toolName, effect: 'read-only', passed: false, detail: 'invalid tool directory name' }
  }
  if (!options.profile) {
    return { tool: toolName, effect: 'read-only', passed: false, detail: 'verified profile snapshot is required for preflight' }
  }
  let manifest: UserlandToolManifest
  let files: Readonly<Record<string, string>>
  try {
    files = await readProfileSurfaceFiles(workspaceRoot, options.profile, `userland/tools/${toolName}`)
    const manifestPath = `userland/tools/${toolName}/manifest.json`
    const contents = files[manifestPath]
    if (contents === undefined) throw new Error(`${manifestPath}: not included in verified profile`)
    manifest = parseManifest(JSON.parse(contents) as unknown, manifestPath)
  } catch (error) {
    return {
      tool: toolName,
      effect: 'read-only',
      passed: false,
      detail: error instanceof Error ? error.message : 'invalid manifest',
    }
  }
  if (manifest.name !== toolName) {
    return {
      tool: toolName,
      effect: manifest.effect,
      passed: false,
      detail: `manifest name ${manifest.name} does not match directory ${toolName}`,
    }
  }
  if (!isCallableUserlandToolEffect(manifest.effect)) {
    return {
      tool: toolName,
      effect: manifest.effect,
      passed: false,
      detail: `userland tool effect ${manifest.effect} is not authorized by policy`,
    }
  }
  if (typeof manifest.test !== 'string') {
    return { tool: toolName, effect: manifest.effect, passed: false, detail: 'invalid test path' }
  }
  const outcome = await executeUserlandCode(options.executor, {
    kind: 'preflight',
    files,
    entry: `userland/tools/${toolName}/${manifest.test}`,
    mode: 'script',
    timeoutMs,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  })
  return {
    tool: toolName,
    effect: manifest.effect,
    passed: outcome.ok,
    detail: outcome.ok ? 'ok' : outcome.detail,
  }
}

export type PreflightUserlandToolsOptions = {
  /** When set, only these tool directory names are checked (used for candidate deltas). */
  readonly tools?: readonly string[]
  /** Exact candidate snapshot whose digests authorize the code bundle. */
  readonly profile?: ModelHarnessProfile
  /** Required for executable effects; direct host execution is never used. */
  readonly executor?: UserlandIsolatedExecutor
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

/**
 * Run each eligible userland tool self-test in a host-provided OS-confined runner.
 * Missing snapshots or runners fail closed before candidate code is dispatched.
 * Intended to run before campaign evaluation consumes budget.
 */
export async function preflightUserlandTools(
  workspaceRoot: string,
  options: PreflightUserlandToolsOptions = {},
): Promise<readonly ToolPreflightResult[]> {
  const names = options.tools ?? await listToolDirectories(workspaceRoot)
  const results: ToolPreflightResult[] = []
  for (const tool of names) results.push(await preflightOneTool(workspaceRoot, tool, options))
  return results
}

/** Fail closed when any selected tool test does not pass. */
export async function assertUserlandToolsPreflight(
  workspaceRoot: string,
  options: PreflightUserlandToolsOptions = {},
): Promise<readonly ToolPreflightResult[]> {
  const results = await preflightUserlandTools(workspaceRoot, options)
  if (results.some(result => !result.passed)) throw new ToolPreflightRejectedError(results)
  return results
}
