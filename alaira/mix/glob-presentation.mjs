/** Render a capped glob page without advertising a host-private spill file. */
const footer = /\r?\n\r?\n\(Showing (\d+) of (\d+) paths(\.|, sampled across \d+ of the \d+ top-level entries this pattern matched instead of taken in modification-time order\.(?: Narrow path to inspect a specific subtree\.)?) (?:Full sorted result stored at: [^\r\n]+|The complete result could not be saved; narrow pattern or path to see more\.)\)\s*$/
const cue = '(More paths omitted; narrow pattern or path to see more.)'
export function presentGlobWithoutSpill(text, isFixturePath) {
  const match = footer.exec(text)
  if (!match) return text
  const page = text.slice(0,match.index)
  const paths = page.split(/\r?\n/)
  const count = Number(match[1]), seen = Number(match[2])
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(seen) || count < 1 ||
      seen <= count || paths.length !== count || !paths.every(isFixturePath)) return text
  return page + '\n\n' + cue
}