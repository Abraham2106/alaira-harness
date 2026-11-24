import type { ActiveProfilePointer } from '../stores/profile-store.ts';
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
    /** Load the active profile after integrity verification. */
    activeProfile(): Promise<ModelHarnessProfile | null>;
    /** Atomically activate a profile digest, optionally binding a verification mark. */
    activate(profileDigest: string, markDigest?: string): Promise<ActivePointerRecord>;
    /** Restore the last confirmed profile digest before the current activation. */
    revert(): Promise<ActivePointerRecord>;
    /**
     * Restore an exact archived state after a durable host rollback decision; removes undo history.
     * @param profileDigest Previously confirmed revision, verified before the atomic pointer write.
     * @param markDigest Its existing verification mark, when known; never a new acceptance.
     * @returns The restored state; repeating the same restore does not create a reverse rollback target.
     */
    restore(profileDigest: string, markDigest?: string): Promise<ActivePointerRecord>;
    private validateActive;
}
/** Stable pointer filename for one canonical identity key. */
export declare function pointerPath(storeRoot: string, identityKey: string): string;
