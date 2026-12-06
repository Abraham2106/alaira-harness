import { GREP_TRUNCATED } from '../host/workspace-presentation.mjs'

/**
 * Provenance of tool results: every line a tool returns to the model must be derived from the task's own fixtures
 * (file content, a fixture path or a parent directory of one, possibly numbered or located), be a tool wrapper line,
 * or be a tool error notice. Anything else would be data from outside the task and is reported.
 */

/** Tool presentation lines that carry no data. Kept closed and explicit; extended only with a regression test. */
const WRAPPER_LINES: readonly RegExp[] = [
  /^\s*$/,
  /^<\/?(?:path|type|content|file|files|matches|entries|result|error)>\s*$/,
  /^<type>(?:file|directory)<\/type>$/,
  /^\(?no (?:matches|files) found\)?\.?$/i,
  /^\(End of file[^)]*\)$/i,
  /^Found \d+ (?:files?|matches?)\b/i,
  /^\(\d+ more\b/i,
  /^\[truncated\b/i,
]

/** Tool error notices: the tool or the locked bridge refusing a call. They may echo only the model's own arguments. */
const ERROR_LINES: readonly RegExp[] = [
  /\b(?:denied|not permitted|not allowed|outside the workspace|policy|permission|does not exist|no such file|not found|invalid)\b/i,
]

/** Prefixes tools add in front of fixture content: "12\t", "12: ", "12|", "path:12:", "path-12-". */
const LINE_PREFIXES: readonly RegExp[] = [/^\s*\d+[\t:|→]\s?/, /^[^\s:]+:\d+[:-]\s?/, /^[^\s:]+-\d+-\s?/]

export class FixtureIndex {
  readonly #paths: readonly string[]
  readonly #corpus: string
  readonly #fixtureLines: ReadonlyMap<string, readonly string[]>
  constructor(fixtures: Readonly<Record<string, string>>, private readonly exact = false) {
    this.#paths = Object.keys(fixtures).map(path => path.replace(/\\/g, '/'))
    this.#corpus = Object.values(fixtures).join('\n')
    this.#fixtureLines = new Map(Object.entries(fixtures).map(([path, text]) => [path.replace(/\\/g, '/'), text.split(/\r?\n/)]))
  }

  /** A path the tool listed: a fixture, a directory that contains one, optionally with ./ or :line suffixes. */
  #isListedPath(line: string): boolean {
    const path = line.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/:\d+(?::\d+)?$/, '').replace(/\/$/, '')
    return path.length > 0 && this.#paths.some(fixture => fixture === path || fixture.startsWith(path + '/'))
  }

  #isFixtureContent(line: string): boolean {
    const candidates = [line, ...LINE_PREFIXES.map(prefix => line.replace(prefix, ''))]
    return candidates.some(candidate => {
      const trimmed = candidate.trim()
      return trimmed.length === 0 || this.#corpus.includes(candidate) || this.#corpus.includes(trimmed)
    })
  }

  /** Classify one line of a tool result. */
  classify(line: string): 'wrapper' | 'fixture' | 'path' | 'tool-error' | 'foreign' {
    const value = line.replace(/\r$/, '')
    if (this.exact ? (WRAPPER_LINES.slice(0, 4).some(r => r.test(value)) ||
        /^\(End of file(?: - total \d+ lines)?\)$/.test(value) || /^Found \d+ files?$/.test(value))
      : WRAPPER_LINES.some(r => r.test(value))) return 'wrapper'
    const unwrapped = value.replace(/^<path>(.*)<\/path>$/, '$1')
    if (unwrapped !== value) return this.#isListedPath(unwrapped) ? 'path' : 'foreign'
    if (this.#isFixtureContent(value)) return 'fixture'
    if (this.#isListedPath(value)) return 'path'
    if (value === 'Error: Non-local admission or confinement is unavailable' || (!this.exact && ERROR_LINES.some(r => r.test(value)))) return 'tool-error'
    return 'foreign'
  }

  /** Lines of a tool result that are not derived from the fixtures (empty when the result is in scope). */
  foreignLines(result: string): string[] {
    const lines = result.split(/\r?\n/)
    const header = /^Found (\d+)(?: of (\d+))? match(?:es)?$/.exec(lines[0] ?? '')
    if (!header) return lines.filter(line => this.classify(line) === 'foreign')
    const truncated = header[2] !== undefined
    if (truncated && Number(header[1]) >= Number(header[2])) return [lines[0] ?? '']
    // GREP renders grouped file headers and numbered matches. Match against the actual line of that fixture,
    // not any other fixture or a loose substring. Unknown groups fail closed.
    let file: readonly string[] | undefined
    let matched = 0
    const foreign = lines.slice(1).filter((line, i, body) => {
      if (truncated && (line === GREP_TRUNCATED || line === '(The complete result could not be saved; narrow pattern, path, or include to see more.)')
          && body.slice(i + 1).every(rest => rest.trim() === '')) return false
      if (/^\s*$/.test(line)) return false
      const match = /^\s*Line ([1-9]\d*): (.*)$/.exec(line)
      if (match) { matched++; return file?.[Number(match[1]) - 1] !== match[2] }
      file = this.#fixtureLines.get(line.trim().replace(/\\/g, '/').replace(/^\.\//, ''))
      return file === undefined
    })
    return matched === Number(header[1]) ? foreign : [lines[0] ?? '', ...foreign]
  }
}
