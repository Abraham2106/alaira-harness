/** Proposer drafts that delete, create or touch harness components (MOCK: pure checks and owned temp files). */
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../harness.ts'
import {
  createEditableProposerProjection, HARNESS_COMPONENTS_FILE, type EditableProposerFile, type ProposerDriverContext, type ProposerEditPolicy,
} from '../../src/proposer/contracts.ts'
import { DraftRejectedError, SIMPLIFY_TARGET, validateDraft } from '../../src/proposer/draft.ts'
import type { FailureSignatureGroup } from '../../src/proposer/miner.ts'
import { removeUserlandFile } from '../../src/proposer/worktree.ts'
import { loadHarnessProfile } from '../../src/profile/index.ts'
import { canonicalMergedPatches, digestPatches, freezeMergePatches } from '../../src/loop/merge-plan.ts'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const file = (relativePath: string, content: string): EditableProposerFile => ({ relativePath, digest: sha(content), content })
const SKILL = 'userland/skills/status-format/SKILL.md'
const PROMPT = 'userland/prompts/base.txt'
const COMPONENTS = '{"contextBoundary":true,"tools":["grep","read"]}'

function policy(patch: Partial<ProposerEditPolicy> = {}): ProposerEditPolicy {
  return {
    manifestId: 'draft-fixture', manifestDigest: 'f'.repeat(64),
    editablePaths: ['userland/prompts', 'userland/skills', 'userland/harness'],
    fixedLoadout: { prompts: [], tools: [], guards: [] },
    budget: { maxFilesChanged: 4, maxDiffBytes: 8192, maxFileBytes: 4096 },
    ...patch,
  }
}

const group = (signatureKey: string, editable = true): FailureSignatureGroup => ({
  phi: { c: 'status', q: 'pending', m: 'format' },
  signatureKey, surface: 'prompt',
  diagnosis: { class: editable ? 'instruction' : 'environment', basis: 'first-failing-check-id-and-detail', matched: 'status' },
  ...(editable ? {} : { editable: false as const }),
  taskIds: ['status-1'], occurrences: 1, boundedFragments: [],
})

function context(editPolicy = policy(), files: readonly EditableProposerFile[] = [
  file(PROMPT, 'Follow the task instructions.\n'), file(SKILL, '---\nname: status-format\ndescription: d\n---\nAnswer briefly.\n'),
  file(HARNESS_COMPONENTS_FILE, COMPONENTS),
]): ProposerDriverContext {
  return { editPolicy, editableFiles: files, evidence: { groups: [group('sig-instruction'), group('sig-sandbox', false)] } }
}

const audit = (surface: string, targetSignature = 'sig-instruction') =>
  ({ targetSignature, surface, expectedEffect: 'status tasks pass', regressionRisks: [] })
const draft = (...patches: unknown[]) => JSON.stringify({ patches })
const rejection = (run: () => unknown): string => {
  try { run() } catch (error) {
    if (error instanceof DraftRejectedError) return error.code
    throw error
  }
  return 'accepted'
}

it('deletes only an editable skill, never a prompt, the components file or an unseen skill', () => {
  const removed = validateDraft(draft({ relativePath: SKILL, delete: true, audit: audit('skill') }), context())
  expect(removed).toEqual([{ relativePath: SKILL, content: '', delete: true, audit: audit('skill') }])
  expect(rejection(() => validateDraft(draft({ relativePath: PROMPT, delete: true, audit: audit('prompt') }), context()))).toBe('OUTSIDE_POLICY')
  expect(rejection(() => validateDraft(draft({ relativePath: HARNESS_COMPONENTS_FILE, delete: true, audit: audit('harness') }), context())))
    .toBe('OUTSIDE_POLICY')
  expect(rejection(() => validateDraft(draft({ relativePath: 'userland/skills/other/SKILL.md', delete: true, audit: audit('skill') }),
    context(policy({ skillSurface: true }))))).toBe('OUTSIDE_POLICY')
  // A deletion carries no content, and a change needs one or the other.
  expect(rejection(() => validateDraft(draft({ relativePath: SKILL, delete: true, content: 'x', audit: audit('skill') }), context()))).toBe('MALFORMED')
  expect(rejection(() => validateDraft(draft({ relativePath: SKILL, audit: audit('skill') }), context()))).toBe('MALFORMED')
  expect(rejection(() => validateDraft(draft({ relativePath: SKILL, delete: false, content: 'x', audit: audit('skill') }), context()))).toBe('MALFORMED')
})

it('creates a new skill only when the profile opted into skills and the path is free', () => {
  const created = { relativePath: 'userland/skills/answer-format/SKILL.md', content: '---\nname: answer-format\ndescription: d\n---\nBody\n', audit: audit('skill') }
  expect(rejection(() => validateDraft(draft(created), context()))).toBe('OUTSIDE_POLICY')
  expect(validateDraft(draft(created), context(policy({ skillSurface: true })))).toHaveLength(1)
  // The archived base already has the file, even though the projection did not show it.
  expect(rejection(() => validateDraft(draft(created), context(policy({ skillSurface: true })), { existingPaths: new Set([created.relativePath]) })))
    .toBe('OUTSIDE_POLICY')
  for (const relativePath of ['userland/skills/Answer/SKILL.md', 'userland/skills/answer-format/notes.md', 'userland/prompts/new.txt', 'userland/harness/other.json']) {
    expect(rejection(() => validateDraft(draft({ ...created, relativePath }), context(policy({ skillSurface: true }))))).toBe('OUTSIDE_POLICY')
  }
  // Outside the editable roots a skill cannot be created even with the flag.
  expect(rejection(() => validateDraft(draft(created), context(policy({ skillSurface: true, editablePaths: ['userland/prompts'] }))))).toBe('OUTSIDE_POLICY')
})

it('edits components.json as surface "harness" with a target that names an editable group or simplify', () => {
  const strict = { requireTargetSignature: true }
  const edit = (content: string, targetSignature: string) =>
    draft({ relativePath: HARNESS_COMPONENTS_FILE, content, audit: audit('harness', targetSignature) })
  expect(validateDraft(edit('{"tools":["read"]}', 'sig-instruction'), context(), strict)[0]?.audit.surface).toBe('harness')
  // simplify only justifies text that gets shorter (or a deletion).
  expect(validateDraft(edit('{"tools":["read"]}', SIMPLIFY_TARGET), context(), strict)).toHaveLength(1)
  expect(rejection(() => validateDraft(edit(COMPONENTS + ' ', SIMPLIFY_TARGET), context(), strict))).toBe('AUDIT')
  // An environment group is not a reason to change the profile, and an unknown key is not a group.
  expect(rejection(() => validateDraft(edit('{"tools":["read"]}', 'sig-sandbox'), context(), strict))).toBe('AUDIT')
  expect(rejection(() => validateDraft(edit('{"tools":["read"]}', 'invented'), context(), strict))).toBe('AUDIT')
  expect(validateDraft(edit('{"tools":["read"]}', 'invented'), context())).toHaveLength(1)
  expect(validateDraft(draft({ relativePath: SKILL, delete: true, audit: audit('skill', SIMPLIFY_TARGET) }), context(), strict)).toHaveLength(1)
  expect(rejection(() => validateDraft(draft({ relativePath: PROMPT, content: 'x', audit: audit('tool') }), context()))).toBe('MALFORMED')
  // Without the harness root the components file is not editable at all.
  const noHarness = policy({ editablePaths: ['userland/prompts', 'userland/skills'] })
  expect(rejection(() => validateDraft(edit('{"tools":["read"]}', 'sig-instruction'), context(noHarness), strict))).toBe('OUTSIDE_POLICY')
  expect(rejection(() => validateDraft(draft(), context()))).toBe('EMPTY')
})

it('projects components.json as editable only when the harness root is editable, after prompts and skills', () => {
  const prompt = file(PROMPT, 'Follow the task instructions.\n')
  const components = file(HARNESS_COMPONENTS_FILE, COMPONENTS)
  const project = (editPolicy: ProposerEditPolicy, files: readonly EditableProposerFile[], accepts?: (path: string, content: string) => boolean) => {
    const projection = createEditableProposerProjection(editPolicy, accepts)
    for (const entry of files) projection.add(entry)
    return projection.finish().map(entry => entry.relativePath)
  }
  expect(project(policy(), [components, prompt])).toEqual([PROMPT, HARNESS_COMPONENTS_FILE])
  expect(project(policy({ editablePaths: ['userland/prompts', 'userland/skills'] }), [components, prompt])).toEqual([PROMPT])
  expect(project(policy({ fixedLoadout: { prompts: [], tools: [], guards: [HARNESS_COMPONENTS_FILE] } }), [components, prompt])).toEqual([PROMPT])
  expect(project(policy(), [components, prompt], path => path !== HARNESS_COMPONENTS_FILE)).toEqual([PROMPT])
  // A full projection keeps its eight prompts and leaves the components file out rather than displace one.
  const prompts = Array.from({ length: 8 }, (_, index) => file(`userland/prompts/p${index}.txt`, `prompt ${index}`))
  expect(project(policy(), [components, ...prompts])).toEqual(prompts.map(entry => entry.relativePath))
  // Bytes that do not match their archived digest are never shown.
  expect(project(policy(), [{ ...components, digest: sha('other') }, prompt])).toEqual([PROMPT])
})

it('keeps the deletion marker through freezing, merging and digests, and leaves earlier digests unchanged', () => {
  const edit = { relativePath: PROMPT, content: 'x' }
  // The pre-deletion canonical form: an array of { relativePath, content } in path order.
  expect(digestPatches([edit])).toBe(sha(JSON.stringify([edit])))
  const removed = { relativePath: SKILL, content: '', delete: true as const }
  expect(digestPatches([removed])).not.toBe(digestPatches([{ relativePath: SKILL, content: '' }]))
  expect(freezeMergePatches([removed, edit])).toEqual([removed, edit])
  expect(freezeMergePatches([{ ...edit, audit: 'dropped' } as typeof edit])).toEqual([edit])
  expect(canonicalMergedPatches([
    { candidateId: 'c1', patches: [{ relativePath: SKILL, content: 'kept' }] },
    { candidateId: 'c2', patches: [removed, edit] },
  ])).toEqual([edit, removed])
})

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'alaira-remove-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const profile = loadHarnessProfile(JSON.parse(await readFile(fileURLToPath(new URL('../fixtures/launcher/harness-profile.json', import.meta.url)), 'utf8')))
  await mkdir(join(root, 'userland', 'skills', 'status-format'), { recursive: true })
  await writeFile(join(root, ...SKILL.split('/')), 'skill')
  return { root, profile }
}

it('removes a regular skill file and reports an absent one', async () => {
  const { root, profile } = await workspace()
  expect(await removeUserlandFile(root, SKILL, profile)).toBe(true)
  expect(existsSync(join(root, ...SKILL.split('/')))).toBe(false)
  expect(await removeUserlandFile(root, SKILL, profile)).toBe(false)
  await expect(removeUserlandFile(root, 'src/tasks/verifiers.ts', profile)).rejects.toThrow('outside editable surfaces')
  await expect(removeUserlandFile(root, 'userland/skills/../../outside.md', profile)).rejects.toThrow('outside editable surfaces')
})

// File symlinks need Developer Mode or elevation on Windows; without them the case cannot be built and is skipped.
const fileLinks = (() => {
  const probe = mkdtempSync(join(tmpdir(), 'alaira-link-probe-'))
  try { writeFileSync(join(probe, 'target'), ''); symlinkSync(join(probe, 'target'), join(probe, 'link'), 'file'); return true }
  catch { return false }
  finally { rmSync(probe, { recursive: true, force: true }) }
})()

it.skipIf(!fileLinks)('refuses to delete through a symlinked file or a symlinked parent and leaves the target in place', async () => {
  const { root, profile } = await workspace()
  const outside = await mkdtemp(join(tmpdir(), 'alaira-remove-target-'))
  onTestFinished(() => rm(outside, { recursive: true, force: true }))
  await writeFile(join(outside, 'SKILL.md'), 'outside')
  const leaf = join(root, 'userland', 'skills', 'linked', 'SKILL.md')
  await mkdir(join(root, 'userland', 'skills', 'linked'))
  await symlink(join(outside, 'SKILL.md'), leaf, 'file')
  await expect(removeUserlandFile(root, 'userland/skills/linked/SKILL.md', profile)).rejects.toThrow('only remove regular files')
  expect(await readFile(join(outside, 'SKILL.md'), 'utf8')).toBe('outside')
  // A junction needs no privilege on Windows; elsewhere the type is ignored and a directory symlink is made.
  await symlink(outside, join(root, 'userland', 'skills', 'aliased'), 'junction')
  await expect(removeUserlandFile(root, 'userland/skills/aliased/SKILL.md', profile)).rejects.toThrow('owned regular directories')
  expect(await readFile(join(outside, 'SKILL.md'), 'utf8')).toBe('outside')
})
