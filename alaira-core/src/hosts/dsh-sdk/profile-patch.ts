/**
 * How a harness profile revision reaches DeepSeek Harness (H2.5 i): as an ordinary Cordis patch that replaces the
 * `system-prompt` row's configuration, putting the profile's prompt files in the documented `personaSuffix` field.
 * The `sdk` profile's own `personaPrefix` is kept (the patch replaces the whole row config, so it is restated here and
 * a real-runtime test checks it still matches the profile DSH ships).
 *
 * A harness profile that opts into the skills surface (`skillSurface: true`) may also carry
 * `userland/skills/<name>/SKILL.md` files. Each becomes a DSH runtime skill (`ctx.skills.register`) through one
 * inserted plugin row. DSH skills are instruction text that the model loads with the `skill` tool: they cannot add a
 * tool, and every tool call still goes through the evaluated agent's fixed tool policy and audit.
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
const PROFILE_SKILLS_PLUGIN = fileURLToPath(new URL('../../../hosts-patches/profile-skills.mjs', import.meta.url))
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
const MAX_SKILLS_BYTES = 16 * 1024
const MAX_SKILLS = 8
// JSON can expand one prompt or skill byte to six. The remaining space covers the Cordis patch rows.
export const MAX_CANONICAL_PROFILE_BYTES = 6 * (MAX_SUFFIX_BYTES + MAX_SKILLS_BYTES) + 4096

export const isDshPromptArtifactPath = (path: string): boolean => PROMPT_FILE.test(path)

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SKILL_FILE = /^userland\/skills\/([a-z0-9]+(?:-[a-z0-9]+)*)\/SKILL\.md$/
export const isDshSkillArtifactPath = (path: string): boolean => SKILL_FILE.test(path)

/** One profile skill as DSH registers it: the SKILL.md frontmatter name and description, and the body. */
export interface ProfileSkill {
  readonly name: string
  readonly description: string
  readonly content: string
}

/** Which optional DSH surfaces a profile may carry beside prompts. Default: prompts only. */
export interface DshProfileSurface {
  readonly skills?: boolean
}

/**
 * Parse `userland/skills/<name>/SKILL.md`. The accepted format is a strict subset of DSH's own: a frontmatter block
 * with exactly `name` (equal to the directory) and a one-line `description`, then the markdown body. No other keys,
 * so a skill cannot declare tools, invocation changes or resources.
 */
export function parseDshSkillFile(path: string, bytes: Buffer | string): ProfileSkill {
  const bad = (why: string): never => { throw new Error(`profile-patch: ${path} ${why}`) }
  const dir = SKILL_FILE.exec(path)?.[1]
  if (dir === undefined) bad('is not userland/skills/<kebab-name>/SKILL.md')
  const text = (typeof bytes === 'string' ? bytes : bytes.toString('utf8')).replaceAll('\r\n', '\n')
  const match = /^---\nname: ([^\n]*)\ndescription: ([^\n]*)\n---\n?([\s\S]*)$/.exec(text)
  if (match === null) bad('needs frontmatter with exactly "name" and "description" lines')
  const [, name, description, body] = match as unknown as [string, string, string, string]
  if (!SKILL_NAME.test(name) || name.length > 64) bad('name must be kebab-case, at most 64 characters')
  if (name !== dir) bad(`name ${JSON.stringify(name)} must match its directory`)
  if (description.trim() !== description || description.length === 0 || description.length > 1024) {
    bad('description must be 1..1024 characters without surrounding spaces')
  }
  const content = body.replace(/^\n+/, '').trimEnd()
  if (content.length === 0) bad('has an empty body')
  return { name, description, content }
}

/** Why the DSH projection would not carry this artifact, or `undefined` when it does. Proposer and evaluator share it. */
export function dshArtifactRejection(path: string, bytes: Buffer | string | undefined, surface: DshProfileSurface = {}): string | undefined {
  if (isDshPromptArtifactPath(path)) return undefined
  if (path === HARNESS_COMPONENTS_PATH) {
    if (bytes === undefined) return undefined
    try { parseHarnessComponents(JSON.parse(typeof bytes === 'string' ? bytes : bytes.toString('utf8'))) } catch (error) { return (error as Error).message }
    return undefined
  }
  if (surface.skills === true && isDshSkillArtifactPath(path)) {
    if (bytes === undefined) return undefined
    try { parseDshSkillFile(path, bytes) } catch (error) { return (error as Error).message }
    return undefined
  }
  return surface.skills === true
    ? `profile-patch: DSH carries only prompts and userland/skills/<name>/SKILL.md, not ${path}`
    : `profile-patch: DSH carries only prompt artifacts (the skills surface is off), not ${path}`
}

/** Bounded skill fold: name order, at most 8 skills and 16 KiB of SKILL.md bytes. Errors surface at `finish`. */
export function collectProfileSkills(): { add(path: string, bytes: Buffer): void; finish(): readonly ProfileSkill[] } {
  const skills: ProfileSkill[] = []
  let size = 0, count = 0
  let failure: { path: string, message: string } | undefined
  return {
    add(path, bytes) {
      if (!isDshSkillArtifactPath(path)) return
      count++
      size += bytes.length
      if (size > MAX_SKILLS_BYTES || count > MAX_SKILLS) return
      try { skills.push(parseDshSkillFile(path, bytes)) } catch (error) {
        if (failure === undefined || path < failure.path) failure = { path, message: (error as Error).message }
      }
    },
    finish() {
      if (failure !== undefined) throw new Error(failure.message)
      if (count > MAX_SKILLS) throw new Error(`profile-patch: more than ${MAX_SKILLS} skills`)
      if (size > MAX_SKILLS_BYTES) throw new Error('profile-patch: skills exceed 16 KiB')
      return Object.freeze(skills.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    },
  }
}

function canonicalSkills(raw: unknown): readonly ProfileSkill[] {
  const bad = (why: string): never => { throw new Error('profile-patch: skills ' + why) }
  if (!Array.isArray(raw) || raw.length > MAX_SKILLS) bad(`must be a list of at most ${MAX_SKILLS}`)
  const out: ProfileSkill[] = []
  let size = 0
  for (const entry of raw as unknown[]) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) bad('entries must be objects')
    const { name, description, content, ...rest } = entry as Record<string, unknown>
    if (Object.keys(rest).length > 0 || typeof name !== 'string' || typeof description !== 'string' || typeof content !== 'string') {
      bad('entries need exactly name, description and content')
    }
    const skill = parseDshSkillFile(`userland/skills/${name as string}/SKILL.md`, `---\nname: ${name as string}\ndescription: ${description as string}\n---\n${content as string}`)
    if (skill.content !== content) bad('content must be trimmed')
    if (out.length > 0 && out.at(-1)!.name >= skill.name) bad('must be unique and sorted by name')
    size += Buffer.byteLength(content as string) + Buffer.byteLength(description as string) + (name as string).length
    out.push(skill)
  }
  if (size > MAX_SKILLS_BYTES) bad('exceed 16 KiB')
  return out
}

function skillRows(skills: readonly ProfileSkill[]): string[] {
  if (skills.length === 0) return []
  return ['- insert:', '    - id: alaira-profile-skills', `      name: ${JSON.stringify(PROFILE_SKILLS_PLUGIN)}`, '      inject: [skills]',
    '      config:', SKILLS_LINE_PREFIX + JSON.stringify(skills.map(({ name, description, content }) => ({ name, description, content })))]
}
const SKILLS_LINE_PREFIX = '        skills: '

/**
 * The skills a canonical profile patch registers (empty when it has none). Only the skills row is read and validated;
 * whether the rest of the text is canonical is `writeCanonicalProfilePatch`'s check.
 */
export function canonicalProfileSkills(text: string): readonly ProfileSkill[] {
  const line = text.split('\n').find(l => l.startsWith(SKILLS_LINE_PREFIX))
  return line === undefined ? [] : canonicalSkills(JSON.parse(line.slice(SKILLS_LINE_PREFIX.length)))
}

export interface ProfileArtifactRef {
  readonly path: string
}

/**
 * Persona suffix for a profile: its prompt files in path order, each under a heading naming the file.
 * Throws when a prompt contains `{{` (the field interpolates strictly) or the total exceeds 32 KiB.
 */
export function profilePersonaSuffix(root: string, artifacts: readonly ProfileArtifactRef[]): string {
  if (!isAbsolute(root)) throw new Error('profile-patch: root must be absolute')
  const projection = collectProfilePersonaSuffix()
  for (const { path } of artifacts) {
    if (isDshPromptArtifactPath(path)) projection.add(path, readFileSync(join(root, ...path.split('/'))))
  }
  return projection.finish()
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
export function profilePatchText(personaSuffix: string, raw: HarnessComponents = {}, skills: readonly ProfileSkill[] = []): string {
  return renderProfilePatch(personaSuffix, raw, false, skills)
}

function renderProfilePatch(personaSuffix: string, raw: HarnessComponents, legacyBoundary: boolean, rawSkills: readonly ProfileSkill[] = []): string {
  const components = parseHarnessComponents(raw)
  const key = componentsKey(components)
  const skills = canonicalSkills(rawSkills)
  // Narrowing tools to read/glob/grep removes the `skill` tool, so the model could never load a profile skill.
  if (skills.length > 0 && components.tools) throw new Error('profile-patch: profile skills need the skill tool; drop the tools component')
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
    ...skillRows(skills),
    '',
  ].join('\n')
}

/**
 * The whole DSH projection of a profile, folded exactly as the evaluator does: prompts, opted-in skills (with their
 * 8-skill and 16 KiB caps) and components, rendered by `profilePatchText`. `finish` throws when any of it is refused.
 * Without skills or components the text is the prompt-only patch, byte for byte.
 */
export function collectDshProfile(surface: DshProfileSurface = {}): { add(path: string, bytes: Buffer): void; finish(): string } {
  const prompts = collectProfilePersonaSuffix()
  const skills = collectProfileSkills()
  let components: HarnessComponents = {}
  let failure: { path: string, message: string } | undefined
  const fail = (path: string, message: string) => { if (failure === undefined || path < failure.path) failure = { path, message } }
  return {
    add(path, bytes) {
      if (path === HARNESS_COMPONENTS_PATH) {
        try { components = parseHarnessComponents(JSON.parse(bytes.toString('utf8'))) } catch (error) { fail(path, (error as Error).message) }
      } else if (surface.skills === true && isDshSkillArtifactPath(path)) skills.add(path, bytes)
      else if (isDshPromptArtifactPath(path)) prompts.add(path, bytes)
      else fail(path, surface.skills === true ? `profile-patch: DSH profile supports prompt and SKILL.md artifacts only, not ${path}`
        : `profile-patch: DSH profile supports prompt artifacts only (the skills surface is off), not ${path}`)
    },
    finish() {
      if (failure !== undefined) throw new Error(failure.message)
      return profilePatchText(prompts.finish(), components, skills.finish())
    },
  }
}

/** Why the evaluator would refuse to project this whole profile, or `undefined` when it would. Proposer and evaluator share it. */
export function dshProfileRejection(files: Iterable<readonly [string, Buffer | string]>, surface: DshProfileSurface = {}): string | undefined {
  const fold = collectDshProfile(surface)
  try {
    for (const [path, bytes] of files) fold.add(path, typeof bytes === 'string' ? Buffer.from(bytes) : bytes)
    fold.finish()
  } catch (error) { return (error as Error).message }
  return undefined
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
  // Skills ride on one JSON line; regenerating the text below proves nothing else was added.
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
  let skills: readonly ProfileSkill[] = []
  const skillLine = lines.find(l => l.startsWith(SKILLS_LINE_PREFIX))
  if (skillLine !== undefined) {
    try { skills = canonicalSkills(JSON.parse(skillLine.slice(SKILLS_LINE_PREFIX.length))) } catch { reject() }
  }
  const render = (legacy: boolean) => { try { return renderProfilePatch(suffix as string, components, legacy, skills) } catch { return undefined } }
  // Equality with the regenerated text proves the patch holds nothing but the prompt, closed-list components and skills.
  if (typeof suffix !== 'string' || suffix.includes('{{') || Buffer.byteLength(suffix) > MAX_SUFFIX_BYTES
    || (render(false) !== text && (!components.contextBoundary || render(true) !== text))) reject()
  const target = join(root, 'profile.cordis.patch.yml')
  await writeFile(target, text, { flag: 'wx', mode: 0o400, signal })
  return target
}
