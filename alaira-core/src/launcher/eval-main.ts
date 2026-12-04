import { readFileSync } from 'node:fs'
import { SchemaError } from '../schema.ts'
import { isRecord } from '../tasks/canonical.ts'
import { runCalibration } from './eval-calibration.ts'
import { issueSmokeReceipt, smokeEvidence, verifySmokeReceipt, writeSmokeExecutionReport } from './eval-smoke.ts'
import { evaluateSmoke } from '../evals/smoke.ts'
import { recordCanary } from './eval-drift.ts'
import type { EvalSplit } from '../evals/types.ts'
import { loadProductSuite } from '../evals/suite-loader.ts'
import { executeEvaluation, prepareEvaluation, writeEvaluationReport, assertEvaluationRoots } from './eval-compose.ts'
import { parseEvalConfig } from './eval-config.ts'
import { developmentDiagnosis } from './eval-diagnose.ts'
import type { LauncherOutput } from './main.ts'

class EvalUsageError extends Error {}
const usage = 'usage: alaira eval <validate|run|report|diagnose|calibrate|receipt|verify-receipt|drift> <config.json> [--split dev|test] [--phase execute|judge|all] [--smoke] [--include-text (report --smoke)] [--variant KEY]'

type Phase = 'execute' | 'judge' | 'all'
interface RunOptions {
  split: EvalSplit
  phase: Phase
  smoke: boolean
  includeText: boolean
  variantKey?: string
}

function options(args: readonly string[], report: boolean): RunOptions {
  const seen = new Set<string>()
  let split: EvalSplit | undefined
  let phase: Phase = 'all'
  let smoke = false
  let includeText = false
  let variantKey: string | undefined
  for (let index = 0; index < args.length; index++) {
    const option = args[index]
    if (!option || seen.has(option)) throw new EvalUsageError('Repeated option')
    seen.add(option)
    const next = args[index + 1]
    if (option === '--split') {
      if (next !== 'dev' && next !== 'test') throw new EvalUsageError('Specify --split dev or --split test')
      split = next
      index++
    } else if (!report && option === '--phase') {
      if (next !== 'execute' && next !== 'judge' && next !== 'all') throw new EvalUsageError('Invalid evaluation phase')
      phase = next
      index++
    } else if (option === '--smoke') {
      smoke = true
    } else if (report && option === '--include-text') {
      includeText = true
    } else if (!report && option === '--variant') {
      if (!next || next.startsWith('-')) throw new EvalUsageError('Specify a variant key')
      variantKey = next
      index++
    } else {
      throw new EvalUsageError('Unknown option: ' + option)
    }
  }
  if (!split) throw new EvalUsageError('Specify --split dev or --split test')
  if (smoke && split !== 'dev') throw new EvalUsageError('Smoke runs require --split dev')
  if (includeText && !smoke) throw new EvalUsageError('--include-text requires report --smoke')
  return { split, phase, smoke, includeText, ...(variantKey ? { variantKey } : {}) }
}

function reportOutput(config: ReturnType<typeof parseEvalConfig>, prepared: Awaited<ReturnType<typeof prepareEvaluation>>, split: EvalSplit): LauncherOutput {
  const result = writeEvaluationReport(config, prepared, split)
  const { selection, variants } = result.report
  const blocked = variants.some(variant => variant.status === 'incomplete') ||
    variants.every(variant => variant.status === 'rejected')
  return {
    code: blocked ? 3 : 0,
    lines: [JSON.stringify({ selection, variants: variants.map(variant => ({
      key: variant.variantKey, model: variant.model, status: variant.status, accuracy: variant.total.rate,
      interval: variant.total.interval, cost: variant.cost, reasons: variant.reasons,
    })), json: result.json, markdown: result.markdown }, null, 2)],
  }
}

async function withCancellation(operation: (signal: AbortSignal) => Promise<LauncherOutput>): Promise<LauncherOutput> {
  const controller = new AbortController()
  const abort = () => controller.abort(new Error('Evaluation interrupted'))
  const message = (input: unknown) => {
    if (isRecord(input) && input.type === 'alaira-eval-cancel') abort()
  }
  process.once('SIGINT', abort)
  process.once('SIGTERM', abort)
  if (process.send) process.on('message', message)
  try { return await operation(controller.signal) }
  catch (error) {
    if (controller.signal.aborted) return { code: 130, lines: ['Evaluation interrupted. Rerun the same command to resume.'] }
    throw error
  } finally {
    process.removeListener('SIGINT', abort)
    process.removeListener('SIGTERM', abort)
    process.removeListener('message', message)
  }
}

function namedOptions(args: readonly string[], allowed: readonly string[]): ReadonlyMap<string, string> {
  const values = new Map<string, string>()
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index], value = args[index + 1]
    if (!flag || !value || value.startsWith('-') || !allowed.includes(flag) || values.has(flag)) {
      throw new EvalUsageError('Invalid or repeated option: ' + (flag ?? ''))
    }
    values.set(flag, value)
  }
  return values
}

export async function evalMain(argv: readonly string[]): Promise<LauncherOutput> {
  const [command, configPath, ...args] = argv
  try {
    if (command === 'verify-receipt') {
      const actualConfig = namedOptions(args, ['--config']).get('--config')
      if (!configPath || !actualConfig) throw new EvalUsageError('Usage: alaira eval verify-receipt <receipt> --config <config>')
      const config = parseEvalConfig(JSON.parse(readFileSync(actualConfig, 'utf8')) as unknown)
      try {
        const prepared = await prepareEvaluation(config)
        const receipt = verifySmokeReceipt(configPath, config, prepared)
        return { code: 0, lines: ['Smoke receipt passed: ' + receipt.digest] }
      } catch (error) {
        return { code: 3, lines: [error instanceof Error ? error.message : String(error)] }
      }
    }
    if (!configPath || !command || !['validate', 'run', 'report', 'diagnose', 'calibrate', 'receipt', 'drift'].includes(command)) {
      throw new EvalUsageError('Invalid eval command or missing configuration')
    }
    if (command === 'validate' && args.length) throw new EvalUsageError('Unexpected validate options')
    const run = command === 'run' || command === 'report' ? options(args, command === 'report') : undefined
    const config = parseEvalConfig(JSON.parse(readFileSync(configPath, 'utf8')) as unknown)
    if (command === 'drift') {
      const flags = namedOptions(args, ['--date', '--run', '--series', '--variant'])
      const date = flags.get('--date')
      const series = flags.get('--series') ?? 'canary'
      if (!date || series !== 'canary') throw new EvalUsageError('Usage: alaira eval drift <config> --date YYYY-MM-DD [--series canary] [--run ID] [--variant KEY]')
      const prepared = await prepareEvaluation(config)
      const outcome = recordCanary(prepared, config, date, flags.get('--run') ?? config.runId, flags.get('--variant'))
      return { code: outcome.emitted ? 3 : 0, lines: [JSON.stringify(outcome, null, 2)] }
    }
    if (command === 'receipt') {
      const flags = namedOptions(args, ['--variant', '--confirmation-run'])
      const prepared = await prepareEvaluation(config)
      const result = issueSmokeReceipt(config, prepared, flags.get('--variant'), flags.get('--confirmation-run'))
      return { code: result.receipt.decision === 'pass' ? 0 : 3, lines: [JSON.stringify(result, null, 2)] }
    }
    if (command === 'calibrate') {
      const labelsPath = args[1]
      if (args.length !== 2 || args[0] !== '--labels' || !labelsPath) {
        throw new EvalUsageError('Usage: alaira eval calibrate <config> --labels <file>')
      }
      return await withCancellation(async signal => {
        const prepared = await prepareEvaluation(config)
        const result = await runCalibration(config, prepared, labelsPath, signal)
        return { code: result.record.calibrated ? 0 : 3, lines: [JSON.stringify(result, null, 2)] }
      })
    }
    if (command === 'diagnose') {
      const switches = namedOptions(args, ['--previous-run', '--variant'])
      const prepared = await prepareEvaluation(config)
      const diagnosis = developmentDiagnosis(config, prepared, switches.get('--variant'), switches.get('--previous-run'))
      return { code: 0, lines: [JSON.stringify(diagnosis, null, 2)] }
    }
    if (!run) {
      assertEvaluationRoots(config)
      const suite = await loadProductSuite(config.suiteDirectory, config.reservedCatalogDirectory)
      return { code: 0, lines: [JSON.stringify({
        dev: suite.cases.filter(entry => entry.meta.split === 'dev').length,
        test: suite.cases.filter(entry => entry.meta.split === 'test').length,
        smoke: suite.cases.filter(entry => entry.meta.smoke).length,
        suiteHash: suite.suiteHash, policyHash: suite.policyHash, policyStatus: suite.policy.status,
      }, null, 2)] }
    }
    const prepared = await prepareEvaluation(config)
    if (command === 'report') {
      if (!run.smoke) return reportOutput(config, prepared, run.split)
      const { summary, json, markdown } = writeSmokeExecutionReport(config, prepared, run.includeText)
      return { code: summary.every(item => item.turnsCompleted === item.planned && item.responded > 0) ? 0 : 3,
        lines: [JSON.stringify({ summary, json, markdown }, null, 2)] }
    }
    if (run.smoke && run.phase !== 'execute') {
      // The release-control smoke has a fixed historical denominator. Validate it
      // before launching any work; a draft transport check uses --phase execute.
      try { evaluateSmoke(prepared.suite, [], { judgeCalibrated: prepared.context.judgeCalibrated }) }
      catch (error) {
        if (error instanceof RangeError && error.message === 'smoke-requires-ten-dev-cases') {
          throw new EvalUsageError(error.message + '; for a transport check use --phase execute')
        }
        throw error
      }
    }
    return await withCancellation(async signal => {
      const executions = await executeEvaluation(config, prepared, run.split, run.smoke, run.phase, run.variantKey, signal)
      if (run.phase !== 'execute' && run.smoke) {
        const variants = config.variants.filter(variant => !run.variantKey || variant.key === run.variantKey)
        const smoke = variants.map(variant => ({
          variant: variant.key, ...smokeEvidence(prepared, variant, config.runId).result,
        }))
        return { code: smoke.every(result => result.decision === 'pass') ? 0 : 3,
          lines: [JSON.stringify({ runId: config.runId, smoke }, null, 2)] }
      }
      if (run.phase !== 'execute' && !run.smoke && run.variantKey === undefined) {
        return reportOutput(config, prepared, run.split)
      }
      return { code: 0, lines: [JSON.stringify({ runId: config.runId, split: run.split, phase: run.phase, executions })] }
    })
  } catch (error) {
    if (error instanceof EvalUsageError) return { code: 2, lines: [error.message, usage] }
    if (error instanceof SchemaError) return { code: 1, lines: error.issues.map(issue =>
      'config: ' + (issue.path.join('.') || '(root)') + ': ' + issue.message) }
    return { code: 1, lines: [error instanceof Error ? error.message : String(error)] }
  }
}
