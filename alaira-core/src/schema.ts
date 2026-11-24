/**
 * Small runtime validator with static type inference, covering the subset of a zod-style API the core needs.
 * Parsing never coerces: values either match exactly or `parse` throws `SchemaError`. Strict objects reject
 * unknown keys and are rebuilt in declaration order, so digests over parsed records are stable regardless of
 * the key order an untrusted writer used.
 */

export interface SchemaIssue {
  readonly path: readonly (string | number)[]
  readonly message: string
}

export class SchemaError extends Error {
  readonly issues: readonly SchemaIssue[]
  constructor(issues: readonly SchemaIssue[]) {
    super(issues.map(issue => issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message).join('; '))
    this.name = 'SchemaError'
    this.issues = issues
  }
}

export type SafeParseResult<T> =
  | { readonly success: true, readonly data: T }
  | { readonly success: false, readonly error: SchemaError }

type Path = readonly (string | number)[]
/** Validate and return the normalized output; append issues instead of throwing. */
type Run = (value: unknown, path: Path, issues: SchemaIssue[]) => unknown

export class Schema<T> {
  /** Marker for type inference only; never read at runtime. */
  declare readonly _type: T
  readonly isOptional: boolean
  protected readonly run: Run

  constructor(run: Run, isOptional = false) {
    this.run = run
    this.isOptional = isOptional
  }

  /** @internal Validate one nested value. */
  apply(value: unknown, path: Path, issues: SchemaIssue[]): unknown {
    return this.run(value, path, issues)
  }

  parse(value: unknown): T {
    const issues: SchemaIssue[] = []
    const output = this.run(value, [], issues)
    if (issues.length > 0) throw new SchemaError(issues)
    return output as T
  }

  safeParse(value: unknown): SafeParseResult<T> {
    const issues: SchemaIssue[] = []
    const output = this.run(value, [], issues)
    return issues.length > 0 ? { success: false, error: new SchemaError(issues) } : { success: true, data: output as T }
  }

  optional(): Schema<T | undefined> {
    const inner = this.run
    return new Schema<T | undefined>((value, path, issues) => value === undefined ? undefined : inner(value, path, issues), true)
  }

  /** Add a whole-value predicate, evaluated only when the value already matches the schema. */
  refine(predicate: (value: T) => boolean, options: { readonly message: string, readonly path?: Path }): Schema<T> {
    const inner = this.run
    return new Schema<T>((value, path, issues) => {
      const before = issues.length
      const output = inner(value, path, issues)
      if (issues.length === before && !predicate(output as T)) {
        issues.push({ path: [...path, ...options.path ?? []], message: options.message })
      }
      return output
    }, this.isOptional)
  }
}

/** Primitive schema with chainable predicates. */
class PrimitiveSchema<T> extends Schema<T> {
  protected narrowed(predicate: (value: T) => boolean, message: string): this {
    const inner = this.run
    const Constructor = this.constructor as new (run: Run) => this
    return new Constructor((value, path, issues) => {
      const before = issues.length
      const output = inner(value, path, issues)
      if (issues.length === before && !predicate(output as T)) issues.push({ path, message })
      return output
    })
  }
}

export class StringSchema extends PrimitiveSchema<string> {
  constructor(run: Run = (value, path, issues) => {
    if (typeof value !== 'string') issues.push({ path, message: 'expected string' })
    return value
  }) {
    super(run)
  }

  regex(pattern: RegExp): StringSchema {
    return this.narrowed(value => pattern.test(value), `does not match ${String(pattern)}`)
  }
}

export class NumberSchema extends PrimitiveSchema<number> {
  constructor(run: Run = (value, path, issues) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) issues.push({ path, message: 'expected finite number' })
    return value
  }) {
    super(run)
  }

  int(): NumberSchema { return this.narrowed(Number.isInteger, 'expected integer') }
  nonnegative(): NumberSchema { return this.narrowed(value => value >= 0, 'expected nonnegative number') }
  positive(): NumberSchema { return this.narrowed(value => value > 0, 'expected positive number') }
}

export class ArraySchema<T> extends Schema<T[]> {
  private readonly item: Schema<T>
  constructor(item: Schema<T>, run?: Run) {
    super(run ?? ((value, path, issues) => {
      if (!Array.isArray(value)) {
        issues.push({ path, message: 'expected array' })
        return value
      }
      return value.map((entry, index) => item.apply(entry, [...path, index], issues))
    }))
    this.item = item
  }

  max(length: number): ArraySchema<T> {
    const inner = this.run
    return new ArraySchema(this.item, (value, path, issues) => {
      const before = issues.length
      const output = inner(value, path, issues)
      if (issues.length === before && (output as unknown[]).length > length) issues.push({ path, message: `expected at most ${length} items` })
      return output
    })
  }
}

type Shape = Record<string, Schema<unknown>>
type OptionalKeys<S extends Shape> = { [K in keyof S]: undefined extends S[K]['_type'] ? K : never }[keyof S]
type RequiredKeys<S extends Shape> = Exclude<keyof S, OptionalKeys<S>>
type Simplify<T> = { [K in keyof T]: T[K] } & {}
export type ObjectOutput<S extends Shape> = Simplify<
  { [K in RequiredKeys<S>]: S[K]['_type'] } & { [K in OptionalKeys<S>]?: Exclude<S[K]['_type'], undefined> }
>

function strictObject<S extends Shape>(shape: S): Schema<ObjectOutput<S>> {
  return new Schema<ObjectOutput<S>>((value, path, issues) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      issues.push({ path, message: 'expected object' })
      return value
    }
    const record = value as Record<string, unknown>
    for (const key of Object.keys(record)) {
      if (!Object.hasOwn(shape, key)) issues.push({ path: [...path, key], message: 'unknown key' })
    }
    const output: Record<string, unknown> = {}
    for (const [key, schema] of Object.entries(shape)) {
      if (!Object.hasOwn(record, key) || record[key] === undefined) {
        if (!schema.isOptional) issues.push({ path: [...path, key], message: 'required' })
        continue
      }
      output[key] = schema.apply(record[key], [...path, key], issues)
    }
    return output
  })
}

function literal<const T extends string | number | boolean | null>(expected: T): Schema<T> {
  return new Schema<T>((value, path, issues) => {
    if (value !== expected) issues.push({ path, message: `expected ${JSON.stringify(expected)}` })
    return value
  })
}

function enumeration<const T extends readonly [string, ...string[]]>(values: T): Schema<T[number]> {
  const allowed = new Set<unknown>(values)
  return new Schema<T[number]>((value, path, issues) => {
    if (!allowed.has(value)) issues.push({ path, message: `expected one of ${values.join(', ')}` })
    return value
  })
}

/** Select the option whose position matches the discriminant's position in `discriminants`. */
function discriminatedUnion<K extends string, const O extends readonly Schema<Record<K, unknown>>[]>(
  key: K,
  discriminants: readonly unknown[],
  options: O,
): Schema<O[number]['_type']> {
  return new Schema<O[number]['_type']>((value, path, issues) => {
    if (typeof value !== 'object' || value === null) {
      issues.push({ path, message: 'expected object' })
      return value
    }
    const option = options[discriminants.indexOf((value as Record<string, unknown>)[key])]
    if (option === undefined) {
      issues.push({ path: [...path, key], message: 'unknown discriminant' })
      return value
    }
    return option.apply(value, path, issues)
  })
}

function custom<T>(predicate: (value: unknown) => value is T): Schema<T> {
  return new Schema<T>((value, path, issues) => {
    if (!predicate(value)) issues.push({ path, message: 'invalid value' })
    return value
  })
}

const isoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/

/** Schema constructors. */
export const s = {
  string: () => new StringSchema(),
  number: () => new NumberSchema(),
  array: <T>(item: Schema<T>) => new ArraySchema(item),
  strictObject,
  literal,
  enum: enumeration,
  discriminatedUnion,
  custom,
  isoDateTime: () => new StringSchema().regex(isoDateTime)
    .refine(value => !Number.isNaN(Date.parse(value)), { message: 'invalid date-time' }),
}

export type Infer<S> = S extends Schema<infer T> ? T : never
