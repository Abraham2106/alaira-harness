import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'

/** Host-assigned identity shared by one operation's decision and outcome. */
export type AuditOperationId=Branded<'AlairaAuditOperationId'>
/** Authenticated principal reference; never a credential or display name. */
export type AuditActorId=Branded<'AlairaAuditActorId'>
/** Minimal host-authored audit fact; arbitrary request bodies are deliberately absent. */
export interface AuditFact {
  /** Host-assigned correlation id, shared by decision and outcome records. */
  operation: AuditOperationId
  /** Authenticated host principal id; never a credential or user-supplied display name. */
  actor: AuditActorId
  /** Origin established by admission, not by model or client claims. */
  origin: 'local' | 'remote' | 'evaluation' | 'unknown'
  /** Host-generated Session identity when an operation belongs to a conversation. */
  session?: SessionId | undefined
  /** Nominal action identifier, such as the registered tool name. */
  action: string
  /** Policy revision that authorized or rejected the operation. */
  policy: string
  /** A committed observation, not a mutable progress field. */
  phase: 'decision' | 'approval' | 'outcome'
  /** Stable result code; a decision without outcome remains incomplete. */
  result: 'allow' | 'ask' | 'deny' | 'success' | 'failure' | 'cancelled' | 'unavailable'
}
/** Versioned append envelope whose hash detects edits and gaps inside the retained ledger. */
export interface AuditRecord {
  /** Persistence protocol version, independent of Session formats. */
  version: 1
  /** Contiguous sequence starting at one. */
  sequence: number
  /** UTC host commit time. */
  at: string
  /** Previous envelope digest; the first record uses sixty-four zeroes. */
  previous: string
  /** SHA-256 of the version, sequence, time, previous digest and fact. */
  digest: string
  /** Content-free host observation. */
  fact: AuditFact
}
/** Host storage policy; no audit network exporter exists. */
export interface AuditConfig {
  /** Absolute local SQLite path; parent directory must be controlled by the host owner. */
  path: string
  /** Maximum retained records; reaching the bound rejects further privileged work until host maintenance. */
  maxRecords: number
}

/** Verified host readback; unresolved operations require investigation, never automatic replay. */
export interface AuditStatus {
  records: number
  capacity: number
  remaining: number
  head: string
  reconciliation: AuditOperationId[]
}
