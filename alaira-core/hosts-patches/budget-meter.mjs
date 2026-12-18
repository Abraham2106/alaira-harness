// Profile component `budgetMeter` (closed list, see profile-patch.ts). Before each model request the model sees one
// fixed note: the task's input tokens used and left against the campaign's per-task budget, metered exactly as the
// audited bridge (workspace policy v3) meters them. It only informs: the bridge enforces the budget, and this plugin
// adds no tool, authority or audit path. The note is a durable user message entering the step (`agent/pre-step`), so
// the system prompt, the tool list and their digests stay as they are.
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { meteredInput } from './sdk-workspace-evaluation-policy-v3.mjs'

export const name = 'alaira-budget-meter'
export const inject = ['agents']
/** Session-log source kind of the note. */
export const BUDGET_METER_SOURCE = 'alaira-budget-meter'

/** The only text this component adds. Plain integers, so a gateway can recognize it with {@link parseBudgetMeterText}. */
export function budgetMeterText(used, budget) {
  const left = Math.max(0, budget - used)
  return `<system-reminder>\nTask input-token budget: ${used} of ${budget} used, ${left} left. Every model request counts the`
    + ' whole conversation again. Once usage passes the budget no further request is sent, so give your final answer'
    + ' before it runs out.\n</system-reminder>'
}

/** `{ used, budget }` when `text` is exactly a note this plugin renders, otherwise `undefined`. */
export function parseBudgetMeterText(text) {
  const match = typeof text === 'string' ? /^<system-reminder>\nTask input-token budget: (\d{1,15}) of (\d{1,15}) used,/.exec(text) : null
  if (match === null) return undefined
  const used = Number(match[1]), budget = Number(match[2])
  return budget >= 1 && budgetMeterText(used, budget) === text ? { used, budget } : undefined
}

export function apply(ctx, config) {
  const keys = config === null || typeof config !== 'object' ? '' : Object.keys(config).sort().join(',')
  const budget = config?.inputTokenBudget
  if (keys !== 'inputTokenBudget,sha256' || !Number.isSafeInteger(budget) || budget < 1) {
    throw new Error('alaira-budget-meter: config needs exactly sha256 and a positive integer inputTokenBudget')
  }
  // The profile patch text pins what the model can be shown: refuse other bytes under the same row.
  const actual = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex')
  if (config.sha256 !== actual) throw new Error('alaira-budget-meter: plugin bytes differ from the profile patch digest')
  /** Per session: metered input tokens, and whether its last committed answer asked for tools. */
  const sessions = new Map()
  const state = id => {
    let entry = sessions.get(id)
    if (entry === undefined) sessions.set(id, entry = { input: 0, toolsPending: false })
    return entry
  }
  // Same events and the same count as v3: the stream's initiating agent, the last usage snapshot of each call.
  ctx.inject(['llm'], (scoped) => {
    scoped.on('llm/stream', (_request, next) => meterStream(next))
  })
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
      if (usage !== undefined) state(agent.session.id).input += meteredInput(usage)
    }
  }
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'assistant/message') return
    const content = event.data?.message?.content
    state(session.id).toolsPending = Array.isArray(content) && content.some(block => block?.type === 'tool-call')
  })
  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next()
    if (decision.kind !== 'enter' || signal.aborted || agent.session.header?.origin === 'subagent') return decision
    const meter = state(agent.session.id)
    // An empty batch after a final answer closes the turn; a note there would buy one more model call.
    if (decision.messages.length === 0 && !meter.toolsPending) return decision
    // The shape `createUserMessage` produces; DSH keeps user-message source kinds open.
    const note = Object.freeze({
      content: Object.freeze([Object.freeze({ type: 'text', text: budgetMeterText(meter.input, budget) })]),
      source: Object.freeze({ kind: BUDGET_METER_SOURCE, form: 'notice', summary: `Input-token budget: ${meter.input} of ${budget} used` }),
      role: 'user',
      id: randomUUID(),
    })
    return { ...decision, messages: [...decision.messages, note] }
  }, { prepend: true })
  ctx.on('agent/disposed', ({ agent }) => { sessions.delete(agent.session.id) })
}
