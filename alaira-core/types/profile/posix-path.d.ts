/** Reject absolute paths, backslashes, and empty, dot, or parent segments — no filesystem access. */
export declare function assertRelativePosixPrefix(value: string, path: string): void;
/** True when `path` equals the surface prefix or is a file beneath it (not a sibling prefix). */
export declare function pathWithinSurface(path: string, surface: string): boolean;
