/**
 * `EvaluationWorkspaceSession` contract (ADR-D5): native map and Docker container sessions behave the same for the
 * evaluator. The Docker case runs only when ALAIRA_EVAL_DOCKER and ALAIRA_EVAL_IMAGE name a local pinned image.
 */
import { expect, it } from '../harness.ts'
import type { EvaluationWorkspaceSession } from '../../src/tasks/evaluation-session.ts'
import { NativeEvaluationSession } from '../../src/tasks/native-workspace.ts'
import { DockerEvaluationRunner } from '../../src/tasks/isolation.ts'

const executable = process.env.ALAIRA_EVAL_DOCKER
const image = process.env.ALAIRA_EVAL_IMAGE

const sessions: [string, boolean, (fixtures: Record<string, string>) => Promise<EvaluationWorkspaceSession>][] = [
  ['NativeEvaluationSession', true, async fixtures => NativeEvaluationSession.open(fixtures)],
  ['DockerEvaluationSession', Boolean(executable && image),
    async fixtures => new DockerEvaluationRunner({ executable: executable!, image: image! }).openSession(fixtures)],
]

for (const [name, available, open] of sessions) {
  const test = available ? it : it.skip
  test(`EvaluationWorkspaceSession contract: ${name} keeps one durable tree, confines paths and closes for good`, async () => {
    const session = await open({ 'src/a.txt': 'fixture\n' })
    try {
      expect(await session.readFile('src/a.txt')).toBe('fixture\n')
      expect(await session.readFile('missing.txt')).toBe(undefined)
      await session.writeFile('out/b.txt', 'candidate\n')
      await session.writeFile('src/a.txt', 'changed\n')
      expect(await session.readFile('out/b.txt')).toBe('candidate\n')
      expect(await session.readFile('src/a.txt')).toBe('changed\n')
      for (const bad of ['../escape.txt', '/etc/passwd', 'C:/x.txt', 'a/./b.txt', '']) {
        await expect(session.readFile(bad)).rejects.toThrow()
        await expect(session.writeFile(bad, 'x')).rejects.toThrow()
      }
      const aborted = AbortSignal.abort()
      await expect(session.readFile('src/a.txt', aborted)).rejects.toThrow()
    } finally {
      expect((await session.close()).cleanupConfirmed).toBe(true)
    }
    await expect(session.readFile('src/a.txt')).rejects.toThrow()
  })
}
