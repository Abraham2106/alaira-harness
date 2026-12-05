import type { ActiveProfilePointer, PointerPublication } from '../stores/profile-store.ts';
import type { ActivePointerRecord, ModelHarnessProfile } from './types.ts';
import type { ModelHarnessProfileStore } from './profile-store.ts';
/** Durable active harness profile pointer with confirmed activate and revert. */
export declare class ActiveHarnessPointer implements ActiveProfilePointer {
    private readonly path;
    private readonly store;
    private state;
    private constructor();
    static open(path: string, store: ModelHarnessProfileStore): Promise<ActiveHarnessPointer>;
    get active(): ActivePointerRecord | null;
    /** Read the current pointer record from the canonical path. */
    readCurrent(): ActivePointerRecord | null;
    /** Load the active profile after integrity verification. */
    activeProfile(): Promise<ModelHarnessProfile | null>;
    /**
     * Atomically activate a verified archive, optionally under a current ledger reservation.
     * @param profileDigest Archived profile identity.
     * @param markDigest Exact verification mark, if this is a gate promotion.
     * @param publication Preconditions for a gate-owned pointer write.
     * @returns The record published by this operation.
     */
    activate(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord>;
    /** Restore the last confirmed profile only if the observed pointer remains unchanged. */
    revert(): Promise<ActivePointerRecord>;
    /**
     * Restore an exact archived state after a durable host rollback decision; removes undo history.
     * @param profileDigest Previously confirmed revision, verified before the atomic pointer write.
     * @param markDigest Its existing verification mark, when known; never a new acceptance.
     * @param publication Preconditions for a gate-owned pointer write.
     * @returns The restored state; repeating the same restore does not create a reverse rollback target.
     */
    restore(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord>;
    private restored;
    private mutate;
    private publish;
    private validateActive;
}
/** Stable pointer filename for one canonical identity key. */
export declare function pointerPath(storeRoot: string, identityKey: string): string;
