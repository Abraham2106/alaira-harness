import { fork } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { delimiter, dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const nodeVersion = '24.22.1'
const modes = ['validate', 'run', 'report']
const usage = 'Uso: node alaira/fase1.mjs <' + modes.join('|') + '> [--probe] [--run-id ID]'
function printHelp() {
  console.log([
    usage,
    'Node requerido para la ejecución: ' + nodeVersion,
    'validate  Comprueba la configuración sin arrancar el modelo.',
    'run --probe  Ejecuta con el proveedor sintético sin clave.',
    'run  Ejecuta únicamente con autorización y OPENROUTER_API_KEY en el entorno.',
    'report  Regenera los informes a partir de evidencia guardada.',
    '--run-id ID  Usa otra identidad si cambia la configuración, el catálogo o el runtime.',
  ].join('\n'))
}
const location = import.meta.dirname
const root = resolve(process.env.ALAIRA_ROOT || join(location, '..'))
const core = join(root, 'alaira-core')
const forkRoot = existsSync(join(root, 'deepseek-harness', 'apps', 'cli', 'package.json'))
  ? join(root, 'deepseek-harness') : root
const nodeFlags = ['--experimental-transform-types']

function runNode(file, args, flags, env, cwd) {
  return new Promise((done, fail) => {
    const child = fork(file, args, { cwd, env, execArgv: flags, stdio: ['inherit', 'inherit', 'inherit', 'ipc'] })
    // The evaluation CLI handles this message through its AbortController. The
    // inherited terminal can also deliver Ctrl+C directly to the child.
    const cancel = () => {
      if (child.connected) child.send({ type: 'alaira-eval-cancel' }, () => {})
    }
    process.on('SIGINT', cancel)
    const cleanup = () => process.off('SIGINT', cancel)
    child.once('error', error => { cleanup(); fail(error) })
    child.once('exit', (code, signal) => { cleanup(); done(code ?? (signal === 'SIGINT' ? 130 : 1)) })
  })
}

function chooseDsh(needsRuntime) {
  const built = join(forkRoot, 'apps', 'cli', 'lib', 'bin.js')
  const source = join(forkRoot, 'apps', 'cli', 'src', 'bin.ts')
  if (existsSync(built)) return { command: built }
  if (!existsSync(source)) throw new Error('No se encontró DeepSeek Harness junto a alaira-core.')
  const require = createRequire(join(forkRoot, 'package.json'))
  try {
    // Node's ESM preloader needs a file URL for a Windows drive-letter path.
    return { command: source, nodeArgs: ['--import', pathToFileURL(require.resolve('tsx/esm')).href] }
  } catch {
    if (!needsRuntime) return { command: source }
    throw new Error('Faltan dependencias del fork. Instalalas desde su raíz con pnpm install --frozen-lockfile, o compilá DSH y volvé a correr.')
  }
}

async function prepareNative(env) {
  if (process.platform !== 'linux') return
  const glibc = Boolean(process.report.getReport().header.glibcVersionRuntime)
  const libc = glibc ? 'glibc' : 'musl'
  const native = join(forkRoot, 'native', 'system')
  const addon = join(native, 'packages', 'linux-' + process.arch, 'bin', libc, 'system.node')
  if (existsSync(addon)) return
  const script = join(native, 'scripts', 'build.ts')
  if (!existsSync(script)) throw new Error('Falta el componente nativo de Linux y no está su código fuente para compilarlo.')
  const status = await runNode(script, ['--host-addon-only'], nodeFlags, env, forkRoot)
  if (status !== 0 || !existsSync(addon)) {
    throw new Error('No se pudo compilar el componente nativo de Linux. Revisá el error, los headers de Node y ' + (glibc ? 'cc.' : 'musl-gcc.'))
  }
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === '--help') return printHelp()
  const { values, positionals } = parseArgs({
    options: { 'run-id': { type: 'string' }, probe: { type: 'boolean' } }, allowPositionals: true,
  })
  const [mode = 'validate', ...extra] = positionals
  if (extra.length || !modes.includes(mode)) {
    throw new Error(usage)
  }
  if (process.versions.node !== nodeVersion) {
    throw new Error('Usá Node ' + nodeVersion + '; la terminal está usando ' + process.versions.node + '.')
  }
  const probe = values.probe === true
  const runId = values['run-id'] ?? (probe ? 'fase1-dsh-probe' : 'fase1-dsh-openrouter')
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(runId)) throw new Error('El run-id no es válido.')
  if (mode === 'run' && !probe && !process.env.OPENROUTER_API_KEY?.trim()) {
    throw new Error('Falta OPENROUTER_API_KEY en esta terminal. Definila en el entorno, no en un archivo ni en el chat.')
  }
  const host = chooseDsh(mode !== 'validate')
  const env = { ...process.env, DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', DSH_PERMISSION_MODE: 'workspace-write' }
  const pathKey = process.platform === 'win32'
    ? Object.keys(env).find(name => name.toUpperCase() === 'PATH') ?? 'Path' : 'PATH'
  env[pathKey] = [dirname(process.execPath), env[pathKey]].filter(Boolean).join(delimiter)
  // The evaluation uses a disposable DSH home and only the named API key.
  delete env.DSH_HOME
  for (const name of Object.keys(env)) {
    if (!probe && name.toUpperCase() === 'OPENROUTER_API_KEY') continue
    if (/(API_?KEY|AUTH_?TOKEN|ACCESS_?TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(name)) delete env[name]
  }
  if (mode === 'run') {
    const buildEnv = Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== 'OPENROUTER_API_KEY'))
    await prepareNative(buildEnv)
  }
  const modeRoot = join(root, '.runtime', 'eval', probe ? 'fase1-probe' : 'fase1')
  const configDir = join(modeRoot, 'inputs', runId)
  const overlay = join(location, 'fase1-openrouter.patch.yml')
  const patches = [overlay]
  mkdirSync(configDir, { recursive: true, mode: 0o700 })
  if (probe) {
    const fixture = join(core, 'hosts-patches', 'tool-probe-model.mjs').split(sep).join('/')
    const path = join(configDir, 'tool-probe.patch.yml')
    writeFileSync(path, '- insert:\n    - id: alaira-tool-probe\n      name: ' + JSON.stringify(fixture) + '\n', { mode: 0o600 })
    patches.push(path)
  }
  const config = join(configDir, 'eval.json')
  const source = 'https://openrouter.ai/thinkingmachines/inkling-2-small'
  const model = probe ? 'tool-probe' : 'thinkingmachines/inkling-2-small'
  writeFileSync(config, JSON.stringify({
    version: 1, runId,
    roots: { evaluator: modeRoot },
    suiteDirectory: join(core, 'catalogs', 'product-v5'),
    reservedCatalogDirectory: join(core, 'catalogs', 'confirmatory-alaira-owned'),
    host: { kind: 'dsh-sdk', ...host, patches },
    variants: [{
      key: probe ? 'tool-probe' : 'inkling', provider: probe ? 'alaira-tool-probe' : 'openrouter', model, maxTokens: 2048,
      pricing: { kind: 'api', currency: 'USD', inputPerMTok: probe ? 0 : 0.15, outputPerMTok: probe ? 0 : 0.50,
        asOf: '2026-12-04', source: probe ? 'Prueba sin API ni cargo' : source },
    }],
    turnTimeoutMs: 180000,
  }, null, 2) + '\n', { mode: 0o600 })
  const invoke = (...args) => runNode(join(core, 'bin', 'alaira.ts'), ['eval', ...args], nodeFlags, env, core)
  if (mode === 'validate') return invoke('validate', config)
  if (mode === 'run') {
    const code = await invoke('run', config, '--split', 'dev', '--smoke', '--phase', 'execute')
    if (code !== 0) return code
  }
  return invoke('report', config, '--split', 'dev', '--smoke', ...(probe ? [] : ['--include-text']))
}

main().then(code => { process.exitCode = code }).catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
