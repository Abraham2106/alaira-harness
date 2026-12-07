/**
 * How a harness profile revision reaches DeepSeek Harness (H2.5 i): as an ordinary Cordis patch that replaces the
 * `system-prompt` row's configuration, putting the profile's prompt files in the documented `personaSuffix` field.
 * The `sdk` profile's own `personaPrefix` is kept (the patch replaces the whole row config, so it is restated here and
 * a real-runtime test checks it still matches the profile DSH ships).
 */
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Declarative harness components a profile may carry beside its prompts, in `userland/harness/components.json`.
 * The list is closed: each component can only remove context or narrow the tool surface the model sees, never add a
 * plugin, a tool or an authority. The audit, the tool policy and the locked bridge are outside the profile.
 *   contextBoundary: drop context inherited from the workspace: instructions (AGENTS.md) and skills found on disk.
 *     The tool list is untouched (the `skill` tool and skills bundled with DSH stay); narrowing tools is `tools`.
 *   tools: the only model-visible tools, a non-empty subset of read/glob/grep.
 *   systemPrompt: keep the deployment persona and workspace tool guidance. The minimal prompt disables optional
 *     SDK contributors, including non-read tool plugins, so it requires an explicit read/glob/grep tool surface.
 */
export const HARNESS_COMPONENTS_PATH = 'userland/harness/components.json'
export interface HarnessComponents {
  readonly contextBoundary?: true
  readonly tools?: readonly string[]
  readonly systemPrompt?: 'minimal'
}
const TOOL_SURFACE = ['glob', 'grep', 'read']
const SDK_BUNDLED_SKILLS = fileURLToPath(new URL('../../../../packages/preset/agent-preset/skills', import.meta.url))
const TOOL_SURFACE_PLUGIN = fileURLToPath(new URL('../../../hosts-patches/tool-surface.mjs', import.meta.url))
// These SDK rows own their section registrations and have no separate switch for prompt guidance.
const MINIMAL_DISABLED_ROWS = [
  'deliverable-file-references',
  'file-reference-local',
  'tool-bash',
  'tool-goal',
  'tool-jobs',
  'tool-pwsh',
  'tool-web',
  'tool-workflow',
]

/** Parse and canonicalize components. For a round change, pass its validated base to check the effective tool surface. */
export function parseHarnessComponents(value: unknown, base: HarnessComponents = {}): HarnessComponents {
  const bad = (why: string): never => { throw new Error('profile-patch: harness components ' + why) }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) bad('must be an object')
  const input = value as Record<string, unknown>
  for (const key of Object.keys(input)) {
    if (key !== 'contextBoundary' && key !== 'tools' && key !== 'systemPrompt') bad('has unknown key ' + JSON.stringify(key))
  }
  const out: { contextBoundary?: true, tools?: string[], systemPrompt?: 'minimal' } = {}
  if (input.contextBoundary !== undefined) {
    if (input.contextBoundary !== true && input.contextBoundary !== false) bad('contextBoundary must be boolean')
    if (input.contextBoundary === true) out.contextBoundary = true
  }
  if (input.tools !== undefined) {
    const tools = input.tools
    if (!Array.isArray(tools) || tools.length === 0 || tools.some(t => typeof t !== 'string' || !TOOL_SURFACE.includes(t))
      || new Set(tools).size !== tools.length) bad('tools must be a non-empty subset of ' + TOOL_SURFACE.join('/'))
    out.tools = [...tools as string[]].sort()
  }
  if (input.systemPrompt !== undefined) {
    if (input.systemPrompt !== 'minimal') bad('systemPrompt must be "minimal"')
    if (!(out.tools ?? base.tools)) {
      bad('systemPrompt "minimal" disables non-read tool plugins and requires an explicit tools component (a subset of read/glob/grep)')
    }
    out.systemPrompt = 'minimal'
  }
  return out
}

const componentsKey = (c: HarnessComponents) => JSON.stringify({
  ...(c.contextBoundary ? { contextBoundary: true } : {}),
  ...(c.tools ? { tools: c.tools } : {}),
  ...(c.systemPrompt ? { systemPrompt: c.systemPrompt } : {}),
})

function componentRows(c: HarnessComponents, legacyBoundary = false): string[] {
  const rows: string[] = []
  if (c.contextBoundary) {
    rows.push('- id: agent-instructions', '  disabled: true')
    if (legacyBoundary) rows.push('- id: skill-filesystem', '  disabled: true')
    else rows.push('- id: skill-filesystem', '  config:', '    includeDefaultRoots: false',
      '    customSkillDirs:', '      - ' + JSON.stringify(SDK_BUNDLED_SKILLS))
  }
  if (c.tools) {
    rows.push('- insert:', '    - id: alaira-tool-surface', `      name: ${JSON.stringify(TOOL_SURFACE_PLUGIN)}`, '      inject: [tools]',
      '      config:', `        allow: ${JSON.stringify(c.tools)}`)
  }
  if (c.systemPrompt === 'minimal') {
    for (const id of MINIMAL_DISABLED_ROWS) rows.push(`- id: ${id}`, '  disabled: true')
  }
  return rows
}

/** `personaPrefix` that `@deepseek-ai/dsh-sdk-app` sets on the `system-prompt` row. */
export const SDK_PERSONA_PREFIX = 'You are a coding agent powered by the {{model}} model.'
const PROMPT_FILE = /^userland\/prompts\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(txt|md)$/
const MAX_SUFFIX_BYTES = 32 * 1024
// JSON can expand one suffix byte to six. The remaining space covers the Cordis patch rows.
export const MAX_CANONICAL_PROFILE_BYTES = 6 * MAX_SUFFIX_BYTES + 2048

export const isDshPromptArtifactPath = (path: string): boolean => PROMPT_FILE.test(path)

export interface ProfileArtifactRef {
  readonly path: string
}

/**
 * Persona suffix for a profile: its prompt files in path order, each under a heading naming the file.
 * Throws when a prompt contains `{{` (the field interpolates strictly) or the total exceeds 32 KiB.
 */
export function profilePersonaSuffix(root: string, artifacts: readonly ProfileArtifactRef[]): string {
  if (!isAbsolute(root)) throw new Error('profile-patch: root must be absolute')
  const sections = artifacts.map(artifact => artifact.path).filter(isDshPromptArtifactPath).sort().map((path) => {
    const text = readFileSync(join(root, ...path.split('/')), 'utf8')
    if (text.includes('{{')) throw new Error(`profile-patch: ${path} contains "{{", which the system prompt would interpolate`)
    return `<!-- ${path} -->\n${text.trimEnd()}`
  })
  const suffix = sections.join('\n\n')
  if (Buffer.byteLength(suffix) > MAX_SUFFIX_BYTES) throw new Error('profile-patch: prompts exceed 32 KiB')
  return suffix
}

/** Bounded prompt fold on verified archive bytes, preserving path order and rejecting truncated projections. */
export function collectProfilePersonaSuffix(): { add(path: string, bytes: Buffer): void; finish(): string } {
  const sections: { path: string; text: string }[] = []
  let size = 0, count = 0
  let interpolated: string | undefined
  return {
    add(path, bytes) {
      if (!isDshPromptArtifactPath(path)) return
      const content = bytes.toString('utf8')
      if (content.includes('{{') && (interpolated === undefined || path < interpolated)) interpolated = path
      const text = `<!-- ${path} -->\n${content.trimEnd()}`
      size += Buffer.byteLength(text) + (count++ === 0 ? 0 : 2)
      if (size <= MAX_SUFFIX_BYTES) sections.push({path,text})
    },
    finish() {
      if (interpolated !== undefined) throw new Error(`profile-patch: ${interpolated} contains "{{", which the system prompt would interpolate`)
      if (size > MAX_SUFFIX_BYTES) throw new Error('profile-patch: prompts exceed 32 KiB')
      return sections.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0).map(section=>section.text).join('\n\n')
    },
  }
}

/** Cordis patch text (YAML; scalars written as JSON strings, which YAML accepts). */
export function profilePatchText(personaSuffix: string, raw: HarnessComponents = {}): string {
  return renderProfilePatch(personaSuffix, raw, false)
}

function renderProfilePatch(personaSuffix: string, raw: HarnessComponents, legacyBoundary: boolean): string {
  const components = parseHarnessComponents(raw)
  const key = componentsKey(components)
  return [
    '# Generated by alaira-core: harness profile revision for one evaluation.',
    ...(key === '{}' ? [] : [`# components: ${key}`]),
    '- id: system-prompt',
    "  name: '@deepseek-ai/dsh-system-prompt'",
    '  config:',
    `    personaPrefix: ${JSON.stringify(SDK_PERSONA_PREFIX)}`,
    `    personaSuffix: ${JSON.stringify(personaSuffix)}`,
    ...(components.systemPrompt === 'minimal' ? ['    includeHarnessIdentity: false'] : []),
    ...componentRows(components, legacyBoundary),
    '',
  ].join('\n')
}

/** Write the patch for the profile materialized at `root`; returns the patch path. */
export async function writeProfilePatch(root: string, artifacts: readonly ProfileArtifactRef[], path: string): Promise<string> {
  if (!isAbsolute(path)) throw new Error('profile-patch: path must be absolute')
  await writeFile(path, profilePatchText(profilePersonaSuffix(root, artifacts)), { flag: 'wx', mode: 0o600 })
  return path
}

/** Materialize a canonical prompt-only patch from an immutable host value inside this evaluation's root. */
export async function writeCanonicalProfilePatch(root: string, text: string, signal: AbortSignal): Promise<string> {
  const reject = (): never => { throw new Error('dsh-sdk: isolated audit accepts only a canonical prompt profile') }
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_CANONICAL_PROFILE_BYTES) reject()
  const prefix = '    personaSuffix: ', header = '# components: '
  const lines = text.split('\n')
  const line = lines.find(l => l.startsWith(prefix))
  let suffix: unknown
  let components: HarnessComponents = {}
  if (line !== undefined) {
    try { suffix = JSON.parse(line.slice(prefix.length)) } catch { /* Not a canonical prompt. */ }
  }
  if (lines[1]?.startsWith(header)) {
    try { components = parseHarnessComponents(JSON.parse(lines[1].slice(header.length))) } catch { reject() }
  }
  // Equality with the regenerated text proves the patch holds nothing but the prompt and closed-list components.
  if (typeof suffix !== 'string' || suffix.includes('{{') || Buffer.byteLength(suffix) > MAX_SUFFIX_BYTES
    || (renderProfilePatch(suffix, components, false) !== text &&
      (!components.contextBoundary || renderProfilePatch(suffix, components, true) !== text))) reject()
  const target = join(root, 'profile.cordis.patch.yml')
  await writeFile(target, text, { flag: 'wx', mode: 0o400, signal })
  return target
}
