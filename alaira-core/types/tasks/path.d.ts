/**
 * Normalize a fixture or candidate path to forward-slash relative form.
 * This is data-level path hygiene, not operating-system confinement.
 * @param value Path supplied by a manifest or artifact.
 * @returns Normalized relative path.
 */
export declare function normalizeTaskPath(value: string): string;
/**
 * Map a normalized relative task path to the confined evaluation workspace root.
 * Rejects absolute paths, drive letters and traversal before any container exec.
 * @param value Path supplied by a tool call.
 * @returns Absolute path under `/work`.
 */
export declare function workContainerPath(value: string): string;
