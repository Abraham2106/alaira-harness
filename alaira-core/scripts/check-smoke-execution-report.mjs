// Read only a reviewable sanitized execution report; output contains aggregate counts, never text or route metadata.
import { readFileSync } from 'node:fs'
import { verifySmokeExecutionReport } from '../src/evals/smoke-execution-report.ts'

try {
  if (process.argv.length !== 3) throw new Error('usage: node --experimental-transform-types scripts/check-smoke-execution-report.mjs <report.json-or->')
  const path = process.argv[2]
  let raw
  try { raw = JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8')) }
  catch { throw new Error('SMOKE_REPORT_UNREADABLE_OR_INVALID_JSON') }
  console.log(JSON.stringify(verifySmokeExecutionReport(raw), null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
