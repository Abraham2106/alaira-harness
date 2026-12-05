/** `personaPrefix` that `@deepseek-ai/dsh-sdk-app` sets on the `system-prompt` row. */
export declare const SDK_PERSONA_PREFIX = "You are a coding agent powered by the {{model}} model.";
export declare const MAX_CANONICAL_PROFILE_BYTES: number;
export declare const isDshPromptArtifactPath: (path: string) => boolean;
export interface ProfileArtifactRef {
    readonly path: string;
}
/**
 * Persona suffix for a profile: its prompt files in path order, each under a heading naming the file.
 * Throws when a prompt contains `{{` (the field interpolates strictly) or the total exceeds 32 KiB.
 */
export declare function profilePersonaSuffix(root: string, artifacts: readonly ProfileArtifactRef[]): string;
/** Bounded prompt fold on verified archive bytes, preserving path order and rejecting truncated projections. */
export declare function collectProfilePersonaSuffix(): {
    add(path: string, bytes: Buffer): void;
    finish(): string;
};
/** Cordis patch text (YAML; scalars written as JSON strings, which YAML accepts). */
export declare function profilePatchText(personaSuffix: string): string;
/** Write the patch for the profile materialized at `root`; returns the patch path. */
export declare function writeProfilePatch(root: string, artifacts: readonly ProfileArtifactRef[], path: string): Promise<string>;
/** Materialize a canonical prompt-only patch from an immutable host value inside this evaluation's root. */
export declare function writeCanonicalProfilePatch(root: string, text: string, signal: AbortSignal): Promise<string>;
