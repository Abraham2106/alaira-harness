/** Exact model identity for harness overlay selection; never inferred from display names alone. */
export type ModelIdentity = {
    readonly driverId: string;
    readonly modelId: string;
    /** Optional artifact revision when the driver exposes a stable digest. */
    readonly modelDigest?: string;
};
/** Relative path under the workspace and immutable SHA-256 of artifact bytes. */
export type UserlandArtifactRef = {
    readonly path: string;
    readonly digest: string;
};
/** Context admission preferences bounded by deployment policy (ContextPolicy ceilings). */
export type AllowedContextParams = {
    readonly maxInputBytes?: number;
    readonly maxEstimatedInputTokens?: number;
    readonly maxOutputTokens?: number;
};
/** Immutable harness overlay for one exact model identity. */
export type ModelHarnessProfile = {
    readonly version: 1;
    readonly identity: ModelIdentity;
    readonly revision: number;
    readonly artifacts: readonly UserlandArtifactRef[];
    readonly context: AllowedContextParams;
    /** Canonical SHA-256 over profile body bytes; assigned at parse time. */
    readonly digest: string;
};
export type ActivePointerRecord = {
    readonly version: 1;
    readonly profileDigest: string;
    readonly markDigest?: string;
    /** Last human-confirmed profile digest before the current activation. */
    readonly revertDigest?: string;
    /** Verification mark belonging to revertDigest, when that prior revision was marked. */
    readonly revertMarkDigest?: string;
};
export type ProfileMismatchReason = 'unknown-profile' | 'ambiguous-identity' | 'missing-artifact' | 'altered-artifact' | 'invalid-pointer';
/** Fail-closed resolution error; keeps the previous active pointer unchanged. */
export declare class ProfileMismatchError extends Error {
    readonly reason: ProfileMismatchReason;
    readonly code: "profile-mismatch";
    constructor(reason: ProfileMismatchReason, message: string);
}
