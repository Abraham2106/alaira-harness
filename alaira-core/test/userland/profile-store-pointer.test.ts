/** Durable model harness profiles and reversible active pointer; no Cordis or GPU. */
import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished } from '../harness.ts'
import { ActiveHarnessPointer, ModelHarnessProfileStore, computeProfileDigest, pointerPath } from '../../src/userland/index.ts'
import { identityKey } from '../../src/userland/profile-store.ts'
import { ProfileMismatchError } from '../../src/userland/types.ts'

function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

async function workspaceRoot() {
  const prefix = join(tmpdir(), 'alaira-userland-')
  const root = await mkdtemp(prefix)
  onTestFinished(async () => {
    if (!root.startsWith(prefix)) throw new Error('Refusing cleanup outside owned fixture')
    await rm(root, { recursive: true, force: true })
  })
  return root
}

async function writeArtifact(root: string, relativePath: string, body: string): Promise<{ path: string; digest: string }> {
  await mkdir(join(root, ...relativePath.split('/').slice(0, -1)), { recursive: true })
  await writeFile(join(root, ...relativePath.split('/')), body, 'utf8')
  return { path: relativePath, digest: sha256Utf8(body) }
}

it('resolves exact model identity and fails closed on altered artifact or ambiguous identity', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'profile-store')
  const store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const identity = { driverId: 'driver-a', modelId: 'model-a' } as const
  const artifact = await writeArtifact(workspace, 'userland/prompts/system.txt', 'overlay prompt v1\n')
  const profileBody = {
    version: 1 as const,
    identity,
    revision: 1,
    artifacts: [artifact],
    context: { maxOutputTokens: 4096 },
  }
  const profile = await store.register({ ...profileBody, digest: computeProfileDigest(profileBody) })
  await expect(store.resolve(identity)).resolves.toMatchObject({ digest: profile.digest })
  await expect(store.resolve({ driverId: 'driver-a', modelId: 'other' })).rejects.toMatchObject({
    code: 'profile-mismatch',
    reason: 'unknown-profile',
  } satisfies Partial<ProfileMismatchError>)
  const digestIdentity = {
    version: 1 as const,
    identity: { driverId: 'driver-a', modelId: 'model-a', modelDigest: 'a'.repeat(64) },
    revision: 1,
    artifacts: [artifact],
    context: {},
  }
  const pinned = await store.register({ ...digestIdentity, digest: computeProfileDigest(digestIdentity) })
  await expect(store.resolve({ driverId: 'driver-a', modelId: 'model-a' })).rejects.toMatchObject({
    code: 'profile-mismatch',
    reason: 'ambiguous-identity',
  })
  await writeFile(join(workspace, 'userland', 'prompts', 'system.txt'), 'authoring edit\n', 'utf8')
  await expect(store.resolve({ ...identity, modelDigest: 'a'.repeat(64) })).resolves.toMatchObject({ digest: pinned.digest })
  await writeFile(join(storeRoot, 'artifacts', artifact.digest), 'tampered\n', 'utf8')
  await expect(store.resolve({ ...identity, modelDigest: 'a'.repeat(64) })).rejects.toMatchObject({
    code: 'profile-mismatch',
    reason: 'altered-artifact',
  })
})

it('archives rejected candidate bytes across restart without changing identity resolution', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'profile-store')
  let store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const identity = { driverId: 'local', modelId: 'fixed' }
  const path = 'userland/prompts/base.txt'
  const base = await store.register({ version: 1, identity, revision: 1, artifacts: [await writeArtifact(workspace, path, 'base\n')], context: {} })
  const candidate = await store.archive({ version: 1, identity, revision: 2, artifacts: [await writeArtifact(workspace, path, 'rejected candidate\n')], context: {} })
  await writeArtifact(workspace, path, 'later authoring edit\n')
  store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  expect((await store.resolve(identity)).digest).toBe(base.digest)
  await store.withSnapshot(candidate.digest, join(workspace, 'snapshots'), async (root) => {
    expect(await readFile(join(root, path), 'utf8')).toBe('rejected candidate\n')
  })
})

it('retains same-path revisions across restart and restores their exact bytes without touching authoring files', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'profile-store')
  let store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const identity = { driverId: 'local', modelId: 'fixed' }
  const relative = 'userland/prompts/base.txt'
  const first = await writeArtifact(workspace, relative, 'first revision\n')
  const profileA = await store.register({ version: 1, identity, revision: 1, artifacts: [first], context: {} })
  const second = await writeArtifact(workspace, relative, 'second revision\n')
  const profileB = await store.register({ version: 1, identity, revision: 2, artifacts: [second], context: {} })
  const pointerFile = pointerPath(storeRoot, identityKey(identity))
  let pointer = await ActiveHarnessPointer.open(pointerFile, store)
  await pointer.activate(profileA.digest)
  await pointer.activate(profileB.digest)
  await writeArtifact(workspace, relative, 'unsaved user work\n')
  store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  pointer = await ActiveHarnessPointer.open(pointerFile, store)
  await pointer.revert()
  const parent = join(workspace, 'snapshots')
  let temporaryRoot = ''
  await store.withSnapshot(pointer.active!.profileDigest, parent, async (root, profile) => {
    temporaryRoot = root
    expect(profile.digest).toBe(profileA.digest)
    expect(await readFile(join(root, relative), 'utf8')).toBe('first revision\n')
    await writeFile(join(root, relative), 'candidate only\n', 'utf8')
  })
  await expect(access(temporaryRoot)).rejects.toThrow()
  await store.withSnapshot(profileA.digest, parent, async (root) => {
    expect(await readFile(join(root, relative), 'utf8')).toBe('first revision\n')
  })
  expect(await readFile(join(workspace, relative), 'utf8')).toBe('unsaved user work\n')
})

it('registers candidates from an explicit isolated source and cleans snapshots on failure', async () => {
  const workspace = await workspaceRoot()
  const candidateRoot = await workspaceRoot()
  const store = await ModelHarnessProfileStore.open(join(workspace, 'store'), workspace)
  const artifact = await writeArtifact(candidateRoot, 'userland/prompts/candidate.txt', 'candidate\n')
  const profile = await store.register({
    version: 1, identity: { driverId: 'local', modelId: 'fixed' }, revision: 1, artifacts: [artifact], context: {},
  }, candidateRoot)
  let temporaryRoot = ''
  await expect(store.withSnapshot(profile.digest, join(workspace, 'snapshots'), async (root) => {
    temporaryRoot = root
    expect(await readFile(join(root, artifact.path), 'utf8')).toBe('candidate\n')
    throw new Error('evaluation failed')
  })).rejects.toThrow('evaluation failed')
  await expect(access(temporaryRoot)).rejects.toThrow()
  await expect(access(join(workspace, artifact.path))).rejects.toThrow()
  const archiveFile = join(workspace, 'store/artifacts', artifact.digest)
  await rm(archiveFile)
  await expect(store.resolveByDigest(profile.digest)).rejects.toMatchObject({ reason: 'missing-artifact' })
  await store.register(profile, candidateRoot)
  await expect(store.resolveByDigest(profile.digest)).resolves.toMatchObject({ digest: profile.digest })
})

it('activate, reopen, and revert restore the previous confirmed profile digest', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'profile-store')
  const store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const identity = { driverId: 'driver-a', modelId: 'model-a' } as const
  const artifactA = await writeArtifact(workspace, 'userland/prompts/a.txt', 'overlay a\n')
  const artifactB = await writeArtifact(workspace, 'userland/prompts/b.txt', 'overlay b\n')
  const bodyA = { version: 1 as const, identity, revision: 1, artifacts: [artifactA], context: {} }
  const bodyB = { version: 1 as const, identity, revision: 2, artifacts: [artifactB], context: {} }
  const profileA = await store.register({ ...bodyA, digest: computeProfileDigest(bodyA) })
  const profileB = await store.register({ ...bodyB, digest: computeProfileDigest(bodyB) })
  const pointerFile = pointerPath(storeRoot, identityKey(identity))
  let pointer = await ActiveHarnessPointer.open(pointerFile, store)
  await pointer.activate(profileA.digest)
  expect((await pointer.activeProfile())?.digest).toBe(profileA.digest)
  await pointer.activate(profileB.digest, 'b'.repeat(64))
  pointer = await ActiveHarnessPointer.open(pointerFile, store)
  expect((await pointer.activeProfile())?.digest).toBe(profileB.digest)
  const reverted = await pointer.revert()
  expect(reverted.profileDigest).toBe(profileA.digest)
  pointer = await ActiveHarnessPointer.open(pointerFile, store)
  expect((await pointer.activeProfile())?.digest).toBe(profileA.digest)
})
