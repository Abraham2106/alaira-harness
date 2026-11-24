import type { ProfileStore } from '../stores/profile-store.ts'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, mkdtemp, realpath, rename, rm, readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  AllowedContextParams,
  ModelHarnessProfile,
  ModelIdentity,
  UserlandArtifactRef,
} from './types.ts'
import { ProfileMismatchError } from './types.ts'

const SHA256 = /^[a-f0-9]{64}$/

function plainObject(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) {
    throw new Error(`${path}: expected plain object`)
  }
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`${path}.${key}: unsupported field`)
  return value as Record<string, unknown>
}

function label(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`${path}: expected bounded identifier`)
  }
  return value
}

function positiveInt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new Error(`${path}: expected positive safe integer`)
  return value
}

function assertUserlandRelative(pathValue: string, path: string): void {
  if (pathValue.includes('\\') || pathValue.includes(':') || pathValue.startsWith('/')) {
    throw new Error(`${path}: expected portable relative posix path`)
  }
  if (pathValue.split('/').some(segment => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`${path}: empty, dot and parent segments are not allowed`)
  }
  if (!pathValue.startsWith('userland/')) throw new Error(`${path}: expected path under userland/`)
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const record = value as Record<string, unknown>
  if (Object.getPrototypeOf(record) !== Object.prototype && Object.getPrototypeOf(record) !== null) return value
  const sorted: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(record).sort()) sorted[key] = canonicalValue(record[key])
  return sorted
}

function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalValue(value))
}

function parseIdentity(value: unknown): ModelIdentity {
  const root = plainObject(value, ['driverId', 'modelId', 'modelDigest'], 'profile.identity')
  const identity: ModelIdentity = {
    driverId: label(root.driverId, 'profile.identity.driverId'),
    modelId: label(root.modelId, 'profile.identity.modelId'),
  }
  if (root.modelDigest !== undefined) {
    const digest = label(root.modelDigest, 'profile.identity.modelDigest')
    if (!SHA256.test(digest)) throw new Error('profile.identity.modelDigest: expected sha256 hex')
    return { ...identity, modelDigest: digest }
  }
  return identity
}

function parseContext(value: unknown): AllowedContextParams {
  const root = plainObject(value, ['maxInputBytes', 'maxEstimatedInputTokens', 'maxOutputTokens'], 'profile.context')
  const context: AllowedContextParams = {}
  if (root.maxInputBytes !== undefined) Object.assign(context, { maxInputBytes: positiveInt(root.maxInputBytes, 'profile.context.maxInputBytes') })
  if (root.maxEstimatedInputTokens !== undefined) {
    Object.assign(context, { maxEstimatedInputTokens: positiveInt(root.maxEstimatedInputTokens, 'profile.context.maxEstimatedInputTokens') })
  }
  if (root.maxOutputTokens !== undefined) Object.assign(context, { maxOutputTokens: positiveInt(root.maxOutputTokens, 'profile.context.maxOutputTokens') })
  return context
}

function parseArtifacts(value: unknown): readonly UserlandArtifactRef[] {
  if (!Array.isArray(value) || value.length < 1) throw new Error('profile.artifacts: expected non-empty list')
  const paths = new Set<string>()
  return value.map((entry, index) => {
    const row = plainObject(entry, ['path', 'digest'], `profile.artifacts[${index}]`)
    const pathValue = label(row.path, `profile.artifacts[${index}].path`)
    assertUserlandRelative(pathValue, `profile.artifacts[${index}].path`)
    const key = pathValue.toLowerCase()
    if (paths.has(key)) throw new Error(`profile.artifacts[${index}].path: duplicate or case-aliased artifact`)
    paths.add(key)
    const digest = label(row.digest, `profile.artifacts[${index}].digest`)
    if (!SHA256.test(digest)) throw new Error(`profile.artifacts[${index}].digest: expected sha256 hex`)
    return { path: pathValue, digest }
  })
}

/** Canonical body used for profile digest (excludes the digest field). */
export function profilePayload(profile: Omit<ModelHarnessProfile, 'digest'>): Record<string, unknown> {
  return {
    version: profile.version,
    identity: profile.identity,
    revision: profile.revision,
    artifacts: profile.artifacts,
    context: profile.context,
  }
}

export function computeProfileDigest(profile: Omit<ModelHarnessProfile, 'digest'>): string {
  return createHash('sha256').update(stableStringify(profilePayload(profile)), 'utf8').digest('hex')
}

/** Parse profile JSON and attach canonical digest. */
export function parseModelHarnessProfile(value: unknown): ModelHarnessProfile {
  const root = plainObject(value, ['version', 'identity', 'revision', 'artifacts', 'context', 'digest'], 'profile')
  if (root.version !== 1) throw new Error('profile.version: unsupported version')
  const body = {
    version: 1 as const,
    identity: parseIdentity(root.identity),
    revision: positiveInt(root.revision, 'profile.revision'),
    artifacts: parseArtifacts(root.artifacts),
    context: parseContext(root.context),
  }
  const digest = computeProfileDigest(body)
  if (root.digest !== undefined) {
    const stored = label(root.digest, 'profile.digest')
    if (!SHA256.test(stored)) throw new Error('profile.digest: expected sha256 hex')
    if (stored !== digest) throw new Error('profile.digest: mismatch with canonical body')
  }
  return { ...body, digest }
}

export function identityKey(identity: ModelIdentity): string {
  return stableStringify({
    driverId: identity.driverId,
    modelId: identity.modelId,
    ...(identity.modelDigest === undefined ? {} : { modelDigest: identity.modelDigest }),
  })
}

export function identitiesEquivalent(left: ModelIdentity, right: ModelIdentity): boolean {
  return identityKey(left) === identityKey(right)
}

export async function sha256File(absolutePath: string): Promise<string> {
  const contents = await readFile(absolutePath)
  return createHash('sha256').update(contents).digest('hex')
}

/** Verify every declared artifact exists under workspaceRoot with the expected digest. */
export async function verifyUserlandArtifacts(
  profile: ModelHarnessProfile,
  workspaceRoot: string,
): Promise<void> {
  for (const artifact of profile.artifacts) {
    const resolved = join(workspaceRoot, ...artifact.path.split('/'))
    let actual: string
    try {
      actual = await sha256File(resolved)
    } catch {
      throw new ProfileMismatchError('missing-artifact', `Missing userland artifact ${artifact.path}`)
    }
    if (actual !== artifact.digest) {
      throw new ProfileMismatchError('altered-artifact', `Altered userland artifact ${artifact.path}`)
    }
  }
}

async function writeAtomically(path: string, contents: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

function parseIdentityIndex(value: unknown): IdentityIndex {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) {
    throw new Error('identity-index: expected plain object')
  }
  const index: IdentityIndex = {}
  for (const [key, digest] of Object.entries(value as Record<string, unknown>)) {
    if (typeof digest !== 'string' || !SHA256.test(digest)) throw new Error(`identity-index.${key}: expected sha256 hex`)
    index[key] = digest
  }
  return index
}

type IdentityIndex = Record<string, string>

/** Durable immutable store of model harness profiles keyed by digest and identity. */
export class ModelHarnessProfileStore implements ProfileStore {
  private constructor(
    readonly root: string,
    readonly workspaceRoot: string,
    private index: IdentityIndex,
  ) {}

  static async open(root: string, workspaceRoot: string): Promise<ModelHarnessProfileStore> {
    await mkdir(join(root, 'revisions'), { recursive: true })
    const indexPath = join(root, 'identity-index.json')
    let index: IdentityIndex = {}
    try {
      index = parseIdentityIndex(JSON.parse(await readFile(indexPath, 'utf8')) as unknown)
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error
    }
    return new ModelHarnessProfileStore(root, workspaceRoot, index)
  }

  private revisionPath(digest: string): string {
    if (!SHA256.test(digest)) throw new Error('profile digest: expected sha256 hex')
    return join(this.root, 'revisions', `${digest}.json`)
  }

  async get(digest: string): Promise<ModelHarnessProfile> {
    const contents = await readFile(this.revisionPath(digest), 'utf8')
    const profile = parseModelHarnessProfile(JSON.parse(contents))
    if (profile.digest !== digest) throw new ProfileMismatchError('invalid-pointer', 'Stored profile does not match its digest')
    return profile
  }

  /**
   * Archive exact artifact bytes and persist a revision before indexing its model identity.
   * @param value Profile JSON whose declared artifact digests must match the source bytes.
   * @param sourceRoot Explicit candidate source; absent uses this store's authoring workspace.
   * @returns Registered immutable revision, independent of subsequent authoring edits.
   */
  async register(value: unknown, sourceRoot: string = this.workspaceRoot): Promise<ModelHarnessProfile> {
    const profile = await this.archive(value, sourceRoot)
    const key = identityKey(profile.identity)
    if (this.index[key] !== profile.digest) {
      this.index = { ...this.index, [key]: profile.digest }
      await writeAtomically(join(this.root, 'identity-index.json'), `${JSON.stringify(this.index)}\n`)
    }
    return profile
  }

  /** Retain an evaluated candidate's exact bytes without changing identity resolution or activation. */
  async archive(value: unknown, sourceRoot: string = this.workspaceRoot): Promise<ModelHarnessProfile> {
    const profile = parseModelHarnessProfile(value)
    const root = await realpath(sourceRoot)
    const artifactDirectory = join(this.root, 'artifacts')
    await mkdir(artifactDirectory, { recursive: true, mode: 0o700 })
    for (const artifact of profile.artifacts) {
      const path = await realpath(join(root, ...artifact.path.split('/')))
      const contained = relative(root, path)
      if (isAbsolute(contained) || contained === '..' || contained.startsWith(`..${sep}`)) {
        throw new ProfileMismatchError('missing-artifact', `Artifact is outside its source workspace: ${artifact.path}`)
      }
      const bytes = await readFile(path)
      this.verifyBytes(artifact, bytes)
      try {
        await writeFile(join(artifactDirectory, artifact.digest), bytes, { flag: 'wx', mode: 0o600 })
      } catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
        await this.readArtifact(artifact)
      }
    }
    const path = this.revisionPath(profile.digest)
    try {
      await readFile(path, 'utf8')
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        await writeAtomically(path, `${JSON.stringify({ ...profilePayload(profile), digest: profile.digest })}\n`)
      } else throw error
    }
    return profile
  }

  /** Resolve by exact identity; unknown or ambiguous identities fail closed. */
  async resolve(identity: ModelIdentity): Promise<ModelHarnessProfile> {
    const candidates = await this.listByLooseIdentity(identity)
    if (candidates.length === 0) {
      throw new ProfileMismatchError('unknown-profile', 'No harness profile matches the exact model identity')
    }
    if (candidates.length > 1) {
      throw new ProfileMismatchError('ambiguous-identity', 'Multiple harness profiles match the model identity')
    }
    const profile = candidates[0]
    if (!profile) throw new ProfileMismatchError('unknown-profile', 'No harness profile matches the exact model identity')
    await this.verifyArchive(profile)
    return profile
  }

  async resolveByDigest(digest: string): Promise<ModelHarnessProfile> {
    let profile: ModelHarnessProfile
    try {
      profile = await this.get(digest)
    } catch (error) {
      if (error instanceof ProfileMismatchError) throw error
      throw new ProfileMismatchError('unknown-profile', 'Active profile digest is not available')
    }
    await this.verifyArchive(profile)
    return profile
  }

  /**
   * Materialize one archived revision for an operation and remove that owned snapshot afterward.
   * @param digest Exact archived profile revision.
   * @param parent Absolute host-owned directory for disposable snapshots.
   * @param body Operation borrowing the isolated root and verified profile; failures also trigger cleanup.
   * @returns The operation result after snapshot cleanup has completed.
   */
  async withSnapshot<T>(
    digest: string, parent: string,
    body: (root: string, profile: ModelHarnessProfile) => Promise<T>,
  ): Promise<T> {
    if (!isAbsolute(parent)) throw new Error('Profile snapshot parent must be absolute')
    const profile = await this.resolveByDigest(digest)
    await mkdir(parent, { recursive: true, mode: 0o700 })
    const root = await mkdtemp(join(parent, 'harness-'))
    try {
      for (const artifact of profile.artifacts) {
        const bytes = await this.readArtifact(artifact)
        const path = join(root, ...artifact.path.split('/'))
        await mkdir(dirname(path), { recursive: true, mode: 0o700 })
        await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
      }
      return await body(root, profile)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  private verifyBytes(artifact: UserlandArtifactRef, bytes: Buffer): void {
    if (createHash('sha256').update(bytes).digest('hex') !== artifact.digest) {
      throw new ProfileMismatchError('altered-artifact', `Altered userland artifact ${artifact.path}`)
    }
  }

  private async readArtifact(artifact: UserlandArtifactRef): Promise<Buffer> {
    let bytes: Buffer
    try {
      bytes = await readFile(join(this.root, 'artifacts', artifact.digest))
    } catch {
      throw new ProfileMismatchError('missing-artifact', `Archived artifact unavailable: ${artifact.path}; register its original bytes`)
    }
    this.verifyBytes(artifact, bytes)
    return bytes
  }

  private async verifyArchive(profile: ModelHarnessProfile): Promise<void> {
    for (const artifact of profile.artifacts) await this.readArtifact(artifact)
  }

  private async listByLooseIdentity(identity: ModelIdentity): Promise<ModelHarnessProfile[]> {
    if (identity.modelDigest !== undefined) {
      const direct = this.index[identityKey(identity)]
      return direct === undefined ? [] : [await this.get(direct)]
    }
    const matches: ModelHarnessProfile[] = []
    for (const [indexedKey, digest] of Object.entries(this.index)) {
      const parsed = JSON.parse(indexedKey) as ModelIdentity
      if (parsed.driverId === identity.driverId && parsed.modelId === identity.modelId) matches.push(await this.get(digest))
    }
    return matches
  }

  async listDigests(): Promise<string[]> {
    const names = await readdir(join(this.root, 'revisions'))
    return names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length))
  }
}
