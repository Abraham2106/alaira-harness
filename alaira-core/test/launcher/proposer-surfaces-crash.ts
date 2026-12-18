/**
 * Child process for proposer-surfaces.test.ts: runs one campaign until the fixture ends the process (a hard crash).
 * Arguments: the world directory and a JSON file with { options, proposer }. Each proposer prompt is appended to
 * `<dir>/child-prompts.jsonl` as it is sent, so the parent sees them after the crash. MOCK only.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promptDraft, stubProposer, world, type WorldOptions } from './proposer-surfaces-fixture.ts'

const [dir, input] = process.argv.slice(2) as [string, string]
const { options, proposer } = JSON.parse(readFileSync(input, 'utf8')) as { options: WorldOptions, proposer: Record<string, unknown> }
stubProposer(prompt => {
  appendFileSync(join(dir, 'child-prompts.jsonl'), JSON.stringify(prompt) + '\n')
  return promptDraft(prompt)
})
await world(dir, options).run(proposer)
// The fixture should have ended the process; reaching here means the crash point was never hit.
process.exit(1)
