import type { ModelHarnessProfile } from './types.ts';
/** Tool classes approved by the host ToolPolicy; skills may not exceed this set. */
export type ToolPolicyClasses = Readonly<Record<string, ToolEffect>>;
export type ToolEffect = 'read-only' | 'workspace-write' | 'network' | 'process' | 'admin';
/** Minimal system-prompt registry surface used to mount verified prompt overlays. */
export interface SystemPromptOverlayRegistry {
    /** A throwing registration leaves no effect; a successful one returns its disposer. */
    section(entry: {
        readonly name: string;
        readonly order: number;
        readonly text: string;
    }): () => void;
}
/** Minimal skill catalog surface; full Cordis wiring may adapt this at integration time. */
export interface SkillOverlayRegistry {
    /** A throwing registration leaves no effect; a successful one returns its disposer. */
    publish(entry: {
        readonly name: string;
        readonly description: string;
        readonly digest: string;
        readonly grantedTools: readonly string[];
    }): () => void;
}
export type UserlandOverlayContext = {
    readonly systemPrompt?: SystemPromptOverlayRegistry;
    readonly skills?: SkillOverlayRegistry;
};
export type LoadedUserlandOverlay = {
    readonly sections: readonly {
        readonly name: string;
        readonly path: string;
        readonly digest: string;
    }[];
    readonly skills: readonly {
        readonly name: string;
        readonly description: string;
        readonly path: string;
        readonly digest: string;
        readonly grantedTools: readonly string[];
    }[];
    readonly dispose: () => void;
};
/**
 * Verify digest-bound artifacts and register prompt sections and skills on optional registries.
 * Skills never grant tools outside the supplied ToolPolicy class map.
 */
export declare function loadUserlandOverlays(ctx: UserlandOverlayContext, profile: ModelHarnessProfile, workspaceRoot: string, policyClasses: ToolPolicyClasses): Promise<LoadedUserlandOverlay>;
