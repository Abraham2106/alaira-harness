/**
 * Optional proposer adapter for LangChain / LangGraph (ADR-D8). Any object with `invoke(input)` — a LangChain
 * Runnable, a compiled LangGraph graph, or a plain function wrapper — can draft candidate patches.
 *
 * The rule: an integration may propose or observe; it never decides. The runnable receives only the held-in
 * evidence and the projected editable files; what it returns is parsed strictly and checked against the edit policy
 * here, and then goes through the same admission, tests and gate as any other candidate. Graph state lives only for
 * one call.
 */
import type { ProposerDriverContext, ScriptedProposerPatch } from '../../../src/proposer/contracts.ts'
import { projectEditableFiles } from '../../../src/proposer/contracts.ts'
import { DraftRejectedError, OUTPUT_FORMAT, validateDraft } from '../../../src/proposer/draft.ts'

/** Structural subset of LangChain's `Runnable`; no dependency on the library itself. */
export interface InvokableRunnable<I, O> {
  invoke(input: I, options?: { readonly signal?: AbortSignal }): Promise<O>
}

/** What the runnable sees. Deliberately small; nothing here can name held-out or sealed content. */
export interface DraftInput {
  readonly candidateIndex: number
  readonly evidence: ProposerDriverContext['evidence']
  readonly targetSignature: string | null
  readonly editableFiles: readonly { readonly relativePath: string, readonly content: string }[]
  readonly limits: { readonly maxFilesChanged: number, readonly maxFileBytes: number, readonly maxDiffBytes: number }
  /** Instructs the runnable to answer with this JSON shape. */
  readonly outputFormat: string
}

export { DraftOutputSchema, DraftRejectedError, OUTPUT_FORMAT, validateDraft } from '../../../src/proposer/draft.ts'

export function draftInput(context: ProposerDriverContext): DraftInput {
  const files = projectEditableFiles(context.editableFiles ?? [], context.editPolicy)
  return Object.freeze({
    candidateIndex: context.candidateIndex ?? 1,
    evidence: context.evidence,
    targetSignature: context.targetPhi === undefined ? null : JSON.stringify(context.targetPhi),
    editableFiles: files.map(file => ({ relativePath: file.relativePath, content: file.content })),
    limits: { ...context.editPolicy.budget },
    outputFormat: OUTPUT_FORMAT,
  })
}

/**
 * Wrap a runnable as a patch drafter. The host turns the returned patches into a candidate worktree with its existing
 * scripted path; nothing here writes files or touches the ledger.
 */
export function runnableDrafter(runnable: InvokableRunnable<DraftInput, unknown>) {
  return async (context: ProposerDriverContext, signal?: AbortSignal): Promise<readonly ScriptedProposerPatch[]> => {
    let output: unknown
    try {
      output = await runnable.invoke(draftInput(context), signal === undefined ? undefined : { signal })
    } catch (error) {
      throw new DraftRejectedError('RUNNABLE_FAILED', `draft: runnable failed (${error instanceof Error ? error.name : 'unknown'})`)
    }
    const content = typeof output === 'object' && output !== null && 'content' in output ? (output as { content: unknown }).content : output
    return validateDraft(content, context)
  }
}
