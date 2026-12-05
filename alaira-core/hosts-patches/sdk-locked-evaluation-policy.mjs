// Trusted host overlay. Evaluations may use the configured model route but never execute tools.
import { randomUUID } from 'node:crypto'

export const name = 'alaira-sdk-locked-evaluation-policy'
export const inject = ['alairaToolPolicy']

export function apply(ctx) {
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort())
  ctx.provide('sdkEvaluationPolicy', {
    admit(agent) {
      return ctx.alairaToolPolicy.admitEvaluation(agent, {
        actor: 'sdk-evaluation-' + randomUUID(),
        origin: 'evaluation',
        signal: lifetime.signal,
        alive: () => !lifetime.signal.aborted,
        authorize: async () => false,
      })
    },
  })
}
