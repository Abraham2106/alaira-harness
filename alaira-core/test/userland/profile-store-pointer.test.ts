/** Durable model harness profiles and reversible active pointer; no Cordis or GPU. */
import { createHash } from 'node:crypto'
import { readdir, access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

it('merges independent registrations and binds an index hit to the archive model identity', async () => {
  const workspace = await workspaceRoot()
  const root = join(workspace, 'store')
  const a = await ModelHarnessProfileStore.open(root, workspace)
  const b = await ModelHarnessProfileStore.open(root, workspace)
  const first = { driverId: 'fixture', modelId: 'model-a', modelDigest: 'a'.repeat(64) }
  const second = { driverId: 'fixture', modelId: 'model-b', modelDigest: 'b'.repeat(64) }
  const artifact = await writeArtifact(workspace, 'userland/prompts/shared.txt', 'archived bytes\n')
  const [x, y] = await Promise.all([
    a.register({ version: 1, identity: first, revision: 1, artifacts: [artifact], context: {} }),
    b.register({ version: 1, identity: second, revision: 1, artifacts: [artifact], context: {} }),
  ])
  await expect(a.resolve(second)).resolves.toEqual(y)
  await expect(b.resolve(first)).resolves.toEqual(x)
  await expect(a.resolve({ driverId: second.driverId, modelId: second.modelId })).resolves.toEqual(y)
  const indexPath = join(root, 'identity-index.json')
  const index = JSON.parse(await readFile(indexPath, 'utf8'))
  await writeFile(indexPath, JSON.stringify({ ...index, [identityKey(first)]: y.digest }))
  await expect(a.resolve(first)).rejects.toThrow('archive of another model')
  await expect(a.resolve({ driverId: first.driverId, modelId: first.modelId })).rejects.toThrow('archive of another model')
})

it('publishes complete shared artifacts when independent archive writers overlap', async () => {
  const workspace = await workspaceRoot()
  const root = join(workspace, 'store')
  const a = await ModelHarnessProfileStore.open(root, workspace)
  const b = await ModelHarnessProfileStore.open(root, workspace)
  const artifacts = await Promise.all(Array.from({ length: 12 }, (_, index) =>
    writeArtifact(workspace, `userland/prompts/${index}.txt`, `${index}:${'verified bytes '.repeat(8192)}`)))
  const profile = { version: 1, identity: { driverId: 'local', modelId: 'shared-archive' }, artifacts, context: {} }
  const [first, second] = await Promise.all([
    a.archive({ ...profile, revision: 1 }),
    b.archive({ ...profile, revision: 2 }),
  ])
  expect(first.digest).not.toBe(second.digest)
  const [again, same] = await Promise.all([a.archive(first), b.archive(first)])
  expect(again).toEqual(first)
  expect(same).toEqual(first)
  await expect(b.resolveByDigest(first.digest)).resolves.toEqual(first)
  await expect(a.resolveByDigest(second.digest)).resolves.toEqual(second)
  expect((await readdir(join(root, 'artifacts'))).sort()).toEqual(artifacts.map(artifact => artifact.digest).sort())
  expect((await readdir(join(root, 'revisions'))).sort()).toEqual([first, second].map(row => row.digest + '.json').sort())
})

it('drains artifact publication and leaves no manifest for a failed batch', async () => {
  const workspace = await workspaceRoot()
  const root = join(workspace, 'store')
  const store = await ModelHarnessProfileStore.open(root, workspace)
  const artifacts = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    writeArtifact(workspace, `userland/prompts/${index}.txt`, `original ${index}\n`)))
  await writeFile(join(workspace, artifacts[1]!.path), 'changed before archival\n')
  await expect(store.archive({
    version: 1, identity: { driverId: 'local', modelId: 'archive-batch' }, revision: 1, artifacts, context: {},
  })).rejects.toMatchObject({ reason: 'altered-artifact' })
  expect(await readdir(join(root, 'revisions'))).toEqual([])
  const stored = await readdir(join(root, 'artifacts'))
  expect(stored.every(name => /^[a-f0-9]{64}$/.test(name))).toBe(true)
  expect(stored).not.toContain(artifacts[4]!.digest)
})

it('does not repair an already-corrupted archive implicitly during publication', async () => {
  const workspace = await workspaceRoot()
  const root = join(workspace, 'store')
  const store = await ModelHarnessProfileStore.open(root, workspace)
  const artifact = await writeArtifact(workspace, 'userland/prompts/example.txt', 'archived input\n')
  const profile = await store.archive({
    version: 1, identity: { driverId: 'local', modelId: 'archive-existing' }, revision: 1, artifacts: [artifact], context: {},
  })
  const path = join(root, 'artifacts', artifact.digest)
  await writeFile(path, 'damaged storage bytes\n')
  await expect(store.archive(profile)).rejects.toMatchObject({ reason: 'altered-artifact' })
  expect(await readFile(path, 'utf8')).toBe('damaged storage bytes\n')
})

it('does not lend a partial snapshot when a later archived artifact fails verification', async () => {
  const workspace = await workspaceRoot()
  const root = join(workspace, 'store')
  const store = await ModelHarnessProfileStore.open(root, workspace)
  const first = await writeArtifact(workspace, 'userland/prompts/a/first.txt', 'first\n')
  const second = await writeArtifact(workspace, 'userland/prompts/z/second.txt', 'second\n')
  const profile = await store.register({
    version: 1, identity: { driverId: 'local', modelId: 'snapshot-integrity' }, revision: 1, artifacts: [first, second], context: {},
  })
  await writeFile(join(root, 'artifacts', second.digest), 'damaged storage bytes\n')
  const parent = join(workspace, 'snapshots')
  let handedOff = false
  await expect(store.withSnapshot(profile.digest, parent, async () => { handedOff = true }))
    .rejects.toMatchObject({ reason: 'altered-artifact' })
  expect(handedOff).toBe(false)
  expect(await readdir(parent)).toEqual([])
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

it('linearizes competing handles and keeps the last committed activation as rollback target', async () => {
  const workspace=await workspaceRoot()
  const storeRoot=join(workspace,'profiles')
  const store=await ModelHarnessProfileStore.open(storeRoot,workspace)
  const identity={driverId:'local',modelId:'fixed'}
  const [a,b,c]=await Promise.all([1,2,3].map(async revision=>{
    const artifact=await writeArtifact(workspace,`userland/prompts/p${revision}.txt`,String(revision))
    return store.archive({version:1,identity,revision,artifacts:[artifact],context:{}})
  }))
  const path=pointerPath(storeRoot,identityKey(identity))
  const owner=await ActiveHarnessPointer.open(path,store)
  await owner.activate(a!.digest)
  const stale=await ActiveHarnessPointer.open(path,store)
  const marks=['a'.repeat(64),'b'.repeat(64)]
  const first=owner.activate(b!.digest,marks[0])
  const failed=stale.activate('bad-digest')
  const last=stale.activate(c!.digest,marks[1])
  await first
  await expect(failed).rejects.toThrow('expected sha256 profile digest')
  await expect(last).resolves.toMatchObject({profileDigest:c!.digest,revertDigest:b!.digest,revertMarkDigest:marks[0]})
  await expect(owner.revert()).resolves.toMatchObject({profileDigest:b!.digest,markDigest:marks[0]})
})

it('still verifies every archive entry after a bounded projection is full', async () => {
  const workspace = await workspaceRoot()
  const storeRoot = join(workspace, 'store-fold')
  const store = await ModelHarnessProfileStore.open(storeRoot, workspace)
  const selected = await writeArtifact(workspace, 'userland/prompts/selected.txt', 'visible')
  const later = await writeArtifact(workspace, 'userland/prompts/later.txt', 'still checked')
  const profile = await store.register({
    version:1,identity:{driverId:'local',modelId:'fold'},revision:1,artifacts:[selected,later],context:{},
  })
  const fold = () => store.reduceVerifiedArtifacts<string | null>(profile.digest, null,
    (value,_artifact,bytes)=>value ?? bytes.toString('utf8'))
  expect(await fold()).toBe('visible')
  await writeFile(join(storeRoot,'artifacts',later.digest),'changed after full projection')
  await expect(fold()).rejects.toMatchObject({reason:'altered-artifact'})
})

it('verifies oversized artifacts and reports the first bad artifact in archive order', async () => {
  const workspace=await workspaceRoot(), storeRoot=join(workspace,'stream-store')
  const store=await ModelHarnessProfileStore.open(storeRoot,workspace)
  const a=await writeArtifact(workspace,'userland/prompts/first.txt','large'.repeat(120_000))
  const b=await writeArtifact(workspace,'userland/prompts/second.txt','second')
  const profile=await store.register({version:1,identity:{driverId:'local',modelId:'stream-test'},
    revision:1,artifacts:[a,b],context:{}})
  expect((await store.resolveByDigest(profile.digest)).digest).toBe(profile.digest)
  await writeFile(join(storeRoot,'artifacts',a.digest),'corrupted')
  await rm(join(storeRoot,'artifacts',b.digest))
  await expect(store.resolveByDigest(profile.digest)).rejects.toThrow('first.txt')
})

it('projects exactly the bytes it archived and does not reread a later authoring edit', async () => {
  const workspace = await workspaceRoot()
  const store = await ModelHarnessProfileStore.open(join(workspace,'projection-store'),workspace)
  const artifacts = await Promise.all([1, 2, 3, 4, 5].map(index =>
    writeArtifact(workspace,`userland/prompts/p${index}.txt`,`original ${index}`)))
  const { profile, projection } = await store.archiveWithProjection(
    { version: 1, identity: { driverId:'fixture', modelId:'projection' }, revision: 1, artifacts, context: {} }, workspace,
    [] as string[], (list, artifact, bytes) => {
      expect(artifact.digest).toBe(sha256Utf8(bytes.toString('utf8')))
      expect(Reflect.set(artifact, 'digest', '0'.repeat(64))).toBe(false)
      list.push(bytes.toString('utf8'))
      return list
    },
  )
  const path = artifacts[0]!.path
  await writeFile(join(workspace, path),'edited after archive')
  expect(await readFile(join(workspace, path),'utf8')).toBe('edited after archive')
  expect(projection).toEqual(['original 1','original 2','original 3','original 4','original 5'])
  expect(await store.reduceVerifiedArtifacts(profile.digest, [] as string[], (list, _artifact, bytes) =>
    [...list, bytes.toString('utf8')])).toEqual(projection)
})

it('folds small and large verified bodies in manifest order and reports the first error in that order', async () => {
  const workspace=await workspaceRoot(), storeRoot=join(workspace,'bounded-projection')
  const store=await ModelHarnessProfileStore.open(storeRoot,workspace)
  const bodies = ['alpha', 'β'.repeat(66_000), 'tiny later', 'ø'.repeat(70_000), 'tail']
  const artifacts = await Promise.all(bodies.map((text,i) =>
    writeArtifact(workspace,`userland/prompts/parallel-${i}.txt`,text)))
  const profile = await store.archive({
    version:1,identity:{driverId:'local',modelId:'bounded-projection'},revision:1,artifacts,context:{},
  })
  const seen: string[] = []
  const fold = () => store.reduceVerifiedArtifacts(profile.digest, [] as string[], (texts,artifact,bytes) => {
    seen.push(artifact.path)
    texts.push(bytes.toString('utf8'))
    return texts
  })
  expect(await fold()).toEqual(bodies)
  expect(seen.splice(0)).toEqual(artifacts.map(artifact=>artifact.path))
  await writeFile(join(storeRoot,'artifacts',artifacts[1]!.digest),'wrong bytes')
  await rm(join(storeRoot,'artifacts',artifacts[2]!.digest))
  await expect(fold()).rejects.toThrow('Altered userland artifact userland/prompts/parallel-1.txt')
  expect(seen).toEqual([artifacts[0]!.path])
})

it('keeps the earlier reducer error when the same batch contains a later read error', async () => {
  const workspace=await workspaceRoot(), storeRoot=join(workspace,'bounded-projection-reducer')
  const store=await ModelHarnessProfileStore.open(storeRoot,workspace)
  const first=await writeArtifact(workspace,'userland/prompts/first.txt','first')
  const second=await writeArtifact(workspace,'userland/prompts/second.txt','second')
  const profile=await store.archive({
    version:1,identity:{driverId:'local',modelId:'reducer-error'},revision:1,artifacts:[first,second],context:{},
  })
  await rm(join(storeRoot,'artifacts',second.digest))
  await expect(store.reduceVerifiedArtifacts(profile.digest,0,()=>{throw new Error('reducer declined first') }))
    .rejects.toThrow('reducer declined first')
})
