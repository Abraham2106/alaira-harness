/**
 * Immutable harness profile revisions and the active-profile pointer, as promotion and rollback need them (ADR-D5).
 * File-backed implementations: `ModelHarnessProfileStore` and `ActiveHarnessPointer` in `userland/`.
 */
import type { LedgerStore } from './ledger-store.ts'
import type { ActivePointerRecord, ModelHarnessProfile } from '../userland/types.ts'

export interface ProfileStore {
  /** Profile by its digest; throws when unknown or tampered. */
  get(digest: string): Promise<ModelHarnessProfile>
  /** Resolve an archived revision by digest, verifying its contents. */
  resolveByDigest(digest: string): Promise<ModelHarnessProfile>
  /** Optional host barrier for a revision about to be referenced by a durable ledger or pointer. */
  resolveForPublication?(digest: string): Promise<ModelHarnessProfile>
}

/** Host-only preconditions evaluated at the pointer write, after archive verification. */
export interface PointerPublication {
  readonly ledger: Pick<LedgerStore, 'holdCurrentTip'>
  readonly expectedTip: string
  readonly expectedActive?: ActivePointerRecord | null
}

export interface ActiveProfilePointer {
  /** Read the canonical pointer, not this client's last confirmed projection. */
  readCurrent(): ActivePointerRecord | null
  readonly active: ActivePointerRecord | null
  /** Make a verified revision active; confirmed durable before returning. */
  activate(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord>
  /** Return to an earlier revision after a rollback decision. */
  restore(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord>
}

/** Portable stores still verify the archived revision even without a physical storage barrier. */
export function resolvePublicationProfile(store: ProfileStore, digest: string): Promise<ModelHarnessProfile> {
  return store.resolveForPublication ? store.resolveForPublication(digest) : store.resolveByDigest(digest)
}
