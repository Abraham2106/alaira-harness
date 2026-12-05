import type { ProfileStore } from '../stores/profile-store.ts';
import type { ModelHarnessProfile, ModelIdentity, UserlandArtifactRef } from './types.ts';
/** Canonical body used for profile digest (excludes the digest field). */
export declare function profilePayload(profile: Omit<ModelHarnessProfile, 'digest'>): Record<string, unknown>;
export declare function computeProfileDigest(profile: Omit<ModelHarnessProfile, 'digest'>): string;
/** Parse profile JSON and attach canonical digest. */
export declare function parseModelHarnessProfile(value: unknown): ModelHarnessProfile;
export declare function identityKey(identity: ModelIdentity): string;
export declare function identitiesEquivalent(left: ModelIdentity, right: ModelIdentity): boolean;
export declare function sha256File(absolutePath: string): Promise<string>;
/**
 * Return the bytes verified for one userland file, without reopening it after verification.
 * @param root Resolved, host-owned workspace root.
 * @param artifact Exact relative artifact path and digest.
 * @returns The verified bytes, with no shared archive mutation.
 */
export declare function readVerifiedUserlandArtifact(root: string, artifact: UserlandArtifactRef): Promise<Buffer>;
/** Verify every declared artifact exists under workspaceRoot with the expected digest. */
export declare function verifyUserlandArtifacts(profile: ModelHarnessProfile, workspaceRoot: string): Promise<void>;
/** Durable immutable store of model harness profiles keyed by digest and identity. */
export declare class ModelHarnessProfileStore implements ProfileStore {
    #private;
    readonly root: string;
    readonly workspaceRoot: string;
    private constructor();
    static open(root: string, workspaceRoot: string): Promise<ModelHarnessProfileStore>;
    private readIdentityIndex;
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
    /** Fold only verified artifact bytes, in profile order, without rereading the candidate after archiving.
     * The host reducer must keep its intermediate projection private until the revision is published.
     */
    archiveWithProjection<T>(value: unknown, sourceRoot: string, projection: T, reduce?: (accumulator: T, artifact: UserlandArtifactRef, bytes: Buffer) => T): Promise<{
        profile: ModelHarnessProfile;
        projection: T;
    }>;
    /** Resolve by exact identity; unknown or ambiguous identities fail closed. */
    resolve(identity: ModelIdentity): Promise<ModelHarnessProfile>;
    resolveByDigest(digest: string): Promise<ModelHarnessProfile>;
    /**
     * Confirm an archive before publishing a durable reference. On hosts with POSIX directory sync, flush both
     * data and names. The cached barrier applies only to the last verified immutable revision; each caller still
     * revalidates bytes. Owners must not replace names outside the immutable archive protocol.
     */
    resolveForPublication(digest: string): Promise<ModelHarnessProfile>;
    private archivedRevision;
    /**
     * Materialize one archived revision for an operation and remove that owned snapshot afterward.
     * @param digest Exact archived profile revision.
     * @param parent Absolute host-owned directory for disposable snapshots.
     * @param body Operation borrowing the isolated root and verified profile; failures also trigger cleanup.
     * @returns The operation result after snapshot cleanup has completed.
     */
    withSnapshot<T>(digest: string, parent: string, body: (root: string, profile: ModelHarnessProfile) => Promise<T>): Promise<T>;
    /** Fold every verified artifact without materializing a writable snapshot. The host reducer must keep
     * its intermediate value private until this promise resolves, including when its projection is full.
     */
    reduceVerifiedArtifacts<T>(digest: string, initial: T, reduce: (accumulator: T, artifact: UserlandArtifactRef, bytes: Buffer) => T): Promise<T>;
    private missingArtifact;
    private openArtifact;
    private readArtifact;
    private readOpenedArtifact;
    /** A verify-only path does not retain large artifact bodies in memory. */
    private verifyArchivedDigest;
    private verifyArchive;
    private listByLooseIdentity;
    listDigests(): Promise<string[]>;
}
