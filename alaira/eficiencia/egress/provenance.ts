import { GREP_ERRORS, GREP_TRUNCATED, globTruncated } from '../host/workspace-presentation.mjs'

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

/** tool-fs `formatReadOutput` for a file: `<path>…</path>`, `<type>file</type>`, `<content>`, body, `</content>`. */
const READ_ENVELOPE = /^<path>([^\r\n]*)<\/path>\r?\n<type>file<\/type>\r?\n<content>\r?\n([\s\S]*)\r?\n<\/content>\s*$/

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
    if (Object.values(GREP_ERRORS).some(message => message === value)) return 'tool-error'
    if (value === 'Error: Non-local admission or confinement is unavailable' || (!this.exact && ERROR_LINES.some(r => r.test(value)))) return 'tool-error'
    return 'foreign'
  }

  /** Kind of tool result, for content-free diagnostics. */
  resultClass(result: string): 'read' | 'grep' | 'glob' | 'lines' {
    if (READ_ENVELOPE.test(result)) return 'read'
    if (/\n\(Showing \d+ of \d+ paths\./.test(result)) return 'glob'
    if (/^Found \d+(?: of \d+)? match(?:es)?\r?$/.test(result.split('\n')[0] ?? '')) return 'grep'
    return 'lines'
  }

  /**
   * A READ envelope (tool-fs `formatReadOutput`): the path must be a fixture, each numbered line must be that
   * fixture's line (or its documented truncation), numbers must be consecutive and the footer must agree with the
   * window and the fixture's line count. Returns the offending lines.
   */
  #readEnvelopeForeign(result: string): string[] | null {
    const envelope = READ_ENVELOPE.exec(result)
    if (!envelope) return null
    const path = envelope[1]!.trim().replace(/\\/g, '/').replace(/^\.\//, '')
    const file = this.#fixtureLines.get(path)
    if (file === undefined) return [`<path>${envelope[1]}</path>`]
    const fileLines = file.at(-1) === '' ? file.slice(0, -1) : file
    const body = envelope[2]!.split(/\r?\n/)
    const footer = body.pop() ?? ''
    if (body.length > 0 && body.pop() !== '') return [footer]
    const foreign: string[] = []
    let first = 0, last = 0
    for (const line of body) {
      const numbered = /^([1-9]\d*): (.*)$/s.exec(line)
      const number = Number(numbered?.[1])
      if (!numbered || (last !== 0 && number !== last + 1)) { foreign.push(line); continue }
      if (first === 0) first = number
      last = number
      const expected = fileLines[number - 1]
      const text = numbered[2]!
      const cut = /^(.*)\.\.\. \(line truncated to (\d+) chars\)$/s.exec(text)
      const ok = expected !== undefined && (text === expected ||
        (cut !== null && cut[1]!.length === Number(cut[2]) && expected.length > cut[1]!.length && expected.startsWith(cut[1]!)))
      if (!ok) foreign.push(line)
    }
    const total = fileLines.length
    const end = /^\(End of file - total (\d+) lines\)$/.exec(footer)
    const window = /^\((?:Output capped\. )?Showing lines (\d+)-(\d+)(?: of (\d+))?\. Use offset=(\d+) to continue\.\)$/.exec(footer)
    const footerOk = end
      ? Number(end[1]) === total && (body.length === 0 ? total === 0 : last === total)
      : window !== null && body.length > 0 && Number(window[1]) === first && Number(window[2]) === last &&
        Number(window[4]) === last + 1 && last < total &&
        (footer.startsWith('(Output capped') ? window[3] === undefined : Number(window[3]) === total)
    if (!footerOk) foreign.push(footer)
    return foreign
  }

  /** Lines of a tool result that are not derived from the fixtures (empty when the result is in scope). */
  foreignLines(result: string): string[] {
    const read = this.#readEnvelopeForeign(result)
    if (read !== null) return read
    const lines = result.split(/\r?\n/)
    const globFooter = /^\(Showing (\d+) of (\d+) paths\./.exec(lines.at(-1) ?? '')
    if (globFooter) {
      // A GLOB page over its cap: exactly `shown` fixture paths, a blank line, then the presented footer.
      const [shown, seen] = [Number(globFooter[1]), Number(globFooter[2])]
      const paths = lines.slice(0, -2)
      const footerOk = lines.at(-1) === globTruncated(shown, seen) && lines.at(-2) === '' && paths.length === shown && seen > shown
      return [...paths.filter(line => !this.#isListedPath(line)), ...(footerOk ? [] : [lines.at(-1)!])]
    }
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
