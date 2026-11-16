/** Maps a finished model call onto the existing content-free audit fact. */
import { createHash, randomUUID } from 'node:crypto'
import type { DriverAuditRecord, DriverAuditSink } from '@deepseek-ai/dsh-alaira-kernel-contracts'

interface AuditFactInput {
  operation: string
  actor: string
  origin: 'local' | 'remote' | 'evaluation'
  session?: string
  action: string
  policy: string
  phase: 'outcome'
  result: 'success' | 'failure' | 'cancelled' | 'unavailable'
}

/** Host audit already loaded in this process, if the plugin is enabled. */
export function driverAuditFromContext(ctx: object): DriverAuditSink | undefined {
  const audit = (ctx as { alairaAudit?: { append(fact: AuditFactInput): Promise<unknown> } }).alairaAudit
  if (!audit) return undefined
  return { append: record => audit.append(driverAuditFact(record)).then(() => undefined) }
}

/** Encode version, tokens and latency in the strict audit label. No prompt or path. */
export function driverAuditFact(record: DriverAuditRecord): AuditFactInput {
  const nativeIdentity = `${record.native.engine}/${record.native.version}`
  const policy = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(nativeIdentity)
    ? nativeIdentity
    : `model-runtime/sha256-${createHash('sha256').update(JSON.stringify(record.native)).digest('hex')}`
  const usage = record.usage
  const action = usage
    ? `model-call.i${usage.inputTokens}.o${usage.outputTokens}.ms${usage.latencyMs}`
    : 'model-call'
  return {
    operation: randomUUID(),
    actor: 'driver-audit',
    origin: record.origin,
    session: record.sessionId,
    action,
    policy,
    phase: 'outcome',
    result: record.phase === 'completed' ? 'success' : record.phase === 'failed' ? 'failure' : record.phase === 'cancelled' ? 'cancelled' : 'unavailable',
  }
}
