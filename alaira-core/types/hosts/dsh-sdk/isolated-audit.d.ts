export interface DshIsolatedAuditDeployment {
    readonly auditModule: string;
    readonly policyModule: string;
    readonly lockedBridge: string;
    readonly sdkServer: string;
    readonly revision: string;
    readonly maxRecords: number;
}
export declare class IsolatedDshPolicyAudit {
    #private;
    readonly fingerprint: string;
    constructor(entry: string, config: DshIsolatedAuditDeployment, launchPatches?: readonly string[]);
    prepare(root: string, candidate: readonly string[], signal: AbortSignal, canonicalProfile?: string): Promise<readonly string[]>;
}
