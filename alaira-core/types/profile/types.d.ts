/** Version 1 harness profile: declared editable surfaces and fixed loadout names only. */
export type DiffBudget = {
    readonly maxFilesChanged: number;
    readonly maxDiffBytes: number;
    readonly maxFileBytes: number;
};
export type KernelIntegrityFile = {
    readonly path: string;
    readonly digest: string;
};
export type KernelIntegritySpec = {
    readonly files: readonly KernelIntegrityFile[];
};
export type HarnessProfile = {
    readonly version: 1;
    readonly id: string;
    readonly surfaces: readonly string[];
    readonly fixed: {
        readonly prompts: readonly string[];
        readonly tools: readonly string[];
        readonly guards: readonly string[];
    };
    readonly budget: DiffBudget;
    /**
     * Opt into the skills surface: evaluators that support it project `userland/skills/<name>/SKILL.md` as skills
     * (DSH: runtime skills). Absent means prompts only, and the manifest digest is unchanged.
     */
    readonly skillSurface?: true;
    readonly integrity?: KernelIntegritySpec;
    /** Host-only root for integrity verification; excluded from manifest digest. */
    readonly integrityRoot?: string;
};
/** Loaded profile plus canonical SHA-256 over Σ and B. */
export type SurfaceManifest = HarnessProfile & {
    readonly digest: string;
};
export type CandidateChangedFile = {
    readonly relativePath: string;
    readonly diffBytes: number;
};
export type HarnessEditDecision = {
    readonly decision: 'allow';
} | {
    readonly decision: 'deny';
    readonly path: string;
};
export type CandidateDiffDecision = {
    readonly decision: 'allow';
} | {
    readonly decision: 'deny';
    readonly reason: string;
    readonly path?: string;
};
