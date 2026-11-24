/**
 * Immutable harness profile revisions and the active-profile pointer, as promotion and rollback need them (ADR-D5).
 * File-backed implementations: `ModelHarnessProfileStore` and `ActiveHarnessPointer` in `userland/`.
 */
import type { ActivePointerRecord, ModelHarnessProfile } from '../userland/types.ts';
export interface ProfileStore {
    /** Profile by its digest; throws when unknown or tampered. */
    get(digest: string): Promise<ModelHarnessProfile>;
    /** Resolve an archived revision by digest, verifying its contents. */
    resolveByDigest(digest: string): Promise<ModelHarnessProfile>;
}
export interface ActiveProfilePointer {
    readonly active: ActivePointerRecord | null;
    /** Make a verified revision active; confirmed durable before returning. */
    activate(profileDigest: string, markDigest?: string): Promise<ActivePointerRecord>;
    /** Return to an earlier revision after a rollback decision. */
    restore(profileDigest: string, markDigest?: string): Promise<ActivePointerRecord>;
}
