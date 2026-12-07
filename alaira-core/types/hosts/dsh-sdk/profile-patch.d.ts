/**
 * Declarative harness components a profile may carry beside its prompts, in `userland/harness/components.json`.
 * The list is closed: each component can only remove context or narrow the tool surface the model sees, never add a
 * plugin, a tool or an authority. The audit, the tool policy and the locked bridge are outside the profile.
 *   contextBoundary: drop context inherited from the workspace: instructions (AGENTS.md) and skills found on disk.
 *     The tool list is untouched (the `skill` tool and skills bundled with DSH stay); narrowing tools is `tools`.
 *   tools: the only model-visible tools, a non-empty subset of read/glob/grep.
 *   systemPrompt: keep the deployment persona and workspace tool guidance. The minimal prompt disables optional
 *     SDK contributors, including non-read tool plugins, so it requires an explicit read/glob/grep tool surface.
 */
export declare const HARNESS_COMPONENTS_PATH = "userland/harness/components.json";
export interface HarnessComponents {
    readonly contextBoundary?: true;
    readonly tools?: readonly string[];
    readonly systemPrompt?: 'minimal';
}
/** Parse and canonicalize components. For a round change, pass its validated base to check the effective tool surface. */
export declare function parseHarnessComponents(value: unknown, base?: HarnessComponents): HarnessComponents;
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
export declare function profilePatchText(personaSuffix: string, raw?: HarnessComponents): string;
/** Write the patch for the profile materialized at `root`; returns the patch path. */
export declare function writeProfilePatch(root: string, artifacts: readonly ProfileArtifactRef[], path: string): Promise<string>;
/** Materialize a canonical prompt-only patch from an immutable host value inside this evaluation's root. */
export declare function writeCanonicalProfilePatch(root: string, text: string, signal: AbortSignal): Promise<string>;
