/**
 * Small runtime validator with static type inference, covering the subset of a zod-style API the core needs.
 * Parsing never coerces: values either match exactly or `parse` throws `SchemaError`. Strict objects reject
 * unknown keys and are rebuilt in declaration order, so digests over parsed records are stable regardless of
 * the key order an untrusted writer used.
 */
export interface SchemaIssue {
    readonly path: readonly (string | number)[];
    readonly message: string;
}
export declare class SchemaError extends Error {
    readonly issues: readonly SchemaIssue[];
    constructor(issues: readonly SchemaIssue[]);
}
export type SafeParseResult<T> = {
    readonly success: true;
    readonly data: T;
} | {
    readonly success: false;
    readonly error: SchemaError;
};
type Path = readonly (string | number)[];
/** Validate and return the normalized output; append issues instead of throwing. */
type Run = (value: unknown, path: Path, issues: SchemaIssue[]) => unknown;
export declare class Schema<T> {
    /** Marker for type inference only; never read at runtime. */
    readonly _type: T;
    readonly isOptional: boolean;
    protected readonly run: Run;
    constructor(run: Run, isOptional?: boolean);
    /** @internal Validate one nested value. */
    apply(value: unknown, path: Path, issues: SchemaIssue[]): unknown;
    parse(value: unknown): T;
    safeParse(value: unknown): SafeParseResult<T>;
    optional(): Schema<T | undefined>;
    /** Add a whole-value predicate, evaluated only when the value already matches the schema. */
    refine(predicate: (value: T) => boolean, options: {
        readonly message: string;
        readonly path?: Path;
    }): Schema<T>;
}
/** Primitive schema with chainable predicates. */
declare class PrimitiveSchema<T> extends Schema<T> {
    protected narrowed(predicate: (value: T) => boolean, message: string): this;
}
export declare class StringSchema extends PrimitiveSchema<string> {
    constructor(run?: Run);
    regex(pattern: RegExp): StringSchema;
}
export declare class NumberSchema extends PrimitiveSchema<number> {
    constructor(run?: Run);
    int(): NumberSchema;
    nonnegative(): NumberSchema;
    positive(): NumberSchema;
}
export declare class ArraySchema<T> extends Schema<T[]> {
    private readonly item;
    constructor(item: Schema<T>, run?: Run);
    max(length: number): ArraySchema<T>;
}
type Shape = Record<string, Schema<unknown>>;
type OptionalKeys<S extends Shape> = {
    [K in keyof S]: undefined extends S[K]['_type'] ? K : never;
}[keyof S];
type RequiredKeys<S extends Shape> = Exclude<keyof S, OptionalKeys<S>>;
type Simplify<T> = {
    [K in keyof T]: T[K];
} & {};
export type ObjectOutput<S extends Shape> = Simplify<{
    [K in RequiredKeys<S>]: S[K]['_type'];
} & {
    [K in OptionalKeys<S>]?: Exclude<S[K]['_type'], undefined>;
}>;
declare function strictObject<S extends Shape>(shape: S): Schema<ObjectOutput<S>>;
declare function literal<const T extends string | number | boolean | null>(expected: T): Schema<T>;
declare function enumeration<const T extends readonly [string, ...string[]]>(values: T): Schema<T[number]>;
/** Select the option whose position matches the discriminant's position in `discriminants`. */
declare function discriminatedUnion<K extends string, const O extends readonly Schema<Record<K, unknown>>[]>(key: K, discriminants: readonly unknown[], options: O): Schema<O[number]['_type']>;
declare function custom<T>(predicate: (value: unknown) => value is T): Schema<T>;
/** Schema constructors. */
export declare const s: {
    string: () => StringSchema;
    number: () => NumberSchema;
    array: <T>(item: Schema<T>) => ArraySchema<T>;
    strictObject: typeof strictObject;
    literal: typeof literal;
    enum: typeof enumeration;
    discriminatedUnion: typeof discriminatedUnion;
    custom: typeof custom;
    isoDateTime: () => Schema<string>;
};
export type Infer<S> = S extends Schema<infer T> ? T : never;
export {};
