/** Value helpers shared by core modules. */
/**
 * Freeze a value and everything reachable from its own enumerable properties, iteratively and once per object.
 * Abort signals are left untouched because freezing them would break their event dispatch.
 * @param value - value to freeze in place.
 * @returns the same value.
 */
export declare function deepFreeze<T>(value: T): T;
export declare function plainObject(value: unknown, keys: readonly string[], path: string): Record<string, unknown>;
