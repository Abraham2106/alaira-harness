// Profile component `exitCheck` (closed list, see profile-patch.ts). When a turn is about to close on a final answer
// (a committed reply without tool calls), it steers one fixed verification reminder, at most once per task, so the
// model takes one more step. DSH's documented stop boundary does this: `agent/turn-stopping` listeners may steer and
// the machine then runs another step inside the same turn, so the turn still ends once and the audit stays complete.
// It adds no tool or authority. With a campaign budget (config.inputTokenBudget) it stays quiet when one more request
// of the last one's size would take the task past the budget: the audited bridge would then stop the task before a
// second answer, turning a finished task into a budget stop.
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { meteredInput } from './sdk-workspace-evaluation-policy-v3.mjs'

export const name = 'alaira-exit-check'
export const inject = ['agents']
/** Session-log source kind of the reminder. */
export const EXIT_CHECK_SOURCE = 'alaira-exit-check'
/** The only text this component adds. Only the last reply is the text artifact, hence the restatement. */
export const EXIT_CHECK_TEXT = '<system-reminder>\nBefore you finish, check your answer against every requirement of the'
  + ' task: the exact output format, every item asked for, and any fact you can still verify. Fix anything wrong or'
  + ' missing. Then reply with your complete final answer again, in the exact format the task asks for: only your last'
  + ' reply counts.\n</system-reminder>'

function finishKind(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index--) {
    const chunk = stream[index]?.type === 'chunk' ? stream[index].chunk : undefined
    if (chunk?.type === 'finish') return chunk.reason?.kind
  }
  return undefined
}

export function apply(ctx, config) {
  const keys = config === null || typeof config !== 'object' ? '' : Object.keys(config).sort().join(',')
  const budget = config?.inputTokenBudget
  if ((keys !== 'sha256' && keys !== 'inputTokenBudget,sha256') || budget !== undefined && (!Number.isSafeInteger(budget) || budget < 1)) {
    throw new Error('alaira-exit-check: config needs exactly sha256 and an optional positive integer inputTokenBudget')
  }
  const actual = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex')
  if (config.sha256 !== actual) throw new Error('alaira-exit-check: plugin bytes differ from the profile patch digest')
  /** Per session: metered input, the last call's input, whether the last answer is final, and whether it fired. */
  const sessions = new Map()
  const state = id => {
    let entry = sessions.get(id)
    if (entry === undefined) sessions.set(id, entry = { input: 0, last: 0, final: false, fired: false })
    return entry
  }
  if (budget !== undefined) {
    ctx.inject(['llm'], (scoped) => {
      scoped.on('llm/stream', (_request, next) => meterStream(next))
    })
  }
  async function* meterStream(next) {
    const agent = ctx.get('agents')?.currentInitiator()
    if (agent === undefined) {
      yield* next()
      return
    }
    let usage
    try {
      for await (const chunk of next()) {
        if (chunk.type === 'usage') usage = chunk.usage
        yield chunk
      }
    } finally {
      if (usage !== undefined) {
        const entry = state(agent.session.id)
        entry.last = meteredInput(usage)
        entry.input += entry.last
      }
    }
  }
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'assistant/message') return
    const content = event.data?.message?.content
    // The machine closes a step as max-tokens before it looks at tool calls, so such a reply is not a final answer.
    state(session.id).final = event.data?.interrupted !== true && Array.isArray(content)
      && !content.some(block => block?.type === 'tool-call') && finishKind(event.data?.stream) !== 'max-tokens'
  })
  ctx.on('agent/turn-stopping', ({ agent, signal }) => {
    if (signal.aborted || agent.session.header?.origin === 'subagent') return
    const entry = sessions.get(agent.session.id)
    if (entry === undefined || entry.fired || !entry.final) return
    if (budget !== undefined && entry.input + entry.last > budget) return
    entry.fired = true
    agent.steer(Object.freeze({
      content: Object.freeze([Object.freeze({ type: 'text', text: EXIT_CHECK_TEXT })]),
      source: Object.freeze({ kind: EXIT_CHECK_SOURCE, form: 'notice', summary: 'Verification reminder before the final answer' }),
      role: 'user',
      id: randomUUID(),
    }))
  })
  ctx.on('agent/disposed', ({ agent }) => { sessions.delete(agent.session.id) })
}
