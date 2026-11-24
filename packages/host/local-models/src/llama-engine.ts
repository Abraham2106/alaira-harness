/** App-owned llama.cpp installation and authenticated loopback model server. */
import { execFile } from 'node:child_process'
import type { SubprocessHandle, SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { NativeClaim, NativeModelOwnership } from './native-ownership.ts'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { access, lstat, mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { sha256File } from './library.ts'
import { object } from './catalog.ts'

const execute = promisify(execFile)
const RELEASES = 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=5'
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024
const LOG_LIMIT = 16_384

/**
 * Read applied per-slot context and sleep state from the authenticated server's `/props` response.
 * @param value Native JSON; requested flags and model training context are not readback substitutes.
 * @param maximumContext Host's validated context ceiling.
 * @returns Confirmed runtime state; incomplete or out-of-policy responses fail closed.
 */
export function llamaResidency(value: unknown, maximumContext: number): { sleeping: boolean; contextWindow: number } {
  const props = object(value)
  const context = object(props.default_generation_settings).n_ctx
  if (typeof props.is_sleeping !== 'boolean') throw new Error('The local runtime did not report model residency')
  if (typeof context !== 'number' || !Number.isSafeInteger(context) || context < 256 || context > maximumContext) {
    throw new Error('The local runtime did not report a valid applied context window')
  }
  return { sleeping: props.is_sleeping, contextWindow: context }
}

/** Deployment policy applied to each local model load. A GPU layer value of -1 leaves fitting to llama.cpp. */
export interface LlamaCppOptions {
  contextWindow: number
  gpuLayers: number
  startupTimeoutMs: number
  idleSeconds: number
  promptCacheMiB: number
  device: string
}
/** Private server capability; never expose its API key through a browser response or persisted settings. */
export interface LlamaCppEndpoint { baseURL: string; apiKey: string; model: string }
/** Verified library record supplied by the library owner. */
export interface LlamaCppModel { id: string; name: string; path: string;profile?:{ contextWindow:number;cacheType:'q8_0'|'f16';device?:string } }
interface ReleaseAsset { version: string; name: string; size: number; sha256: string; url: string }
interface RuntimeRecord extends ReleaseAsset { executable: string; executableSha256: string }
interface Installation { status: 'idle' | 'installing' | 'completed' | 'cancelled' | 'failed'; receivedBytes: number; totalBytes: number; error?: string }

/** Resolve a configured GPU name against the installed runtime's own device inventory.
 * @param inventory Output of llama-server --list-devices.
 * @param name Exact device name requested by the deployment.
 * @returns Native device id; missing or ambiguous names fail instead of selecting another GPU.
 */
export function llamaDeviceId(inventory: string, name: string): string {
  const devices = [...inventory.matchAll(/^\s*(Vulkan\d+): (.+?) \(\d+ MiB,/gm)].filter(match => match[2] === name)
  if (devices.length !== 1) throw new Error(`The requested GPU is unavailable or ambiguous: ${name}`)
  const device = devices[0]
  const deviceId = device?.[1]
  if (!deviceId) throw new Error(`The requested GPU is unavailable or ambiguous: ${name}`)
  return deviceId
}

/** Select a Windows Vulkan artifact only from the official repository and require its published SHA-256.
 * @param input The GitHub releases API response.
 * @returns The first complete official Vulkan artifact.
 */
export function llamaReleaseAsset(input: unknown): ReleaseAsset {
  if (!Array.isArray(input)) throw new Error('Invalid llama.cpp release list')
  for (const value of input) {
    const release = object(value)
    if (release.draft === true || typeof release.tag_name !== 'string' || !/^b\d+$/.test(release.tag_name) || !Array.isArray(release.assets)) continue
    for (const item of release.assets) {
      const asset = object(item)
      if (typeof asset.name !== 'string' || !/^llama-b\d+-bin-win-vulkan-x64\.zip$/.test(asset.name)) continue
      if (asset.name !== `llama-${release.tag_name}-bin-win-vulkan-x64.zip`) continue
      const expectedURL = `https://github.com/ggml-org/llama.cpp/releases/download/${release.tag_name}/${asset.name}`
      if (asset.browser_download_url !== expectedURL || typeof asset.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw new Error('The official llama.cpp artifact has no verifiable SHA-256 digest')
      if (!Number.isSafeInteger(asset.size) || Number(asset.size) <= 0 || Number(asset.size) > MAX_ARCHIVE_BYTES) throw new Error('Invalid llama.cpp artifact size')
      return { version: release.tag_name, name: asset.name, size: Number(asset.size), sha256: asset.digest.slice(7), url: expectedURL }
    }
  }
  throw new Error('No verified Windows x64 Vulkan artifact found in official llama.cpp releases')
}

function childEnvironment(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).map(([name, value]) =>
        [name, /KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|^LLAMA_|^HF_/i.test(name) ? undefined : value]),
    ),
    ...extra,
  }
}

const EXTRACTION_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$slash = [char]92
$root = [IO.Path]::GetFullPath($env:ALAIRA_EXTRACT_ROOT).TrimEnd($slash)
$prefix = $root + $slash
$archive = [IO.Compression.ZipFile]::OpenRead($env:ALAIRA_ARCHIVE)
try {
  if ($archive.Entries.Count -gt 4096) { throw 'Archive contains too many entries' }
  $paths = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  [long]$total = 0
  foreach ($entry in $archive.Entries) {
    $name = $entry.FullName.Replace([char]47, $slash)
    if ([IO.Path]::IsPathRooted($name) -or $name.Contains(':') -or $name.Split($slash) -contains '..') { throw 'Unsafe archive entry' }
    $target = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $name))
    if (-not $target.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Archive entry escapes its destination' }
    if (-not $paths.Add($target)) { throw 'Duplicate archive entry' }
    if ((($entry.ExternalAttributes -shr 16) -band 61440) -eq 40960) { throw 'Archive symlinks are not allowed' }
    $total += $entry.Length
    if ($total -gt 2147483648) { throw 'Expanded archive exceeds size limit' }
  }
  foreach ($entry in $archive.Entries) {
    $target = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $entry.FullName.Replace([char]47, $slash)))
    if ($entry.FullName.EndsWith('/')) { [IO.Directory]::CreateDirectory($target) | Out-Null }
    else {
      [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $false)
    }
  }
} finally { $archive.Dispose() }
`

/** Validate every ZIP path before extracting any entry into a newly created private directory.
 * @param archive Verified archive file.
 * @param destination Empty application-owned staging directory.
 * @param signal Cancels the extractor process.
 */
export async function extractLlamaArchive(archive: string, destination: string, signal: AbortSignal): Promise<void> {
  if (process.platform !== 'win32') throw new Error('Automatic llama.cpp installation currently requires Windows x64')
  const powershell = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  await execute(powershell, ['-NoProfile', '-NonInteractive', '-Command', EXTRACTION_SCRIPT], {
    windowsHide: true, timeout: 120_000, maxBuffer: 64 * 1024, signal,
    env: childEnvironment({ ALAIRA_ARCHIVE: archive, ALAIRA_EXTRACT_ROOT: destination }),
  })
}

async function availablePort(): Promise<number> {
  const listener = createServer()
  await new Promise<void>((accept, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', accept) })
  const address = listener.address()
  await new Promise<void>((accept, reject) => listener.close(error => error ? reject(error) : accept()))
  if (!address || typeof address === 'string') throw new Error('Could not reserve a local llama.cpp port')
  return address.port
}

function inside(root: string, target: string): boolean {
  const path = relative(resolve(root), resolve(target))
  return path !== '' && !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`)
}

/** Own one installed runtime and one model process. Installation is atomic; cancellation never replaces a working runtime. */
export class LlamaCppLifecycle {
  private installation: Installation = { status: 'idle', receivedBytes: 0, totalBytes: 0 }
  private installing: Promise<{ installed: true; version: string }> | undefined
  private installController: AbortController | undefined
  private owned: { handle?: SubprocessHandle; exited: boolean; confirmedEmpty?: boolean; claim?: NativeClaim } | undefined
  private endpoint: LlamaCppEndpoint | undefined
  private loadedModel: string | undefined
  private starting = false
  private closed = false
  private operations: Promise<unknown> = Promise.resolve()
  private runtime: RuntimeRecord | undefined
  private error: string | undefined
  private backend: 'auto' | 'cpu' = 'auto'
  private loadMs: number | undefined
  private device: string | undefined
  private offloadedLayers: number | undefined
  private effectiveContext: number
  private effectiveCacheType:'q8_0'|'f16'='q8_0'
  private effectiveDevice:string

  constructor(private readonly directory: string, private readonly options: LlamaCppOptions, private readonly processes: Pick<SubprocessRuntime, 'spawn'>, private readonly ownership: Pick<NativeModelOwnership, 'claim' | 'assert' | 'quarantine' | 'release'>) {
    this.effectiveContext=options.contextWindow
    this.effectiveDevice=options.device
    if (!isAbsolute(directory)) throw new Error('llama.cpp runtime directory must be absolute')
    if (!Number.isInteger(options.contextWindow) || options.contextWindow < 256 || options.contextWindow > 131072) throw new Error('Invalid llama.cpp context window')
    if (!Number.isInteger(options.gpuLayers) || options.gpuLayers < -1 || options.gpuLayers > 999) throw new Error('Invalid llama.cpp GPU layer count')
    if (!Number.isInteger(options.startupTimeoutMs) || options.startupTimeoutMs < 1000 || options.startupTimeoutMs > 900000) throw new Error('Invalid llama.cpp startup timeout')
    if (!Number.isInteger(options.idleSeconds) || options.idleSeconds < 10 || options.idleSeconds > 86400) throw new Error('Invalid llama.cpp idle timeout')
    if (!Number.isInteger(options.promptCacheMiB) || options.promptCacheMiB < 0 || options.promptCacheMiB > 4096) throw new Error('Invalid llama.cpp prompt cache size')
    if (!options.device.trim() || options.device.length > 200 || options.gpuLayers === 0 && options.device !== 'auto') throw new Error('Invalid llama.cpp device policy')
  }

  /** A ready, process-owned endpoint, or undefined when stopped, starting, or failed. */
  get current(): LlamaCppEndpoint | undefined {
    return this.owned && !this.owned.exited ? this.endpoint : undefined
  }

  private async installed(): Promise<RuntimeRecord | undefined> {
    if (this.runtime) return this.runtime
    let text: string
    try { text = await readFile(join(this.directory, 'installed.json'), 'utf8') }
    catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return undefined; throw error }
    const row = object(JSON.parse(text))
    if (typeof row.executable !== 'string' || isAbsolute(row.executable) || typeof row.executableSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.executableSha256)) throw new Error('Invalid installed llama.cpp record')
    const asset = llamaReleaseAsset([{ tag_name: row.version, assets: [{ name: row.name, size: row.size, digest: `sha256:${String(row.sha256)}`, browser_download_url: row.url }] }])
    const executable = resolve(this.directory, row.executable)
    if (!inside(this.directory, executable) || (await lstat(executable)).isSymbolicLink() || await sha256File(executable) !== row.executableSha256) throw new Error('The installed llama.cpp executable failed integrity verification; reinstall the runtime')
    this.runtime = { ...asset, executable: row.executable, executableSha256: row.executableSha256 }
    return this.runtime
  }

  /** Return public detection/progress without disclosing the server capability or API key. */
  async status() {
    let installed = false
    try { installed = Boolean(await this.installed()) }
    catch (error) { this.error = error instanceof Error ? error.message : String(error) }
    let sleeping = false
    let probeError: string | undefined
    if (this.owned?.claim) {
      try { this.ownership.assert(this.owned.claim) }
      catch (error) { probeError = error instanceof Error ? error.message : String(error) }
    }
    if (this.current && !probeError) {
      try { sleeping = await this.isSleeping(this.current) }
      catch (error) { probeError = error instanceof Error ? error.message : String(error) }
    }
    return {
      id: 'llamacpp' as const, name: 'llama.cpp', installed, available: installed,
      pending: this.starting, ownedProcess: Boolean(this.owned),
      installation: { ...this.installation }, models: [], loadedModel: this.current && !sleeping ? this.loadedModel : null,
      residency: this.starting ? 'loading' : probeError ? 'error' : this.current ? sleeping ? 'sleeping' : 'ready' : this.owned || this.error ? 'error' : 'unloaded',
      idleSeconds: this.options.idleSeconds, promptCacheMiB: this.options.promptCacheMiB, loadMs: this.loadMs,
      device: this.device, deviceName: this.effectiveDevice, offloadedLayers: this.offloadedLayers,
      backend: this.backend, autoFit: this.options.gpuLayers === -1, contextWindow: this.effectiveContext,
      contextWindowSource: probeError ? 'unavailable' : this.current ? 'native' : 'configured',
      ...(this.current?{ cacheType:this.effectiveCacheType }:{}),...(this.runtime?{ version:this.runtime.version }:{}),
      ...(probeError ?? this.error ? { error: probeError ?? this.error } : {}),
      installUrl: 'https://github.com/ggml-org/llama.cpp/releases',
      capabilities: { activation: true, ggufImport: true },
    }
  }

  /** Install a checksum-verified official release once; concurrent callers join the same operation. */
  async install(): Promise<{ installed: true; version: string }> {
    if (this.closed) throw new Error('llama.cpp manager is shutting down')
    if (this.installing) return this.installing
    const existing = await this.installed()
    if (existing) return { installed: true, version: existing.version }
    if (this.installing) return this.installing
    if (this.closed) throw new Error('llama.cpp manager is shutting down')
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Automatic llama.cpp installation currently requires Windows x64')
    const controller = new AbortController()
    this.installController = controller
    this.installation = { status: 'installing', receivedBytes: 0, totalBytes: 0 }
    this.installing = this.performInstall(controller.signal)
    try {
      const result = await this.installing
      this.installation = { ...this.installation, status: 'completed' }
      this.error = undefined
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.installation = { ...this.installation, status: controller.signal.aborted ? 'cancelled' : 'failed', error: message }
      throw error
    } finally { this.installing = undefined; this.installController = undefined }
  }

  private async performInstall(signal: AbortSignal): Promise<{ installed: true; version: string }> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const staging = await mkdtemp(join(this.directory, 'install-'))
    try {
      const metadata = await fetch(RELEASES, { headers: { 'User-Agent': 'Alaira-Harness', Accept: 'application/vnd.github+json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), redirect: 'error' })
      if (!metadata.ok) throw new Error(`Official llama.cpp release metadata HTTP ${metadata.status}`)
      const metadataText = await metadata.text()
      if (metadataText.length > 2_000_000) throw new Error('llama.cpp release metadata exceeds size limit')
      const asset = llamaReleaseAsset(JSON.parse(metadataText))
      this.installation.totalBytes = asset.size
      const response = await fetch(asset.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(600_000)]), redirect: 'follow' })
      const finalURL = new URL(response.url)
      if (finalURL.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(finalURL.hostname)) throw new Error('Unexpected llama.cpp download origin')
      if (!response.ok || !response.body) throw new Error(`llama.cpp artifact download HTTP ${response.status}`)
      const archive = join(staging, 'runtime.zip')
      const output = await open(archive, 'wx', 0o600)
      const hash = createHash('sha256')
      let received = 0
      try {
        for await (const chunk of response.body) {
          signal.throwIfAborted()
          received += chunk.byteLength
          if (received > asset.size) throw new Error('llama.cpp download exceeds its declared size')
          hash.update(chunk)
          await output.write(chunk)
          this.installation.receivedBytes = received
        }
      } finally { await output.close() }
      if (received !== asset.size || hash.digest('hex') !== asset.sha256) throw new Error('llama.cpp artifact SHA-256 or size verification failed')
      const extracted = join(staging, 'runtime')
      await mkdir(extracted, { mode: 0o700 })
      await extractLlamaArchive(archive, extracted, signal)
      const executable = join(extracted, 'llama-server.exe')
      await access(executable)
      signal.throwIfAborted()
      await execute(executable, ['--version'], { timeout: 15_000, windowsHide: true, maxBuffer: 32_768, signal, env: childEnvironment({}) })
      const executableSha256 = await sha256File(executable)
      const versionDirectory = join(this.directory, `${asset.version}-vulkan-${randomBytes(4).toString('hex')}`)
      await rename(extracted, versionDirectory)
      const record: RuntimeRecord = { ...asset, executable: relative(this.directory, join(versionDirectory, 'llama-server.exe')), executableSha256 }
      const pointer = join(staging, 'installed.json')
      await writeFile(pointer, JSON.stringify(record), { flag: 'wx', mode: 0o600 })
      signal.throwIfAborted()
      await rename(pointer, join(this.directory, 'installed.json'))
      this.runtime = record
      return { installed: true, version: asset.version }
    } finally { await rm(staging, { recursive: true, force: true }) }
  }

  /** Cancel the owned installer and await cleanup; the previous runtime remains unchanged. */
  async cancelInstall(): Promise<{ cancelled: boolean; committed: boolean }> {
    if (!this.installing || !this.installController) throw new Error('No app-owned llama.cpp installation is active')
    const operation = this.installing
    this.installController.abort(new Error('llama.cpp installation cancelled'))
    await operation.catch((error) => { void error /* Installation status owns the cancellation report. */ })
    return { cancelled: this.installation.status === 'cancelled', committed: this.installation.status === 'completed' }
  }

  /** Install if necessary and load the verified local model, reusing the same ready model process.
   * @param model Library-owned model record whose file integrity was checked by the caller.
   * @returns Private OpenAI-compatible endpoint, including /v1.
   */
  startModel(model: LlamaCppModel): Promise<LlamaCppEndpoint> {
    const operation = this.operations.then(async () => {
      if (this.closed) throw new Error('llama.cpp manager is shutting down')
      if (this.owned?.claim) this.ownership.assert(this.owned.claim)
      const current = this.current
      if (current?.model === model.id && this.effectiveContext===(model.profile?.contextWindow??this.options.contextWindow)) {
        if (await this.isSleeping(current)) {
          this.starting = true
          const started = performance.now()
          try {
            const response = await fetch(`${current.baseURL.replace(/\/v1$/, '')}/completion`, {
              method: 'POST', headers: { Authorization: `Bearer ${current.apiKey}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ prompt: ' ', n_predict: 0, cache_prompt: true }),
              signal: AbortSignal.timeout(this.options.startupTimeoutMs), redirect: 'error',
            })
            if (!response.ok) throw new Error(`Could not reload the sleeping local model: HTTP ${response.status}`)
            await response.arrayBuffer()
            this.loadMs = Math.round(performance.now() - started)
          } catch (error) { this.error = error instanceof Error ? error.message : String(error); throw error }
          finally { this.starting = false }
        }
        this.error = undefined
        return current
      }
      this.starting = true
      this.error = undefined
      try {
        await this.install()
        await this.stopOwned()
        if (this.closed) throw new Error('llama.cpp manager is shutting down')
        try { return await this.launch(model, this.options.gpuLayers === 0) }
        catch (error) {
          if (error instanceof LlamaCacheTypeError && !this.closed) return await this.launch(model, this.options.gpuLayers === 0, 'f16')
          // Only normalized native Vulkan allocation/initialization errors permit a CPU retry.
          if (!(error instanceof LlamaBackendError) || this.options.gpuLayers === 0 || (model.profile?.device??this.options.device) !== 'auto' || this.closed) throw error
          await this.stopOwned()
          return await this.launch(model, true)
        }
      } catch (error) { this.error = error instanceof Error ? error.message : String(error); throw error }
      finally { this.starting = false }
    })
    this.operations = operation.catch((error) => { void error /* The operation caller receives the original error. */ })
    return operation
  }

  private async launch(model: LlamaCppModel, cpu: boolean, cacheType:'q8_0'|'f16' = model.profile?.cacheType??'q8_0'): Promise<LlamaCppEndpoint> {
    const started = performance.now()
    if (!this.runtime) throw new Error('llama.cpp runtime was not installed')
    const context=model.profile?.contextWindow??this.options.contextWindow
    const gpuDevice=model.profile?.device??this.options.device
    if(!Number.isInteger(context)||context<256||context>this.options.contextWindow)throw new Error('Invalid factory context profile')
    this.effectiveContext=context;this.effectiveCacheType=cacheType;this.effectiveDevice=gpuDevice
    const port = await availablePort()
    if (this.closed) throw new Error('llama.cpp manager is shutting down')
    const apiKey = randomBytes(32).toString('hex')
    const endpoint = { baseURL: `http://127.0.0.1:${port}/v1`, apiKey, model: model.id }
    const args = ['--model', model.path, '--alias', model.id, '--host', '127.0.0.1', '--port', String(port), '--ctx-size', String(context), '--parallel', '1', '--jinja', '--fit', 'on', '--fit-ctx', String(context), '--fit-target', '512', '--flash-attn', 'on', '--cache-type-k', cacheType, '--cache-type-v', cacheType, '--offline', '--no-webui', '--chat-template-kwargs', '{"enable_thinking":false}']
    args.push('--cache-prompt', '--cache-ram', String(this.options.promptCacheMiB), '--sleep-idle-seconds', String(this.options.idleSeconds))
    if (cpu) args.push('--device', 'none', '--gpu-layers', '0', '--no-op-offload')
    else if (this.options.gpuLayers !== -1) args.push('--gpu-layers', String(this.options.gpuLayers))
    this.device = cpu ? 'none' : 'auto'
    this.offloadedLayers = undefined
    if (!cpu && gpuDevice !== 'auto') {
      const inventory = await execute(resolve(this.directory, this.runtime.executable), ['--list-devices'], { windowsHide: true, timeout: 15000, maxBuffer: 65536, env: childEnvironment({}) })
      this.device = llamaDeviceId(inventory.stdout + '\n' + inventory.stderr, gpuDevice)
      args.push('--device', this.device)
    }
    const claim = cpu ? undefined : this.ownership.claim()
    if (claim) this.owned = { exited: true, claim }
    let child: SubprocessHandle
    try {
      child = this.processes.spawn({ argv: [resolve(this.directory, this.runtime.executable), ...args], stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }, graceMs: 1000, requireOwnedRange: true, cwd: this.directory, env: childEnvironment({ LLAMA_API_KEY: apiKey }) })
    } catch (error) {
      if (claim) this.ownership.quarantine(claim)
      throw error
    }
    const owned = { handle: child, exited: false, confirmedEmpty: false, ...claim ? { claim } : {} }
    this.owned = owned
    this.endpoint = undefined
    this.loadedModel = undefined
    this.backend = cpu ? 'cpu' : 'auto'
    let diagnostics = ''
    let failure: Error | undefined
    const capture = (chunk: Buffer) => {
      diagnostics = (diagnostics + chunk.toString('utf8')).slice(-LOG_LIMIT).replaceAll(apiKey, '[redacted]')
      const layers = /offloaded (\d+)\/\d+ layers to GPU/.exec(diagnostics)
      if (layers) this.offloadedLayers = Number(layers[1])
    }
    child.stdout?.on('data', capture)
    child.stderr?.on('data', capture)
    let exitCode: number | null = null
    const unexpectedExit = () => {
      if (owned.claim && this.owned === owned && !owned.confirmedEmpty) this.ownership.quarantine(owned.claim)
    }
    void child.done.then((outcome) => { owned.exited = true; exitCode = outcome.exitCode; unexpectedExit() }, (error: unknown) => {
      owned.exited = true
      failure = error instanceof Error ? error : new Error('The llama.cpp process provider failed')
      unexpectedExit()
    })
    const deadline = Date.now() + this.options.startupTimeoutMs
    try {
      while (Date.now() < deadline) {
        if (this.closed) throw new Error('llama.cpp manager is shutting down')
        if (failure) throw failure
        if (owned.exited) {
          const message = `llama.cpp exited before readiness (${String(exitCode)}): ${diagnostics}`
          if (cacheType === 'q8_0' && /cache type q8_0 with block size \d+ does not divide n_embd_head_[kv]=\d+/.test(diagnostics)) throw new LlamaCacheTypeError(message)
          // oxlint-disable-next-line @stylistic/max-len -- Regex literal is indivisible and cannot wrap without changing its pattern.
          if (!cpu && /VK_ERROR_(?:OUT_OF_DEVICE_MEMORY|INCOMPATIBLE_DRIVER|INITIALIZATION_FAILED)|out of device memory|failed to allocate[^\n]*(?:device|vulkan)|ggml_vulkan[^\n]*(?:failed|error)/i.test(diagnostics)) throw new LlamaBackendError(message)
          throw new Error(message)
        }
        try {
          const response = await fetch(`${endpoint.baseURL}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(1500), redirect: 'error' })
          if (response.ok) {
            const result = object(await response.json())
            if (Array.isArray(result.data) && result.data.some(item => object(item).id === model.id)) {
              if (owned.exited) throw new Error('llama.cpp exited during readiness')
              this.endpoint = endpoint
              this.loadedModel = model.id
              this.loadMs = Math.round(performance.now() - started)
              return endpoint
            }
          }
        } catch (error) { void error /* Readiness is bounded by the owning startup deadline. */ }
        await new Promise(accept => setTimeout(accept, 200))
      }
      throw new Error(`llama.cpp did not become ready within ${this.options.startupTimeoutMs}ms: ${diagnostics}`)
    } catch (error) { await this.stopOwned(); throw error }
  }

  private async isSleeping(endpoint: LlamaCppEndpoint): Promise<boolean> {
    const response = await fetch(`${endpoint.baseURL.replace(/\/v1$/, '')}/props`, { headers: { Authorization: `Bearer ${endpoint.apiKey}` }, signal: AbortSignal.timeout(2500), redirect: 'error' })
    if (!response.ok) throw new Error(`Could not read local model residency: HTTP ${response.status}`)
    const state = llamaResidency(await response.json(), this.options.contextWindow)
    if (this.current !== endpoint) throw new Error('The local model changed while reading native residency')
    this.effectiveContext = state.contextWindow
    return state.sleeping
  }

  private async stopOwned(): Promise<void> {
    const owned = this.owned
    if (!owned) return
    if (!owned.handle) throw new Error('Native startup has no observable range; reconciliation is required before release')
    try {
      owned.handle.terminate()
      if (!await owned.handle.waitForExit(AbortSignal.timeout(5000))) throw new Error('Could not stop the app-owned llama.cpp process range')
    } catch (error) {
      if (owned.claim) this.ownership.quarantine(owned.claim)
      throw error
    }
    owned.confirmedEmpty = true
    if (owned.claim) this.ownership.release(owned.claim)
    if (this.owned === owned) {
      this.owned = undefined
      this.endpoint = undefined
      this.loadedModel = undefined
    }
  }

  /** Stop this lifecycle's native process range and confirm its exit after any pending load completes. */
  async stop(): Promise<{ ok: true }> {
    const operation = this.operations.then(async () => { await this.stopOwned(); return { ok: true as const } })
    this.operations = operation.catch((error) => { void error /* The stop caller receives the original error. */ })
    return operation
  }

  /** Cancel installation and startup, then reclaim only the native process created by this instance. */
  async dispose(): Promise<void> {
    this.closed = true
    this.installController?.abort(new Error('llama.cpp manager is shutting down'))
    await this.installing?.catch((error) => { void error /* Installer publishes its cancellation status. */ })
    await this.operations
    await this.stopOwned()
  }
}

class LlamaBackendError extends Error {}
class LlamaCacheTypeError extends Error {}
