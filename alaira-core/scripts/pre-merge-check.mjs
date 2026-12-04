import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { subjectPaths } from '../src/evals/subject.ts'

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0) throw new Error((result.stderr || result.error?.message || 'git failed').trim())
  return result.stdout
}

function structure(root) {
  const steps = [
    ['scripts/check-imports.mjs'],
    ['scripts/check-architecture.mjs'],
    ['--experimental-transform-types', '--no-warnings', '--test', 'test/**/*.test.ts'],
  ]
  for (const step of steps) {
    const execution = spawnSync(process.execPath, step, { cwd: root, stdio: 'inherit' })
    if (execution.status !== 0) return execution.status ?? 1
  }
  return 0
}

function verify(root, config, receipt) {
  const configured = JSON.parse(readFileSync(config, 'utf8'))
  if (typeof configured.repository !== 'string' || !isAbsolute(configured.repository) ||
      relative(root, configured.repository) !== '') {
    return 3
  }
  const result = spawnSync(process.execPath, [
    '--experimental-transform-types', '--no-warnings', 'bin/alaira.ts',
    'eval', 'verify-receipt', receipt, '--config', config,
  ], { cwd: root, stdio: 'inherit' })
  return result.status ?? 1
}

function readArgs(args) {
  const options = {}
  const names = new Set(['--base', '--config', '--receipt', '--profile'])
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]
    const value = args[i + 1]
    if (!names.has(name) || !value || Object.hasOwn(options, name)) throw new Error('Invalid or repeated option')
    options[name] = value
  }
  if (!options['--base']) throw new Error('Specify --base <git ref>')
  return options
}

export function preMerge(args, { cwd = process.cwd(), runStructural = structure, verifyReceipt = verify } = {}) {
  const options = readArgs(args)
  const root = resolve(git(cwd, ['rev-parse', '--show-toplevel']).trim())
  const base = git(root, ['rev-parse', '--verify', '--end-of-options', options['--base'] + '^{commit}']).trim()
  const structural = runStructural(root)
  if (structural !== 0) return { code: structural, message: 'Structural checks failed' }
  const configPath = options['--config'] ? resolve(root, options['--config']) : undefined
  const configuredProfile = configPath && existsSync(configPath)
    ? JSON.parse(readFileSync(configPath, 'utf8')).profileDirectory : undefined
  const profilePath = options['--profile'] ?? configuredProfile
  const profile = typeof profilePath === 'string' ? resolve(root, profilePath) : undefined
  const paths = subjectPaths(root, profile)
  const changed = git(root, ['diff', '--name-only', '-z', '--no-renames', base + '...HEAD', '--', ...paths])
  const dirty = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--', ...paths])
  if (!changed && !dirty) return { code: 0, message: 'Structural checks passed. No smoke receipt required for these changes.' }
  if (dirty) return { code: 3, message: 'DIRTY_SUBJECT: commit evaluation inputs before checking a smoke receipt.' }
  if (!options['--config'] || !options['--receipt']) return { code: 3, message: 'Evaluation subject changed. Provide --config and --receipt.' }
  const status = verifyReceipt(root, resolve(root, options['--config']), resolve(root, options['--receipt']))
  return status === 0 ? { code: 0, message: 'Structural checks and smoke receipt passed.' }
    : { code: 3, message: 'Evaluation subject changed. Smoke receipt failed.' }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const outcome = preMerge(process.argv.slice(2))
    console.log(outcome.message)
    process.exitCode = outcome.code
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
