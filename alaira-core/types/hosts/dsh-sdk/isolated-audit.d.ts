export interface DshIsolatedAuditDeployment {
    readonly auditModule: string;
    readonly policyModule: string;
    readonly lockedBridge: string;
    readonly sdkServer: string;
    readonly revision: string;
    readonly maxRecords: number;
    /**
     * Exact tool names the bridge may authorize, by effect class. Absent means none: every tool call is denied.
     * Evaluation origin forbids `process` and `network` in tool-policy, so only these two classes are accepted here.
     * When at least one tool is read-only, an evaluation whose canonical profile registers skills also gets `skill`
     * as read-only (see `prepare`); that grant is not part of the fingerprint.
     */
    readonly classes?: Readonly<Record<string, 'read-only' | 'workspace-write'>>;
    /**
     * Per-evaluation input-token budget written into the bridge's config. Only a bridge that enforces it (workspace
     * policy v3) stops the turn; with another one the runtime sees a request dispatched past the budget and fails the
     * evaluation. Enters the fingerprint only when set.
     */
    readonly inputTokenBudget?: number;
}
export declare class IsolatedDshPolicyAudit {
    #private;
    readonly fingerprint: string;
    constructor(entry: string, config: DshIsolatedAuditDeployment, launchPatches?: readonly string[]);
    /** Whether the deployment classifies at least one read-only tool, so task fixtures can be read without a violation. */
    get readsFiles(): boolean;
    prepare(root: string, candidate: readonly string[], signal: AbortSignal, canonicalProfile?: string): Promise<readonly string[]>;
}
