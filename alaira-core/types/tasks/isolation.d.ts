import type { EvaluationWorkspaceSession } from './evaluation-session.ts';
import type { IsolatedResult, IsolationConfig } from './types.ts';
/** One task-scoped container that keeps `/work` across multiple confined exec calls. */
export declare class DockerEvaluationSession implements EvaluationWorkspaceSession {
    private readonly config;
    private readonly container;
    private closed;
    private constructor();
    /** Open a confined session and seed read-only fixture files into `/work`. */
    static open(config: IsolationConfig, fixtures: Readonly<Record<string, string>>, signal?: AbortSignal, reserve?: (name: string) => void | Promise<void>): Promise<DockerEvaluationSession>;
    private static scrubUnknownCreate;
    /** Host-side Docker stdio process specification with the SDK's isolated home and native-loader settings. */
    sdkStdioProcess(executable: string, args: readonly string[]): {
        command: string;
        args: string[];
        env: NodeJS.ProcessEnv;
    };
    /** Execute a shell script in the pinned session; paths must stay under `/work`. */
    exec(script: string, signal?: AbortSignal, timeoutMs?: number): Promise<Omit<IsolatedResult, 'container' | 'cleanupConfirmed'>>;
    readFile(path: string, signal?: AbortSignal): Promise<string | undefined>;
    writeFile(path: string, text: string, signal?: AbortSignal): Promise<void>;
    close(): Promise<{
        cleanupConfirmed: boolean;
        container?: string;
    }>;
}
/** Executes candidate scripts in pinned disposable containers, never in the host shell. */
export declare class DockerEvaluationRunner {
    private readonly config;
    /** Host configuration included in evaluator identity; contains no credentials. */
    get executionIdentity(): Readonly<IsolationConfig>;
    constructor(config: IsolationConfig);
    /** Open a workspace for file and Git tools. Docker when the image is present; otherwise native map. */
    openSession(fixtures: Readonly<Record<string, string>>, signal?: AbortSignal, reserve?: (name: string) => void | Promise<void>): Promise<EvaluationWorkspaceSession>;
    /** Execute a script without host mounts, credentials, network or GPU access.
     * @param script Container shell input; never interpreted by the host or as Docker options.
     * @param signal Cancellation is followed by removal of the exact owned container.
     * @param timeoutMs Deadline from 1 to 120000 milliseconds; cleanup has an independent bounded grace.
     * @param reserve Host callback durably records the range identity before creation; rejection prevents dispatch.
     * @returns Actual output and exit; uncertain cleanup quarantines instead of releasing ownership.
     */
    run(script: string, signal?: AbortSignal, timeoutMs?: number, reserve?: (name: string) => void | Promise<void>): Promise<IsolatedResult>;
    private unknownCreation;
}
