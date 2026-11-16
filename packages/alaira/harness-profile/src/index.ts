/** Fixed harness profile surfaces and edit admission for declared userland. */
import { randomUUID } from 'node:crypto'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-tools'
import type { AuditActorId, AuditFact, AuditOperationId } from '@deepseek-ai/dsh-alaira-audit'
import { admitHarnessEdit } from './admit.ts'
import {
  buildPinnedKernelIntegritySpec,
  buildDefaultKernelIntegritySpec,
  resolveHarnessIntegrityRoot,
  verifyKernelIntegritySync,
} from './integrity.ts'
import { loadHarnessProfile } from './profile.ts'
import type { HarnessEditDecision, HarnessProfile } from './types.ts'

export type {
  CandidateChangedFile,
  CandidateDiffDecision,
  DiffBudget,
  HarnessEditDecision,
  HarnessProfile,
  KernelIntegritySpec,
  SurfaceManifest,
} from './types.ts'
export { DEFAULT_DIFF_BUDGET, parseDiffBudget } from './budget.ts'
export { admitCandidateDiffWith, admitHarnessEdit, FORBIDDEN_TOUCH_PREFIXES, isForbiddenHarnessTouch, type ContainedPathResolver } from './admit.ts'
export { admitCandidateDiff } from './worktree.ts'
export { assertRelativePosixPrefix, pathWithinSurface } from './posix-path.ts'
export {
  DEFAULT_KERNEL_INTEGRITY_PATHS,
  DEFAULT_KERNEL_INTEGRITY_DIGESTS,
  buildDefaultKernelIntegritySpec,
  buildPinnedKernelIntegritySpec,
  resolveHarnessIntegrityRoot,
  verifyKernelIntegrity,
  verifyKernelIntegritySync,
  sha256File,
  sha256Utf8,
} from './integrity.ts'
export { buildSurfaceManifest, computeManifestDigest } from './manifest.ts'
export { loadHarnessProfile, loadSurfaceManifest } from './profile.ts'

declare module '@deepseek-ai/cordis' { interface Context { alairaHarnessProfile: HarnessProfileAdmission } }

const evaluationActor = brandString<AuditActorId>('harness-evaluation')

/** Host-fixed editable surfaces; profile is inline config, never a model-chosen path. */
export class HarnessProfileAdmission extends Service {
  static Config = z.transform(
    z.object({
      version: z.const(1).required(),
      id: z.string().required(),
      surfaces: z.array(z.string()).required(),
      fixed: z.object({
        prompts: z.array(z.string()).required(),
        tools: z.array(z.string()).required(),
        guards: z.array(z.string()).required(),
      }).required(),
      integrity: z.union([z.const(undefined), z.object({
        files: z.array(z.object({
          path: z.string().required(),
          digest: z.string().pattern(/^[a-f0-9]{64}$/).required(),
        }).required()).required(),
      }).required()]),
      integrityRoot: z.string(),
    }),
    value => loadHarnessProfile(value),
    true,
  )
  private readonly profile: HarnessProfile

  constructor(ctx: Context, config: HarnessProfile) {
    super(ctx, 'alairaHarnessProfile')
    this.profile = config
    const hostIntegrityRoot = process.env.ALAIRA_KERNEL_INTEGRITY_ROOT ?? config.integrityRoot
    const integrityRoot = hostIntegrityRoot ?? resolveHarnessIntegrityRoot(process.cwd()) ?? process.cwd()
    const integrity = config.integrity ?? (hostIntegrityRoot
      ? buildPinnedKernelIntegritySpec(integrityRoot)
      : buildDefaultKernelIntegritySpec(integrityRoot))
    if (hostIntegrityRoot !== undefined && integrity === undefined) {
      throw new Error('kernel integrity specification unavailable for the configured root')
    }
    if (config.integrityRoot !== undefined && integrity === undefined) {
      throw new Error('kernel integrity specification unavailable for the configured root')
    }
    if (integrity) {
      verifyKernelIntegritySync(integrityRoot, integrity)
    }
    ctx.on('tools/pre-execute', (execution, next) => {
      return this.beforeTool(execution.arguments).then(() => next())
    })
  }

  /**
   * Deny a write or edit whose path is a harness surface outside the declaration.
   * Ordinary workspace paths are not harness edits and are left alone.
   */
  async beforeTool(args: unknown): Promise<void> {
    const paths = harnessEditPaths(args)
    if (paths.length === 0) return
    const decision = await this.admitEdit(paths)
    if (decision.decision === 'deny') throw new Error('Harness edit is outside the declared surfaces')
  }

  /** Loaded profile identity for policy correlation in audit facts. */
  get loaded(): HarnessProfile { return this.profile }

  /**
   * Admit or deny a batch of proposed relative edit paths against fixed surfaces.
   * @param paths Relative posix paths only; file contents are never recorded.
   */
  async admitEdit(paths: readonly string[]): Promise<HarnessEditDecision> {
    const decision = admitHarnessEdit(this.profile, paths)
    const audit = this.ctx.get('alairaAudit')
    if (audit) {
      const fact: AuditFact = {
        operation: brandString<AuditOperationId>(randomUUID()),
        actor: evaluationActor,
        origin: 'evaluation',
        action: 'harness-edit',
        policy: this.profile.id,
        phase: 'decision',
        result: decision.decision === 'allow' ? 'allow' : 'deny',
      }
      await audit.append(fact)
    }
    return decision
  }
}

export default HarnessProfileAdmission

const HARNESS_FIELDS = ['path', 'file_path', 'filePath'] as const

/** Relative harness path when an argument names userland or kernel. Other files are ignored. */
export function harnessEditPaths(args: unknown): string[] {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return []
  const record = args as Record<string, unknown>
  const paths: string[] = []
  for (const field of HARNESS_FIELDS) {
    const value = record[field]
    if (typeof value !== 'string') continue
    const relative = harnessRelative(value)
    if (relative) paths.push(relative)
  }
  return paths
}

function harnessRelative(value: string): string | undefined {
  const normalized = value.replaceAll('\\', '/')
  const marker = normalized.split('/').findIndex(segment => segment === 'userland' || segment === 'kernel')
  if (marker < 0) return undefined
  return normalized.split('/').slice(marker).join('/')
}
