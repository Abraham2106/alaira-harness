import type { ProfileStore } from '../stores/profile-store.ts';
import type { ModelHarnessProfile, ModelIdentity } from './types.ts';
/** Canonical body used for profile digest (excludes the digest field). */
export declare function profilePayload(profile: Omit<ModelHarnessProfile, 'digest'>): Record<string, unknown>;
export declare function computeProfileDigest(profile: Omit<ModelHarnessProfile, 'digest'>): string;
/** Parse profile JSON and attach canonical digest. */
export declare function parseModelHarnessProfile(value: unknown): ModelHarnessProfile;
export declare function identityKey(identity: ModelIdentity): string;
export declare function identitiesEquivalent(left: ModelIdentity, right: ModelIdentity): boolean;
export declare function sha256File(absolutePath: string): Promise<string>;
/** Verify every declared artifact exists under workspaceRoot with the expected digest. */
export declare function verifyUserlandArtifacts(profile: ModelHarnessProfile, workspaceRoot: string): Promise<void>;
/** Durable immutable store of model harness profiles keyed by digest and identity. */
export declare class ModelHarnessProfileStore implements ProfileStore {
    readonly root: string;
    readonly workspaceRoot: string;
    private index;
    private constructor();
    static open(root: string, workspaceRoot: string): Promise<ModelHarnessProfileStore>;
    private revisionPath;
    get(digest: string): Promise<ModelHarnessProfile>;
    /**
     * Archive exact artifact bytes and persist a revision before indexing its model identity.
     * @param value Profile JSON whose declared artifact digests must match the source bytes.
     * @param sourceRoot Explicit candidate source; absent uses this store's authoring workspace.
     * @returns Registered immutable revision, independent of subsequent authoring edits.
     */
    register(value: unknown, sourceRoot?: string): Promise<ModelHarnessProfile>;
    /** Retain an evaluated candidate's exact bytes without changing identity resolution or activation. */
    archive(value: unknown, sourceRoot?: string): Promise<ModelHarnessProfile>;
    /** Resolve by exact identity; unknown or ambiguous identities fail closed. */
    resolve(identity: ModelIdentity): Promise<ModelHarnessProfile>;
    resolveByDigest(digest: string): Promise<ModelHarnessProfile>;
    /**
     * Materialize one archived revision for an operation and remove that owned snapshot afterward.
     * @param digest Exact archived profile revision.
     * @param parent Absolute host-owned directory for disposable snapshots.
     * @param body Operation borrowing the isolated root and verified profile; failures also trigger cleanup.
     * @returns The operation result after snapshot cleanup has completed.
     */
    withSnapshot<T>(digest: string, parent: string, body: (root: string, profile: ModelHarnessProfile) => Promise<T>): Promise<T>;
    private verifyBytes;
    private readArtifact;
    private verifyArchive;
    private listByLooseIdentity;
    listDigests(): Promise<string[]>;
}
