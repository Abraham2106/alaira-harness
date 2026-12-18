/**
 * Declarative harness components a profile may carry beside its prompts, in `userland/harness/components.json`.
 * The list is closed. A component either removes context or narrows the tool surface the model sees, or (a "help"
 * component) turns on a fixed host plugin that adds plugin-authored text to the model's context. None adds a tool or
 * an authority, and none chooses a plugin or its text. The audit, the tool policy and the locked bridge are outside
 * the profile.
 *   contextBoundary: drop context inherited from the workspace: instructions (AGENTS.md) and skills found on disk.
 *     The tool list is untouched (the `skill` tool and skills bundled with DSH stay); narrowing tools is `tools`.
 *   tools: the only model-visible tools, a non-empty subset of read/glob/grep.
 *   systemPrompt: keep the deployment persona and workspace tool guidance. The minimal prompt disables optional
 *     SDK contributors, including non-read tool plugins, so it requires an explicit read/glob/grep tool surface.
 *   budgetMeter: before each model request, a note with the task's metered input tokens against the campaign's
 *     per-task budget (`hosts-patches/budget-meter.mjs`). The budget is host knowledge: the canonical patch carries
 *     no number and the host adds it when it materializes the patch. A campaign without a budget refuses the component.
 *   exitCheck: once per task, when the turn would end on a final answer, a fixed verification reminder and one more
 *     step (`hosts-patches/exit-check.mjs`).
 * Each help row names its plugin's sha256, and the plugin refuses to load with other bytes, so the patch text (the
 * evaluated profile's identity in replay keys and evidence) pins the exact text the model can be shown. The canonical
 * text names the plugin by its repo-relative path, so the identity does not depend on where the checkout lives; only
 * the materialized patch DSH loads names the absolute path.
 */
export declare const HARNESS_COMPONENTS_PATH = "userland/harness/components.json";
export interface HarnessComponents {
    readonly contextBoundary?: true;
    readonly tools?: readonly string[];
    readonly systemPrompt?: 'minimal';
    readonly budgetMeter?: true;
    readonly exitCheck?: true;
}
/** What each component does, in canonical key order: fixed text the proposer can be shown. */
export declare const HARNESS_COMPONENT_DESCRIPTIONS: Readonly<Record<keyof HarnessComponents, string>>;
/** Host facts the canonical patch cannot carry, added when the patch is materialized for one evaluation. */
export interface ProfileHostLimits {
    /** The campaign's per-task input-token budget (`run.taskTokenBudget`); budgetMeter requires it. */
    readonly inputTokenBudget?: number;
}
/** Parse and canonicalize components. For a round change, pass its validated base to check the effective tool surface. */
export declare function parseHarnessComponents(value: unknown, base?: HarnessComponents): HarnessComponents;
/** `personaPrefix` that `@deepseek-ai/dsh-sdk-app` sets on the `system-prompt` row. */
export declare const SDK_PERSONA_PREFIX = "You are a coding agent powered by the {{model}} model.";
export declare const MAX_CANONICAL_PROFILE_BYTES: number;
export declare const isDshPromptArtifactPath: (path: string) => boolean;
export declare const isDshSkillArtifactPath: (path: string) => boolean;
/** One profile skill as DSH registers it: the SKILL.md frontmatter name and description, and the body. */
export interface ProfileSkill {
    readonly name: string;
    readonly description: string;
    readonly content: string;
}
/** Which optional DSH surfaces a profile may carry beside prompts. Default: prompts only. */
export interface DshProfileSurface {
    readonly skills?: boolean;
    /** The campaign sets `run.taskTokenBudget`, so `budgetMeter` has a budget to show. Without it the component is refused. */
    readonly taskTokenBudget?: boolean;
}
/**
 * Parse `userland/skills/<name>/SKILL.md`. The accepted format is a strict subset of DSH's own: a frontmatter block
 * with exactly `name` (equal to the directory) and a one-line `description`, then the markdown body. No other keys,
 * so a skill cannot declare tools, invocation changes or resources.
 */
export declare function parseDshSkillFile(path: string, bytes: Buffer | string): ProfileSkill;
/** Why the DSH projection would not carry this artifact, or `undefined` when it does. Proposer and evaluator share it. */
export declare function dshArtifactRejection(path: string, bytes: Buffer | string | undefined, surface?: DshProfileSurface): string | undefined;
/** Bounded skill fold: name order, at most 8 skills and 16 KiB of SKILL.md bytes. Errors surface at `finish`. */
export declare function collectProfileSkills(): {
    add(path: string, bytes: Buffer): void;
    finish(): readonly ProfileSkill[];
};
/**
 * The skills a canonical profile patch registers (empty when it has none). Only the skills row is read and validated;
 * whether the rest of the text is canonical is `writeCanonicalProfilePatch`'s check.
 */
export declare function canonicalProfileSkills(text: string): readonly ProfileSkill[];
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
export declare function profilePatchText(personaSuffix: string, raw?: HarnessComponents, skills?: readonly ProfileSkill[]): string;
/**
 * The whole DSH projection of a profile, folded exactly as the evaluator does: prompts, opted-in skills (with their
 * 8-skill and 16 KiB caps) and components, rendered by `profilePatchText`. `finish` throws when any of it is refused.
 * Without skills or components the text is the prompt-only patch, byte for byte.
 */
export declare function collectDshProfile(surface?: DshProfileSurface): {
    add(path: string, bytes: Buffer): void;
    finish(): string;
};
/** Why the evaluator would refuse to project this whole profile, or `undefined` when it would. Proposer and evaluator share it. */
export declare function dshProfileRejection(files: Iterable<readonly [string, Buffer | string]>, surface?: DshProfileSurface): string | undefined;
/** Write the patch for the profile materialized at `root`; returns the patch path. */
export declare function writeProfilePatch(root: string, artifacts: readonly ProfileArtifactRef[], path: string): Promise<string>;
/**
 * Materialize a canonical prompt-only patch from an immutable host value inside this evaluation's root. Without help
 * components the written bytes are `text`; with them the help rows name the plugin's absolute path and carry `host`'s
 * budget, which the canonical text never holds. budgetMeter without a budget is refused here as well as on the proposer surface.
 */
export declare function writeCanonicalProfilePatch(root: string, text: string, signal: AbortSignal, host?: ProfileHostLimits): Promise<string>;
