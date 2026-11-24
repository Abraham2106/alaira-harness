export declare class GpuLockError extends Error {
    readonly holder: GpuLockOwner | null;
    constructor(holder: GpuLockOwner | null, message: string);
}
export interface GpuLockOwner {
    readonly pid: number;
    readonly purpose: string;
    readonly since: string;
    /** Distinguishes two locks taken by the same process. */
    readonly token: string;
}
export interface GpuLock {
    readonly path: string;
    readonly owner: GpuLockOwner;
    release(): void;
}
/**
 * Take the lock or throw `GpuLockError` naming the current holder. A stale lock (dead owner) is replaced once.
 * @param isAlive Injected for tests.
 */
export declare function acquireGpuLock(path: string, purpose: string, isAlive?: (pid: number) => boolean): GpuLock;
