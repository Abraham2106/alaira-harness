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

export function apply(ctx: Context, config: { profile: unknown; proposalEvidence?: string }) {
  const profile = parseSurfaceProfile(config.profile)
  const proposalEvidence = config.proposalEvidence
  if (proposalEvidence !== undefined && (typeof proposalEvidence !== 'string' || proposalEvidence.length > 1024)) {
    throw new Error('Invalid host-side held-in evidence')
  }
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
  if (proposalEvidence !== undefined) {
    ctx.tools.register(defineTool({
      name: 'alaira_read_held_in',
      description: 'Read one protected held-in failure summary. No held-out records are available.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: async () => proposalEvidence,
    }))
  }
  const policy: SdkEvaluationPolicy = {
    admit(agent) {
      const authorize = authorizationFor(profile)
      let evidenceToken: unknown
      return ctx.alairaToolPolicy.admitEvaluation(agent, {
        actor: brandString<AuditActorId>('alaira-surface-lab-' + randomUUID()),
        origin: 'evaluation', signal: lifetime.signal, alive: () => !lifetime.signal.aborted,
        authorize: async (execution, effect) => {
          if (proposalEvidence === undefined) return authorize(execution, effect)
          if (execution.name !== 'alaira_read_held_in' || effect !== 'read-only' || execution.parent !== undefined
            || execution.signal.aborted || execution.arguments === null || typeof execution.arguments !== 'object'
            || Array.isArray(execution.arguments) || Object.keys(execution.arguments).length !== 0) return false
          evidenceToken ??= execution.token
          return evidenceToken === execution.token
        },
      })
    },
  }
  ctx.provide('sdkEvaluationPolicy', policy)
}
