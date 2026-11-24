/**
 * Proposer draft format (ADR-D8, ADR-D11): the only thing that leaves a proposer — integrated, external or containerised —
 * is this JSON, parsed strictly and checked against the edit policy the core projected. Pure.
 */
import type { EditableProposerFile, ProposerDriverContext, ScriptedProposerPatch } from './contracts.ts'
import { projectEditableFiles } from './contracts.ts'
import { s, SchemaError } from '../schema.ts'

const AuditSchema = s.strictObject({
  targetSignature: s.string().regex(/^.{1,200}$/s),
  surface: s.enum(['prompt', 'skill']),
  expectedEffect: s.string().regex(/^.{1,500}$/s),
  regressionRisks: s.array(s.string().regex(/^.{1,200}$/s)).max(8),
})

export const DraftOutputSchema = s.strictObject({
  patches: s.array(s.strictObject({ relativePath: s.string(), content: s.string(), audit: AuditSchema })).max(8),
})

export const OUTPUT_FORMAT = '{"patches":[{"relativePath":"userland/prompts/<file>.txt","content":"<full new file>","audit":{"targetSignature":"...","surface":"prompt|skill","expectedEffect":"...","regressionRisks":["..."]}}]}'

export class DraftRejectedError extends Error {
  constructor(readonly code: 'MALFORMED' | 'OUTSIDE_POLICY' | 'BUDGET' | 'EMPTY' | 'RUNNABLE_FAILED', message: string) {
    super(message)
    this.name = 'DraftRejectedError'
  }
}

function parse(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '')
  try { return JSON.parse(trimmed) } catch { throw new DraftRejectedError('MALFORMED', 'draft: output is not JSON') }
}

/** Validate a draft against the policy the core projected; returns patches the host can admit. */
export function validateDraft(raw: unknown, context: ProposerDriverContext): readonly ScriptedProposerPatch[] {
  let draft
  try { draft = DraftOutputSchema.parse(parse(raw)) } catch (error) {
    if (error instanceof DraftRejectedError) throw error
    throw new DraftRejectedError('MALFORMED', `draft: ${error instanceof SchemaError ? error.message : 'invalid output'}`)
  }
  if (draft.patches.length === 0) throw new DraftRejectedError('EMPTY', 'draft: no patches')
  const policy = context.editPolicy
  const editable = new Map<string, EditableProposerFile>(
    projectEditableFiles(context.editableFiles ?? [], policy).map(file => [file.relativePath, file]),
  )
  if (draft.patches.length > policy.budget.maxFilesChanged) throw new DraftRejectedError('BUDGET', 'draft: too many files')
  const seen = new Set<string>()
  let bytes = 0
  for (const patch of draft.patches) {
    const path = patch.relativePath
    if (!editable.has(path) || seen.has(path)) throw new DraftRejectedError('OUTSIDE_POLICY', `draft: path not editable: ${path}`)
    seen.add(path)
    const size = Buffer.byteLength(patch.content)
    bytes += size
    if (size > policy.budget.maxFileBytes || bytes > policy.budget.maxDiffBytes) throw new DraftRejectedError('BUDGET', 'draft: over byte budget')
  }
  return Object.freeze(draft.patches.map(patch => Object.freeze({
    relativePath: patch.relativePath, content: patch.content, audit: Object.freeze({ ...patch.audit }),
  })))
}
