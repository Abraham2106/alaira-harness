import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ModelHarnessProfile } from './types.ts'
import { verifyUserlandArtifacts } from './profile-store.ts'

/** Tool classes approved by the host ToolPolicy; skills may not exceed this set. */
export type ToolPolicyClasses = Readonly<Record<string, ToolEffect>>

export type ToolEffect = 'read-only' | 'workspace-write' | 'network' | 'process' | 'admin'

/** Minimal system-prompt registry surface used to mount verified prompt overlays. */
export interface SystemPromptOverlayRegistry {
  section(entry: { readonly name: string; readonly order: number; readonly text: string }): () => void
}

/** Minimal skill catalog surface; full Cordis wiring may adapt this at integration time. */
export interface SkillOverlayRegistry {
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
  return { name: record.name, description: record.description, grantedTools: granted }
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
  await verifyUserlandArtifacts(profile, workspaceRoot)
  type PromptSection = LoadedUserlandOverlay['sections'][number]
  type SkillRow = LoadedUserlandOverlay['skills'][number]
  const sections: PromptSection[] = []
  const skills: SkillRow[] = []
  const disposers: Array<() => void> = []

  for (const artifact of profile.artifacts) {
    if (artifact.path.startsWith(PROMPT_PREFIX)) {
      const absolute = join(workspaceRoot, ...artifact.path.split('/'))
      const text = await readFile(absolute, 'utf8')
      const name = `userland:${basename(artifact.path, '.txt')}`
      sections.push({ name, path: artifact.path, digest: artifact.digest })
      if (ctx.systemPrompt) {
        disposers.push(ctx.systemPrompt.section({ name, order: 9_000, text }))
      }
      continue
    }

    if (artifact.path.startsWith(SKILL_PREFIX) && artifact.path.endsWith('/skill.json')) {
      const absolute = join(workspaceRoot, ...artifact.path.split('/'))
      const manifest = parseSkillManifest(JSON.parse(await readFile(absolute, 'utf8')) as unknown, artifact.path)
      assertToolsWithinPolicy(manifest.grantedTools, policyClasses, artifact.path)
      skills.push({
        name: manifest.name,
        description: manifest.description,
        path: artifact.path,
        digest: artifact.digest,
        grantedTools: manifest.grantedTools,
      })
      if (ctx.skills) {
        disposers.push(ctx.skills.publish({
          name: manifest.name,
          description: manifest.description,
          digest: artifact.digest,
          grantedTools: manifest.grantedTools,
        }))
      }
    }
  }

  return {
    sections,
    skills,
    dispose: () => { for (const dispose of disposers) dispose() },
  }
}
