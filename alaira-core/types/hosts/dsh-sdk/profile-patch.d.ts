/** `personaPrefix` that `@deepseek-ai/dsh-sdk-app` sets on the `system-prompt` row. */
export declare const SDK_PERSONA_PREFIX = "You are a coding agent powered by the {{model}} model.";
export interface ProfileArtifactRef {
    readonly path: string;
}
/**
 * Persona suffix for a profile: its prompt files in path order, each under a heading naming the file.
 * Throws when a prompt contains `{{` (the field interpolates strictly) or the total exceeds 32 KiB.
 */
export declare function profilePersonaSuffix(root: string, artifacts: readonly ProfileArtifactRef[]): string;
/** Cordis patch text (YAML; scalars written as JSON strings, which YAML accepts). */
export declare function profilePatchText(personaSuffix: string): string;
/** Write the patch for the profile materialized at `root`; returns the patch path. */
export declare function writeProfilePatch(root: string, artifacts: readonly ProfileArtifactRef[], path: string): Promise<string>;
