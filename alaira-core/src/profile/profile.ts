import { parseDiffBudget } from './budget.ts'
import { buildSurfaceManifest } from './manifest.ts'
import { assertRelativePosixPrefix } from './posix-path.ts'
import type { HarnessProfile, KernelIntegrityFile, KernelIntegritySpec, SurfaceManifest } from './types.ts'

function plainObject(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) {
    throw new Error(`${path}: expected plain object`)
  }
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`${path}.${key}: unsupported field`)
  return value as Record<string, unknown>
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length < 1) throw new Error(`${path}: expected non-empty string`)
  return value
}

function nameList(value: unknown, path: string): readonly string[] {
  if (!Array.isArray(value)) throw new Error(`${path}: expected array of names`)
  return value.map((entry, index) => nonEmptyString(entry, `${path}[${index}]`))
}

function parseIntegrity(value: unknown): KernelIntegritySpec | undefined {
  if (value === undefined) return undefined
  const root = plainObject(value, ['files'], 'profile.integrity')
  if (!Array.isArray(root.files) || root.files.length < 1) throw new Error('profile.integrity.files: expected non-empty list')
  const files: KernelIntegrityFile[] = []
  for (let index = 0; index < root.files.length; index++) {
    const entry = plainObject(root.files[index], ['path', 'digest'], `profile.integrity.files[${index}]`)
    const pathValue = nonEmptyString(entry.path, `profile.integrity.files[${index}].path`)
    assertRelativePosixPrefix(pathValue, `profile.integrity.files[${index}].path`)
    const digest = nonEmptyString(entry.digest, `profile.integrity.files[${index}].digest`)
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error(`profile.integrity.files[${index}].digest: expected sha256 hex`)
    files.push({ path: pathValue, digest })
  }
  return { files }
}

function parseSurfaces(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length < 1) throw new Error('profile.surfaces: expected non-empty list')
  const surfaces: string[] = []
  for (let index = 0; index < value.length; index++) {
    const prefix = nonEmptyString(value[index], `profile.surfaces[${index}]`)
    assertRelativePosixPrefix(prefix, `profile.surfaces[${index}]`)
    surfaces.push(prefix)
  }
  return surfaces
}

/** Parse profile version 1 from host-read JSON; invalid input throws without defaults.
 * @param value Untrusted profile object from the host.
 */
export function loadHarnessProfile(value: unknown): HarnessProfile {
  const root = plainObject(
    value,
    ['version', 'id', 'surfaces', 'fixed', 'budget', 'integrity', 'integrityRoot'],
    'profile',
  )
  if (root.version !== 1) throw new Error('profile.version: unsupported version')
  const fixedRoot = plainObject(root.fixed, ['prompts', 'tools', 'guards'], 'profile.fixed')
  const integrity = parseIntegrity(root.integrity)
  return {
    version: 1,
    id: nonEmptyString(root.id, 'profile.id'),
    surfaces: parseSurfaces(root.surfaces),
    fixed: {
      prompts: nameList(fixedRoot.prompts, 'profile.fixed.prompts'),
      tools: nameList(fixedRoot.tools, 'profile.fixed.tools'),
      guards: nameList(fixedRoot.guards, 'profile.fixed.guards'),
    },
    budget: parseDiffBudget(root.budget),
    ...(integrity ? { integrity } : {}),
    ...(root.integrityRoot !== undefined
      ? { integrityRoot: nonEmptyString(root.integrityRoot, 'profile.integrityRoot') }
      : {}),
  }
}

/** Load profile and attach canonical manifest digest. */
export function loadSurfaceManifest(value: unknown): SurfaceManifest {
  return buildSurfaceManifest(loadHarnessProfile(value))
}
