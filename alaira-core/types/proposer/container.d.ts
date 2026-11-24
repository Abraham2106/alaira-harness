import { type PreparedProposerRoot } from './root.ts';
export interface ProposerContainerConfig {
    /** Absolute Docker CLI path. */
    readonly executable: string;
    /** Locally present image pinned by digest. */
    readonly image: string;
}
export interface ProposerContainerResult {
    readonly exitCode: number | null;
    readonly interruption: 'deadline' | 'cancelled' | 'output-limit' | null;
    /** Bounded stdout, for diagnostics only; never parsed as a draft. */
    readonly stdout: string;
    /** Files the proposer wrote to `out/`, by name. */
    readonly output: Readonly<Record<string, string>>;
}
/** Mount point of the proposer root inside the container. */
export declare const PROPOSER_MOUNT = "/proposer";
/** Docker arguments for one proposer run; exposed so tests can assert the confinement flags. */
export declare function proposerContainerArgs(config: ProposerContainerConfig, prepared: PreparedProposerRoot, command: readonly string[]): string[];
/** Run `command` in the proposer container and collect `out/`. */
export declare function runProposerContainer(config: ProposerContainerConfig, prepared: PreparedProposerRoot, command: readonly string[], options: {
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
}): Promise<ProposerContainerResult>;
