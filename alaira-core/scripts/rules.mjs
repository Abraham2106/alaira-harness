// Mechanical repository rules. Pure functions, shared by the hooks, verify.mjs and test/rules.

/** The core runs only on Node 24 or later; a run on Node 22 is not valid evidence. */
export function assertNode24(version = process.versions.node) {
  if (Number(version.split('.')[0]) < 24) {
    throw new Error(`Node ${version} is not valid here. Run with Node 24.22.1 for your platform.`)
  }
}

const AI = /claude|anthropic|\bgpt\b|openai|codex|copilot|cursor|gemini|opencode|deepseek/i

/** Lines of a commit message that credit an AI tool. */
export function aiTrailers(message) {
  return message.split(/\r?\n/).filter(line =>
    (/^\s*co-authored-by:/i.test(line) && AI.test(line)) || /generated with .*(claude|codex|cursor|copilot)/i.test(line))
}

/** Progress expressed as a percentage. Reports give counts with their denominator. */
export function percentages(text) {
  return text.split(/\r?\n/).filter(line => /\d\s?%/.test(line))
}

/** Counters from `node --test --test-reporter=tap`. */
export function tapCounts(output) {
  const read = name => {
    const matches = [...output.matchAll(new RegExp(`^# ${name} (\\d+)$`, 'gm'))]
    if (matches.length === 0) throw new Error(`TAP output has no "${name}" counter`)
    return Number(matches.at(-1)[1])
  }
  return { total: read('tests'), passed: read('pass'), failed: read('fail'), skipped: read('skipped') }
}

/** Evidence levels are separate required fields, so a mock result cannot be reported as real inference. */
export function formatReport(report) {
  const count = value => {
    if (!value || !Number.isSafeInteger(value.passed) || !Number.isSafeInteger(value.total) || value.passed < 0 || value.passed > value.total) {
      throw new Error('Every evidence level needs integer passed/total counts')
    }
    return `${value.passed}/${value.total}`
  }
  return [
    `Node ${report.node}`,
    `git: branch ${report.git.branch}, HEAD ${report.git.head}, commits ${report.git.commits}, dirty paths ${report.git.dirty.length}`,
    ...report.git.dirty.map(line => `  ${line}`),
    `N0 (static checks): ${count(report.n0)}`,
    `N1/N2 (mocks, unit and local resources): ${count(report.n1)} passed, ${report.n1.failed} failed, ${report.n1.skipped} skipped`,
    `N3 (local model / real GPU or authorized API): ${count(report.n3)} in this run`,
    ...report.problems.map(line => `PROBLEM: ${line}`),
  ].join('\n')
}
