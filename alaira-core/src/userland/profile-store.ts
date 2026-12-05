import type { ProfileStore } from '../stores/profile-store.ts'
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { link, lstat, open, readFile, writeFile, mkdir, mkdtemp, realpath, rm, readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type {
  AllowedContextParams,
  ModelHarnessProfile,
  ModelIdentity,
  UserlandArtifactRef,
} from './types.ts'
import { ProfileMismatchError } from './types.ts'

const SHA256 = /^[a-f0-9]{64}$/
const PROJECTION_WIDTH = 4
const SMALL_ARCHIVE_BYTES = 64 * 1024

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

/**
 * Return the bytes verified for one userland file, without reopening it after verification.
 * @param root Resolved, host-owned workspace root.
 * @param artifact Exact relative artifact path and digest.
 * @returns The verified bytes, with no shared archive mutation.
 */
export async function readVerifiedUserlandArtifact(root: string, artifact: UserlandArtifactRef): Promise<Buffer> {
  let path: string
  try {
    path = await realpath(join(root, ...artifact.path.split('/')))
  } catch {
    throw new ProfileMismatchError('missing-artifact', `Missing userland artifact ${artifact.path}`)
  }
  const contained = relative(root, path)
  if (isAbsolute(contained) || contained === '..' || contained.startsWith(`..${sep}`)) {
    throw new ProfileMismatchError('missing-artifact', `Artifact is outside its source workspace: ${artifact.path}`)
  }
  let bytes: Buffer
  try { bytes = await readFile(path) }
  catch { throw new ProfileMismatchError('missing-artifact', `Missing userland artifact ${artifact.path}`) }
  verifyArtifactBytes(artifact, bytes)
  return bytes
}

function verifyArtifactBytes(artifact: UserlandArtifactRef, bytes: Buffer): void {
  if (createHash('sha256').update(bytes).digest('hex') !== artifact.digest) {
    throw new ProfileMismatchError('altered-artifact', `Altered userland artifact ${artifact.path}`)
  }
}

/** Verify every declared artifact exists under workspaceRoot with the expected digest. */
export async function verifyUserlandArtifacts(profile: ModelHarnessProfile, workspaceRoot: string): Promise<void> {
  if (profile.artifacts.length === 0) return
  const root = await realpath(workspaceRoot)
  for (const artifact of profile.artifacts) await readVerifiedUserlandArtifact(root, artifact)
}

type IdentityIndex = Record<string, string>

function parseIdentityIndex(value: unknown): IdentityIndex {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) {
    throw new Error('identity-index: expected plain object')
  }
  const index: IdentityIndex = Object.create(null) as IdentityIndex
  for (const [key, digest] of Object.entries(value as Record<string, unknown>)) {
    const identity = parseIdentity(JSON.parse(key))
    if (key !== identityKey(identity) || typeof digest !== 'string' || !SHA256.test(digest)) {
      throw new Error('identity-index: expected a canonical identity and sha256 digest')
    }
    index[key] = digest
  }
  return index
}

function parseIdentityIndexFile(read: () => string): IdentityIndex {
  try { return parseIdentityIndex(JSON.parse(read())) }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return Object.create(null) as IdentityIndex
    throw error
  }
}

function writeIdentityIndex(path: string, index: IdentityIndex): void {
  const temporary = `${path}.${randomUUID()}.tmp`
  const fd = openSync(temporary, 'wx', 0o600)
  try {
    try { writeFileSync(fd, `${JSON.stringify(index)}\n`) } finally { closeSync(fd) }
    renameSync(temporary, path)
  } finally { rmSync(temporary, { force: true }) }
}

async function registerIdentity(root: string, key: string, digest: string): Promise<void> {
  const coordinationPath = join(root, 'identity-index.lock.sqlite')
  const indexPath = join(root, 'identity-index.json')
  try {
    const file = await open(coordinationPath, 'wx', 0o600)
    await file.close()
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
    if (!await existingArchiveFile(coordinationPath)) throw error
  }
  const db = new DatabaseSync(coordinationPath)
  try {
    db.exec('PRAGMA busy_timeout=1000; BEGIN IMMEDIATE')
    if (db.prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
      throw new Error('identity-index: coordination database must not contain application tables')
    }
    const index = parseIdentityIndexFile(() => readFileSync(indexPath, 'utf8'))
    if (index[key] !== digest) {
      index[key] = digest
      writeIdentityIndex(indexPath, index)
    }
  } finally {
    // This database only supplies the process-wide writer reservation; close releases it.
    db.close()
  }
}

async function existingArchiveFile(path: string): Promise<boolean> {
  try {
    const entry = await lstat(path)
    if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('Archive destination must be a regular file')
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false
    throw error
  }
}

async function publishImmutable(path: string, bytes: Buffer, verifyExisting: () => Promise<unknown>): Promise<void> {
  if (await existingArchiveFile(path)) {
    await verifyExisting()
    return
  }
  const temporary = `${path}.${randomUUID()}.pending`
  const file = await open(temporary, 'wx', 0o600)
  try {
    try { await file.writeFile(bytes) } finally { await file.close() }
    // A competing writer can publish the same address, but no reader can encounter our partial bytes.
    try { await link(temporary, path) } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
      if (!await existingArchiveFile(path)) throw error
      await verifyExisting()
    }
  } finally {
    await rm(temporary, { force: true })
  }
}

/** Durable immutable store of model harness profiles keyed by digest and identity. */
export class ModelHarnessProfileStore implements ProfileStore {
  #lastSyncedDigest: string | undefined
  private constructor(
    readonly root: string,
    readonly workspaceRoot: string,
  ) {}

  static async open(root: string, workspaceRoot: string): Promise<ModelHarnessProfileStore> {
    await mkdir(join(root, 'revisions'), { recursive: true })
    const store = new ModelHarnessProfileStore(root, workspaceRoot)
    await store.readIdentityIndex()
    return store
  }

  private async readIdentityIndex(): Promise<IdentityIndex> {
    try { return parseIdentityIndex(JSON.parse(await readFile(join(this.root, 'identity-index.json'), 'utf8'))) }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return Object.create(null) as IdentityIndex
      throw error
    }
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
    if ((await this.readIdentityIndex())[key] !== profile.digest) await registerIdentity(this.root, key, profile.digest)
    return profile
  }

  /** Retain an evaluated candidate's exact bytes without changing identity resolution or activation. */
  async archive(value: unknown, sourceRoot: string = this.workspaceRoot): Promise<ModelHarnessProfile> {
    return (await this.archiveWithProjection(value, sourceRoot, undefined)).profile
  }

  /** Fold only verified artifact bytes, in profile order, without rereading the candidate after archiving.
   * The host reducer must keep its intermediate projection private until the revision is published.
   */
  async archiveWithProjection<T>(
    value: unknown, sourceRoot: string, projection: T,
    reduce?: (accumulator: T, artifact: UserlandArtifactRef, bytes: Buffer) => T,
  ): Promise<{ profile: ModelHarnessProfile; projection: T }> {
    const profile = parseModelHarnessProfile(value)
    // A reducer may retain the references it sees, but cannot rewrite the already-digested manifest.
    if (reduce !== undefined) for (const artifact of profile.artifacts) Object.freeze(artifact)
    const root = await realpath(sourceRoot)
    const artifactDirectory = join(this.root, 'artifacts')
    await mkdir(artifactDirectory, { recursive: true, mode: 0o700 })
    const publishArtifact = async (artifact: UserlandArtifactRef) => {
      const bytes = await readVerifiedUserlandArtifact(root, artifact)
      await publishImmutable(join(artifactDirectory, artifact.digest), bytes, () => this.readArtifact(artifact))
      return reduce === undefined ? undefined : { artifact, bytes }
    }
    // Bound simultaneous file buffers and drain each batch before publishing (or rejecting) the revision.
    const archiveWidth = 4
    for (let index = 0; index < profile.artifacts.length; index += archiveWidth) {
      const outcomes = await Promise.allSettled(profile.artifacts.slice(index, index + archiveWidth).map(publishArtifact))
      const failed = outcomes.find(outcome => outcome.status === 'rejected')
      if (failed?.status === 'rejected') throw failed.reason
      if (reduce !== undefined) for (const outcome of outcomes) {
        if (outcome.status === 'fulfilled' && outcome.value !== undefined) {
          projection = reduce(projection, outcome.value.artifact, outcome.value.bytes)
        }
      }
    }
    const path = this.revisionPath(profile.digest)
    await publishImmutable(path, Buffer.from(`${JSON.stringify({ ...profilePayload(profile), digest: profile.digest })}\n`),
      () => this.get(profile.digest))
    return { profile, projection }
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
    const profile = await this.archivedRevision(digest)
    await this.verifyArchive(profile)
    return profile
  }

  /**
   * Confirm an archive before publishing a durable reference. On hosts with POSIX directory sync, flush both
   * data and names. The cached barrier applies only to the last verified immutable revision; each caller still
   * revalidates bytes. Owners must not replace names outside the immutable archive protocol.
   */
  async resolveForPublication(digest: string): Promise<ModelHarnessProfile> {
    if (process.platform === 'win32' || this.#lastSyncedDigest === digest) return this.resolveByDigest(digest)
    const file = await open(this.revisionPath(digest), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    let profile: ModelHarnessProfile
    try {
      if (!(await file.stat()).isFile()) throw new ProfileMismatchError('invalid-pointer', 'Archived revision is not a regular file')
      profile = parseModelHarnessProfile(JSON.parse(await file.readFile('utf8')))
      if (profile.digest !== digest) throw new ProfileMismatchError('invalid-pointer', 'Stored profile does not match its digest')
      await file.sync()
    } finally { await file.close() }
    await this.verifyArchive(profile,true)
    for (const path of [join(this.root,'artifacts'), join(this.root,'revisions'), this.root]) {
      const directory = await open(path,'r')
      try { await directory.sync() } finally { await directory.close() }
    }
    this.#lastSyncedDigest = digest
    return profile
  }

  private async archivedRevision(digest: string): Promise<ModelHarnessProfile> {
    try {
      return await this.get(digest)
    } catch (error) {
      if (error instanceof ProfileMismatchError) throw error
      throw new ProfileMismatchError('unknown-profile', 'Active profile digest is not available')
    }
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
    const profile = await this.archivedRevision(digest)
    await mkdir(parent, { recursive: true, mode: 0o700 })
    const root = await mkdtemp(join(parent, 'harness-'))
    try {
      const directories = new Set([root])
      for (const artifact of profile.artifacts) {
        // Materialize exactly the bytes verified by the digest check, with no preliminary reread.
        const bytes = await this.readArtifact(artifact)
        const path = join(root, ...artifact.path.split('/'))
        const directory = dirname(path)
        if (!directories.has(directory)) {
          await mkdir(directory, { recursive: true, mode: 0o700 })
          directories.add(directory)
        }
        await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
      }
      return await body(root, profile)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  /** Fold every verified artifact without materializing a writable snapshot. The host reducer must keep
   * its intermediate value private until this promise resolves, including when its projection is full.
   */
  async reduceVerifiedArtifacts<T>(
    digest: string, initial: T, reduce: (accumulator: T, artifact: UserlandArtifactRef, bytes: Buffer) => T,
  ): Promise<T> {
    const profile = await this.archivedRevision(digest)
    let result = initial
    for (let offset = 0; offset < profile.artifacts.length; offset += PROJECTION_WIDTH) {
      const batch = profile.artifacts.slice(offset, offset + PROJECTION_WIDTH)
      if (batch.length === 1) {
        const artifact = batch[0]!
        result = reduce(result, artifact, await this.readArtifact(artifact))
        continue
      }
      const opened = await Promise.allSettled(batch.map(artifact => this.openArtifact(artifact)))
      let failed = false
      try {
        // Start only bounded reads together. Keep at most one full-size large body at a time.
        // Drain all scheduled reads before delivering the first error, in the manifest's order.
        const small = await Promise.allSettled(opened.map((entry, index) =>
          entry.status === 'fulfilled' && entry.value.size <= SMALL_ARCHIVE_BYTES
            ? this.readOpenedArtifact(batch[index]!, entry.value, true) : undefined))
        for (const [i, artifact] of batch.entries()) {
          const entry = opened[i]!, read = small[i]!
          if (entry.status === 'rejected') throw entry.reason
          if (read.status === 'rejected') throw read.reason
          const bytes = read.value ?? await this.readOpenedArtifact(artifact, entry.value)
          result = reduce(result, artifact, bytes)
        }
      } catch (error) {
        failed = true
        throw error
      } finally {
        const closed = await Promise.allSettled(opened.map(entry =>
          entry.status === 'fulfilled' ? entry.value.file.close() : undefined))
        // A close error cannot replace a previously observed read or reducer error.
        if (!failed) for (const outcome of closed) if (outcome.status === 'rejected') throw outcome.reason
      }
    }
    return result
  }

  private missingArtifact(artifact: UserlandArtifactRef): ProfileMismatchError {
    return new ProfileMismatchError('missing-artifact', `Archived artifact unavailable: ${artifact.path}; register its original bytes`)
  }

  private async openArtifact(artifact: UserlandArtifactRef) {
    const path = join(this.root, 'artifacts', artifact.digest)
    try {
      // O_NOFOLLOW is not available on every platform; do not consume a known link on those hosts.
      if (!constants.O_NOFOLLOW && (await lstat(path)).isSymbolicLink()) throw this.missingArtifact(artifact)
      const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const stat = await file.stat()
        if (!stat.isFile()) throw this.missingArtifact(artifact)
        return { file, size: stat.size }
      } catch (error) {
        await file.close()
        throw error
      }
    } catch { throw this.missingArtifact(artifact) }
  }

  private async readArtifact(artifact: UserlandArtifactRef): Promise<Buffer> {
    const opened = await this.openArtifact(artifact)
    try { return await this.readOpenedArtifact(artifact, opened) } finally { await opened.file.close() }
  }

  private async readOpenedArtifact(
    artifact: UserlandArtifactRef, { file, size }: Awaited<ReturnType<ModelHarnessProfileStore['openArtifact']>>, bounded = false,
  ): Promise<Buffer> {
    let bytes: Buffer
    try {
      if (!bounded) bytes = await file.readFile()
      else {
        const buffer = Buffer.allocUnsafe(size + 1)
        let used = 0
        while (used < buffer.length) {
          const { bytesRead } = await file.read(buffer, used, buffer.length - used, null)
          if (bytesRead === 0) break
          used += bytesRead
        }
        bytes = buffer.subarray(0, used)
      }
    } catch { throw this.missingArtifact(artifact) }
    if (bounded && bytes.byteLength !== size) {
      throw new ProfileMismatchError('altered-artifact', `Altered userland artifact ${artifact.path}`)
    }
    verifyArtifactBytes(artifact, bytes)
    return bytes
  }

  /** A verify-only path does not retain large artifact bodies in memory. */
  private async verifyArchivedDigest(artifact: UserlandArtifactRef, sync: boolean): Promise<void> {
    const { file, size } = await this.openArtifact(artifact)
    try {
      const chunkSize = 64 * 1024
      const sha = createHash('sha256')
      try {
        // A growing file must not grow this buffer; finish hashing any additional bytes.
        const buffer = Buffer.allocUnsafe(size > 0 && size < chunkSize ? size + 1 : chunkSize)
        for (;;) {
          const {bytesRead} = await file.read(buffer,0,buffer.length,null)
          if (bytesRead === 0) break
          sha.update(buffer.subarray(0,bytesRead))
        }
      } catch { throw this.missingArtifact(artifact) }
      if (sha.digest('hex') !== artifact.digest) {
        throw new ProfileMismatchError('altered-artifact', `Altered userland artifact ${artifact.path}`)
      }
      if (sync) await file.sync()
    } finally { await file.close() }
  }

  private async verifyArchive(profile: ModelHarnessProfile, sync = false): Promise<void> {
    const width = 4
    for (let i = 0; i < profile.artifacts.length; i += width) {
      const results = await Promise.allSettled(profile.artifacts.slice(i,i+width).map(artifact=>this.verifyArchivedDigest(artifact,sync)))
      // Drain each owned read and report the first failure in archive order, not timing order.
      for (const result of results) if (result.status === 'rejected') throw result.reason
    }
  }

  private async listByLooseIdentity(identity: ModelIdentity): Promise<ModelHarnessProfile[]> {
    const index = await this.readIdentityIndex()
    const load = async (key: string, digest: string): Promise<ModelHarnessProfile> => {
      const profile = await this.get(digest)
      if (identityKey(profile.identity) !== key) {
        throw new ProfileMismatchError('invalid-pointer', 'Identity index references an archive of another model')
      }
      return profile
    }
    if (identity.modelDigest !== undefined) {
      const key = identityKey(identity)
      const direct = index[key]
      return direct === undefined ? [] : [await load(key, direct)]
    }
    const matches: ModelHarnessProfile[] = []
    for (const [indexedKey, digest] of Object.entries(index)) {
      const parsed = parseIdentity(JSON.parse(indexedKey))
      if (parsed.driverId === identity.driverId && parsed.modelId === identity.modelId) matches.push(await load(indexedKey, digest))
    }
    return matches
  }

  async listDigests(): Promise<string[]> {
    const names = await readdir(join(this.root, 'revisions'))
    return names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length))
  }
}
