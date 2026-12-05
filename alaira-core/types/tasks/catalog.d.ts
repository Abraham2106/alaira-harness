import type { TaskDefinition } from './types.ts';
/** Ordered set of versioned task definitions. */
export declare class TaskCatalog {
    #private;
    /** Deterministic hash over every `id@version:manifestHash` entry. */
    readonly hash: string;
    private readonly entries;
    private constructor();
    /**
     * Build a catalog, rejecting duplicate identities.
     * @param definitions Parsed definitions in any order.
     * @returns Frozen catalog sorted by task id and version.
     */
    static from(definitions: readonly TaskDefinition[]): TaskCatalog;
    /**
     * List every task in deterministic order.
     * @returns Frozen definitions.
     */
    list(): readonly TaskDefinition[];
    /**
     * Resolve one exact task revision.
     * @param id Task identity.
     * @param version Immutable task revision.
     * @returns Matching definition.
     */
    get(id: string, version: string): TaskDefinition;
}
/**
 * Load every `*.task.json` file from one directory.
 * @param directory Explicit task directory; recursion is intentionally unsupported.
 * @returns Catalog containing validated task definitions.
 */
export declare function loadTaskCatalog(directory: string): TaskCatalog;
