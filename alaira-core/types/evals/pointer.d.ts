/** Read a value using an RFC 6901 JSON Pointer; malformed or missing paths return undefined. */
export declare function readPointer(value: unknown, pointer: string): unknown;
