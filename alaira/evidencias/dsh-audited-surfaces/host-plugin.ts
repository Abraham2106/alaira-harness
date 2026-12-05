/** Host-owned fixture bridge. It does not import or execute candidate code. */
import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId } from '@deepseek-ai/dsh-alaira-audit'
import type { SdkEvaluationPolicy } from '@deepseek-ai/dsh-sdk-jsonrpc-server'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Context } from '@deepseek-ai/cordis'
import { authorizationFor, parseSurfaceProfile, readSyntheticRecord, skillName, toolName } from './profile.mjs'

export const name = 'alaira-audited-surfaces-lab'
export const inject = ['alairaToolPolicy', 'skills', 'tools']

export function apply(ctx: Context, config: { profile: unknown }) {
  const profile = parseSurfaceProfile(config.profile)
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort())
  ctx.skills.register({
    name: skillName, source: 'runtime', description: profile.skill.description, content: profile.skill.body,
    invocation: { modelInvocable: true, userInvocable: false },
  })
  ctx.tools.register(defineTool({
    name: toolName, description: profile.tool.description,
    parameters: { [profile.tool.field]: { type: 'string', required: true, description: 'The public synthetic record identifier.' } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async args => readSyntheticRecord(profile, args),
  }))
  const policy: SdkEvaluationPolicy = {
    admit(agent) {
      const authorize = authorizationFor(profile)
      return ctx.alairaToolPolicy.admitEvaluation(agent, {
        actor: brandString<AuditActorId>('alaira-surface-lab-' + randomUUID()),
        origin: 'evaluation', signal: lifetime.signal, alive: () => !lifetime.signal.aborted,
        authorize: async (execution, effect) => authorize(execution, effect),
      })
    },
  }
  ctx.provide('sdkEvaluationPolicy', policy)
}
