import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseHarnessComponents, profilePatchText, writeCanonicalProfilePatch } from '../../src/hosts/dsh-sdk/profile-patch.ts'

const write = async (text: string) => writeCanonicalProfilePatch(await mkdtemp(join(tmpdir(), 'components-')), text, new AbortController().signal)

test('prompt-only patch text is unchanged by the components extension', () => {
  const text = profilePatchText('be brief')
  assert.ok(!text.includes('# components'))
  assert.equal(text.split('\n').at(-2), '    personaSuffix: "be brief"')
})

test('components canonicalize: sorted tools, false boundary dropped', () => {
  assert.deepEqual(parseHarnessComponents({ tools: ['read', 'glob'], contextBoundary: false }), { tools: ['glob', 'read'] })
  assert.deepEqual(parseHarnessComponents({ contextBoundary: true }), { contextBoundary: true })
})

test('components reject unknown keys, unknown or widened tools, duplicates and empty lists', () => {
  for (const bad of [{ shell: true }, { tools: ['bash'] }, { tools: [] }, { tools: ['read', 'read'] }, { contextBoundary: 'yes' }, [], null]) {
    assert.throws(() => parseHarnessComponents(bad), /harness components/)
  }
})

test('canonical patch with components round-trips through the isolated validator', async () => {
  const text = profilePatchText('p', { contextBoundary: true, tools: ['read', 'grep', 'glob'] })
  assert.match(text, /- id: agent-instructions\n  disabled: true/)
  assert.match(text, /alaira-tool-surface/)
  const path = await write(text)
  assert.equal(await readFile(path, 'utf8'), text)
})

test('validator refuses an injected plugin row, a forged header, or a widened tool list', async () => {
  const text = profilePatchText('p', { contextBoundary: true })
  await assert.rejects(write(text + '- id: tool-bash\n  disabled: false\n'), /canonical prompt profile/)
  await assert.rejects(write(text.replace('{"contextBoundary":true}', '{"contextBoundary":true,"tools":["bash"]}')), /canonical prompt profile/)
  const tools = profilePatchText('p', { tools: ['read'] })
  await assert.rejects(write(tools.replace('allow: ["read"]', 'allow: ["read","bash"]')), /canonical prompt profile/)
  await assert.rejects(write(text.replace('# components: {"contextBoundary":true}\n', '')), /canonical prompt profile/)
})

test('contextBoundary removes inherited context only and leaves the tool list alone', () => {
  const text = profilePatchText('p', { contextBoundary: true })
  assert.match(text, /- id: agent-instructions\n  disabled: true/)
  assert.match(text, /- id: skill-filesystem\n  config:\n    includeDefaultRoots: false/)
  assert.match(text, /agent-preset(?:\/|\\\\)skills/)
  assert.doesNotMatch(text, /- id: skill-filesystem\n  disabled: true/)
  assert.doesNotMatch(text, /tool-skill|alaira-tool-surface/)
})

test('canonical validator preserves the archived fully disabled boundary without generating it again', async () => {
  const current = profilePatchText('p', { contextBoundary: true })
  const archived = current.replace(/- id: skill-filesystem\n  config:\n    includeDefaultRoots: false\n    customSkillDirs:\n      - [^\n]+\n/,
    '- id: skill-filesystem\n  disabled: true\n')
  assert.notEqual(archived, current)
  assert.equal(await readFile(await write(archived), 'utf8'), archived)
})
