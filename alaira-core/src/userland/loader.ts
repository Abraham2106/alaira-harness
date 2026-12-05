import { realpath } from 'node:fs/promises'
import { basename } from 'node:path'
import type { ModelHarnessProfile } from './types.ts'
import { readVerifiedUserlandArtifact } from './profile-store.ts'

/** Tool classes approved by the host ToolPolicy; skills may not exceed this set. */
export type ToolPolicyClasses = Readonly<Record<string, ToolEffect>>

export type ToolEffect = 'read-only' | 'workspace-write' | 'network' | 'process' | 'admin'

/** Minimal system-prompt registry surface used to mount verified prompt overlays. */
export interface SystemPromptOverlayRegistry {
  /** A throwing registration leaves no effect; a successful one returns its disposer. */
  section(entry: { readonly name: string; readonly order: number; readonly text: string }): () => void
}

/** Minimal skill catalog surface; full Cordis wiring may adapt this at integration time. */
export interface SkillOverlayRegistry {
  /** A throwing registration leaves no effect; a successful one returns its disposer. */
  publish(entry: {
    readonly name: string
    readonly description: string
    readonly digest: string
    readonly grantedTools: readonly string[]
  }): () => void
}

export type UserlandOverlayContext = {
  readonly systemPrompt?: SystemPromptOverlayRegistry
  readonly skills?: SkillOverlayRegistry
}

export type LoadedUserlandOverlay = {
  readonly sections: readonly { readonly name: string; readonly path: string; readonly digest: string }[]
  readonly skills: readonly {
    readonly name: string
    readonly description: string
    readonly path: string
    readonly digest: string
    readonly grantedTools: readonly string[]
  }[]
  readonly dispose: () => void
}

const PROMPT_PREFIX = 'userland/prompts/'
const SKILL_PREFIX = 'userland/skills/'

function parseSkillManifest(raw: unknown, path: string): {
  name: string
  description: string
  grantedTools: readonly string[]
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${path}: expected skill object`)
  const record = raw as Record<string, unknown>
  if (record.version !== 1) throw new Error(`${path}: unsupported skill version`)
  if (typeof record.name !== 'string' || record.name.length < 1) throw new Error(`${path}: missing skill name`)
  if (typeof record.description !== 'string') throw new Error(`${path}: missing skill description`)
  const granted = record.grantedTools ?? []
  if (!Array.isArray(granted) || granted.some(tool => typeof tool !== 'string')) {
    throw new Error(`${path}: grantedTools must be a string list`)
  }
  return { name: record.name, description: record.description, grantedTools: Object.freeze([...granted]) }
}

function assertToolsWithinPolicy(grantedTools: readonly string[], policy: ToolPolicyClasses, skillPath: string): void {
  for (const tool of grantedTools) {
    if (!Object.hasOwn(policy, tool)) {
      throw new Error(`${skillPath}: skill grants unapproved tool ${tool}`)
    }
  }
}

/**
 * Verify digest-bound artifacts and register prompt sections and skills on optional registries.
 * Skills never grant tools outside the supplied ToolPolicy class map.
 */
export async function loadUserlandOverlays(
  ctx: UserlandOverlayContext,
  profile: ModelHarnessProfile,
  workspaceRoot: string,
  policyClasses: ToolPolicyClasses,
): Promise<LoadedUserlandOverlay> {
  type PromptSection = LoadedUserlandOverlay['sections'][number]
  type SkillRow = LoadedUserlandOverlay['skills'][number]
  type Mount = { kind: 'prompt'; row: PromptSection; text: string | undefined } | { kind: 'skill'; row: SkillRow }
  const root = profile.artifacts.length === 0 ? workspaceRoot : await realpath(workspaceRoot)
  const sections: PromptSection[] = []
  const skills: SkillRow[] = []
  const mounts: Mount[] = []
  for (const artifact of profile.artifacts) {
    const bytes = await readVerifiedUserlandArtifact(root, artifact)
    if (artifact.path.startsWith(PROMPT_PREFIX)) {
      const row = Object.freeze({ name: `userland:${basename(artifact.path, '.txt')}`, path: artifact.path, digest: artifact.digest })
      sections.push(row)
      mounts.push({ kind: 'prompt', row, text: ctx.systemPrompt === undefined ? undefined : bytes.toString('utf8') })
    } else if (artifact.path.startsWith(SKILL_PREFIX) && artifact.path.endsWith('/skill.json')) {
      const manifest = parseSkillManifest(JSON.parse(bytes.toString('utf8')) as unknown, artifact.path)
      const row = Object.freeze({ ...manifest, path: artifact.path, digest: artifact.digest })
      skills.push(row)
      mounts.push({ kind: 'skill', row })
    }
  }
  for (const skill of skills) assertToolsWithinPolicy(skill.grantedTools, policyClasses, skill.path)

  const disposers: Array<() => void> = []
  const dispose = () => {
    const failures: unknown[] = []
    while (disposers.length > 0) {
      const release = disposers.pop()!
      try { release() } catch (error) { failures.push(error) }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Userland overlay disposal failed')
  }
  try {
    for (const mount of mounts) {
      if (mount.kind === 'prompt') {
        if (mount.text !== undefined && ctx.systemPrompt) {
          disposers.push(ctx.systemPrompt.section({ name: mount.row.name, order: 9_000, text: mount.text }))
        }
      } else if (ctx.skills) {
        const { name, description, digest, grantedTools } = mount.row
        disposers.push(ctx.skills.publish({ name, description, digest, grantedTools }))
      }
    }
  } catch (error) {
    try { dispose() } catch (cleanup) { throw new AggregateError([error, cleanup], 'Userland overlay admission and cleanup failed') }
    throw error
  }
  return { sections: Object.freeze(sections), skills: Object.freeze(skills), dispose }
}
