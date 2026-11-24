/** Userland tool effect policy and the preflight rejection error. Pure (ADR-D5). */
import type { ToolEffect } from './loader.ts'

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
