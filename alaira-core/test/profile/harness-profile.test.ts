/** Profile loading and surface admission; no filesystem or loadout execution. */
import { expect, it } from '../harness.ts'
import { admitHarnessEdit, buildSurfaceManifest, loadHarnessProfile } from '../../src/profile/index.ts'

const raw = {
  version: 1,
  id: 'fixture',
  surfaces: ['userland/prompts', 'userland/tools'],
  fixed: { prompts: ['system'], tools: ['read'], guards: ['shell-deny'] },
}

it('loads a valid profile, rejects absolute surfaces, and admits only in-surface edits', () => {
  const profile = loadHarnessProfile(raw)
  expect(profile.fixed.tools).toEqual(['read'])
  expect(() => loadHarnessProfile({ ...raw, surfaces: ['/etc/passwd'] })).toThrow('absolute')
  expect(admitHarnessEdit(profile, ['userland/prompts', 'userland/prompts/system.txt'])).toEqual({ decision: 'allow' })
  expect(admitHarnessEdit(profile, ['kernel/gate.ts'])).toEqual({ decision: 'deny', path: 'kernel/gate.ts' })
  expect(admitHarnessEdit(profile, ['userland/prompts/../../kernel/gate.ts'])).toEqual({
    decision: 'deny',
    path: 'userland/prompts/../../kernel/gate.ts',
  })
})

it('preserves manifest identity across key order changes but distinguishes surface order', () => {
  const digest = 'f320756f3599d6c1b84e0f12f4ed540ec8a0de07cced54adf420777c09645af5'
  const profile = loadHarnessProfile(raw)
  expect(buildSurfaceManifest(profile).digest).toBe(digest)
  const { guards, tools, prompts } = profile.fixed
  expect(buildSurfaceManifest({ ...profile, fixed: { tools, guards, prompts } }).digest).toBe(digest)
  expect(buildSurfaceManifest({ ...profile, surfaces: [...profile.surfaces].reverse() }).digest).not.toBe(digest)
})
