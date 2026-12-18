/**
 * Proposer draft format (ADR-D8, ADR-D11): the only thing that leaves a proposer — integrated, external or containerised —
 * is this JSON, parsed strictly and checked against the edit policy the core projected. Pure.
 */
import type { EditableProposerFile, ProposerDriverContext, ScriptedProposerPatch } from './contracts.ts'
import { projectEditableFiles, proposerPathFilter, PROPOSER_SKILL_FILE } from './contracts.ts'
import { s, SchemaError } from '../schema.ts'

const AuditSchema = s.strictObject({
  targetSignature: s.string().regex(/^.{1,200}$/s),
  surface: s.enum(['prompt', 'skill', 'harness']),
  expectedEffect: s.string().regex(/^.{1,500}$/s),
  regressionRisks: s.array(s.string().regex(/^.{1,200}$/s)).max(8),
})

// A patch either carries the full new content or, with `delete: true` and no content, removes a skill.
const PatchSchema = s.strictObject({
  relativePath: s.string(),
  content: s.string().optional(),
  delete: s.literal(true).optional(),
  audit: AuditSchema,
}).refine(patch => (patch.content === undefined) === (patch.delete === true), {
  message: 'a patch needs either content or "delete": true, not both',
})

export const DraftOutputSchema = s.strictObject({
  patches: s.array(PatchSchema).max(8),
})

/** Audit target for a change that only removes or shortens text, which needs no failure group to justify it. */
export const SIMPLIFY_TARGET = 'simplify'

/** The format shown by proposer prompt v1, kept so that campaigns recorded under it resume with the same text. */
export const OUTPUT_FORMAT_V1 = '{"patches":[{"relativePath":"userland/prompts/<file>.txt","content":"<full new file>","audit":{"targetSignature":"...","surface":"prompt|skill","expectedEffect":"...","regressionRisks":["..."]}}]}'

export const OUTPUT_FORMAT = '{"patches":[{"relativePath":"userland/prompts/<file>.txt","content":"<full new file>","audit":{"targetSignature":"<signatureKey or simplify>","surface":"prompt|skill|harness","expectedEffect":"...","regressionRisks":["..."]}}]}'

export class DraftRejectedError extends Error {
  constructor(readonly code: 'MALFORMED' | 'OUTSIDE_POLICY' | 'BUDGET' | 'EMPTY' | 'RUNNABLE_FAILED' | 'AUDIT', message: string) {
    super(message)
    this.name = 'DraftRejectedError'
  }
}

export interface DraftValidationOptions {
  /**
   * Require each audit.targetSignature to name an editable evidence group, or `simplify` for a deletion or a shortening.
   * Off by default so that adapters and recorded drafts keep their earlier meaning.
   */
  readonly requireTargetSignature?: boolean
  /** Every path of the base profile, shown or not: a new skill may not take the place of a file the proposer never saw. */
  readonly existingPaths?: ReadonlySet<string>
}

function parse(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '')
  try { return JSON.parse(trimmed) } catch { throw new DraftRejectedError('MALFORMED', 'draft: output is not JSON') }
}

const normalize = (patch: { relativePath: string, content?: string, delete?: true, audit: ScriptedProposerPatch['audit'] }): ScriptedProposerPatch =>
  Object.freeze({
    relativePath: patch.relativePath, content: patch.content ?? '', ...(patch.delete === true ? { delete: true as const } : {}),
    audit: Object.freeze({ ...patch.audit }),
  })

/** Parse a draft without the edit policy: the shape a recorded draft had when its digest was journaled. */
export function parseDraft(raw: unknown): readonly ScriptedProposerPatch[] {
  try { return Object.freeze(DraftOutputSchema.parse(parse(raw)).patches.map(normalize)) } catch (error) {
    if (error instanceof DraftRejectedError) throw error
    throw new DraftRejectedError('MALFORMED', `draft: ${error instanceof SchemaError ? error.message : 'invalid output'}`)
  }
}

/** Validate a draft against the policy the core projected; returns patches the host can admit. */
export function validateDraft(raw: unknown, context: ProposerDriverContext, options: DraftValidationOptions = {}): readonly ScriptedProposerPatch[] {
  const patches = parseDraft(raw)
  if (patches.length === 0) throw new DraftRejectedError('EMPTY', 'draft: no patches')
  const policy = context.editPolicy
  const editable = new Map<string, EditableProposerFile>(
    projectEditableFiles(context.editableFiles ?? [], policy).map(file => [file.relativePath, file]),
  )
  const allowed = proposerPathFilter(policy)
  const targets = options.requireTargetSignature === true
    ? new Set(context.evidence.groups.filter(group => group.editable !== false).map(group => group.signatureKey))
    : undefined
  if (patches.length > policy.budget.maxFilesChanged) throw new DraftRejectedError('BUDGET', 'draft: too many files')
  const seen = new Set<string>()
  let bytes = 0
  for (const patch of patches) {
    const path = patch.relativePath
    const shown = editable.get(path)
    if (seen.has(path)) throw new DraftRejectedError('OUTSIDE_POLICY', `draft: path not editable: ${path}`)
    seen.add(path)
    if (patch.delete === true) {
      // Prompts are never deleted: the persona suffix is assembled from them. Skills are standalone instructions.
      if (shown === undefined || !PROPOSER_SKILL_FILE.test(path)) throw new DraftRejectedError('OUTSIDE_POLICY', `draft: only an editable skill can be deleted: ${path}`)
    } else if (shown === undefined) {
      const creatable = policy.skillSurface === true && PROPOSER_SKILL_FILE.test(path) && allowed(path)
        && options.existingPaths?.has(path) !== true
      if (!creatable) throw new DraftRejectedError('OUTSIDE_POLICY', `draft: path not editable: ${path}`)
    }
    const size = Buffer.byteLength(patch.content)
    bytes += size
    if (size > policy.budget.maxFileBytes || bytes > policy.budget.maxDiffBytes) throw new DraftRejectedError('BUDGET', 'draft: over byte budget')
    if (targets !== undefined && !targets.has(patch.audit.targetSignature)) {
      const simplifies = patch.audit.targetSignature === SIMPLIFY_TARGET
        && (patch.delete === true || shown !== undefined && size < Buffer.byteLength(shown.content))
      if (!simplifies) {
        throw new DraftRejectedError('AUDIT', `draft: targetSignature must name an editable failure group, or "${SIMPLIFY_TARGET}" for a deletion or shortening`)
      }
    }
  }
  return patches
}
