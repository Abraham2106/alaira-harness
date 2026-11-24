/** Catalog git-snapshot revisions: known-good artifacts pass, noop/wrong-status fail. Not a live Codex or GPU baseline. */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from '../harness.ts'
import { evaluateTask, GitSnapshotter, loadTaskCatalog } from '../../src/tasks/index.ts'

const taskDir = join(dirname(fileURLToPath(import.meta.url)), '../../tasks')
const catalog = loadTaskCatalog(taskDir)
const add = catalog.get('git-snapshot', '1.0.0')
const modify = catalog.get('git-snapshot', '1.0.1')
const greeting = 'Hello, Alaira!\n'

const addDiff = [
  'diff --git a/src/greeting.txt b/src/greeting.txt',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/src/greeting.txt',
  '@@ -0,0 +1 @@',
  '+Hello, Alaira!',
].join('\n')

const modifyDiff = [
  'diff --git a/src/greeting.txt b/src/greeting.txt',
  '--- a/src/greeting.txt',
  '+++ b/src/greeting.txt',
  '@@ -1 +1 @@',
  '-Hello',
  '+Hello, Alaira!',
].join('\n')

it('git-snapshot@1.0.0 is an untracked add: known-good passes and noop/modified-status fail', async () => {
  expect(add.manifest.input.fixtures['src/greeting.txt']).toBeUndefined()
  expect(add.manifest.input.fixtures['prompt.txt']).toContain('Hello, Alaira!')
  const good = await evaluateTask(add, { git: { status: '?? src/greeting.txt\n', diff: addDiff } })
  expect(good.status).toBe('pass')
  expect(good.baseline).toBe(false)
  const noop = await evaluateTask(add, { git: { status: '', diff: '' } })
  expect(noop.status).toBe('fail')
  const trackedInstead = await evaluateTask(add, { git: { status: ' M src/greeting.txt\n', diff: modifyDiff } })
  expect(trackedInstead.status).toBe('fail')
  expect(trackedInstead.checks.some(row => row.id === 'git.status' && row.status === 'fail')).toBe(true)
})

it('git-snapshot@1.0.1 is a tracked modify: known-good passes and noop/untracked-status fail', async () => {
  expect(modify.manifest.input.fixtures['src/greeting.txt']).toBe('Hello\n')
  expect(modify.manifest.input.fixtures['prompt.txt']).toContain('Hello, Alaira!')
  const good = await evaluateTask(modify, { git: { status: ' M src/greeting.txt\n', diff: modifyDiff } })
  expect(good.status).toBe('pass')
  expect(good.baseline).toBe(false)
  const noop = await evaluateTask(modify, { git: { status: '', diff: '' } })
  expect(noop.status).toBe('fail')
  const untrackedInstead = await evaluateTask(modify, { git: { status: '?? src/greeting.txt\n', diff: addDiff } })
  expect(untrackedInstead.status).toBe('fail')
  expect(untrackedInstead.checks.some(row => row.id === 'git.status' && row.status === 'fail')).toBe(true)
})

it.skipIf(!process.env.ALAIRA_EVAL_GIT)(
  'native GitSnapshotter capture of known-good/known-bad files matches each revision verifier',
  async () => {
    const git = new GitSnapshotter(process.env.ALAIRA_EVAL_GIT!)
    const signal = new AbortController().signal
    const addGood = await git.capture(add.manifest.input.fixtures, { 'src/greeting.txt': greeting }, add.manifest.limits, signal)
    expect((await evaluateTask(add, { git: addGood })).status).toBe('pass')
    const addNoop = await git.capture(add.manifest.input.fixtures, {}, add.manifest.limits, signal)
    expect((await evaluateTask(add, { git: addNoop })).status).toBe('fail')
    const modifyGood = await git.capture(
      modify.manifest.input.fixtures,
      { 'src/greeting.txt': greeting },
      modify.manifest.limits,
      signal,
    )
    expect((await evaluateTask(modify, { git: modifyGood })).status).toBe('pass')
    const modifyNoop = await git.capture(modify.manifest.input.fixtures, {}, modify.manifest.limits, signal)
    expect((await evaluateTask(modify, { git: modifyNoop })).status).toBe('fail')
  },
  30_000,
)
