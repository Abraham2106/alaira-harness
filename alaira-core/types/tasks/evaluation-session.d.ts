/** Confined workspace session contract; implementations must keep one durable `/work` tree. */
export interface EvaluationWorkspaceSession {
    /** Read fixture or candidate file bytes from the session workspace. */
    readFile(path: string, signal?: AbortSignal): Promise<string | undefined>;
    /** Write a bounded candidate file into the session workspace. */
    writeFile(path: string, text: string, signal?: AbortSignal): Promise<void>;
    /** Remove the confined container when backed by Docker; clear the native map otherwise. */
    close(): Promise<{
        cleanupConfirmed: boolean;
        container?: string;
    }>;
}
