// Local model on the RTX 2050: preflight, or serve once and write a raw receipt.
//   node --experimental-transform-types scripts/local-model.mjs preflight
//   node --experimental-transform-types scripts/local-model.mjs serve --out=<receipt.json>
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { assertNode24 } from './rules.mjs'
import { parseDevices } from '../src/hosts/loopback-eval/device.ts'
import { withLlama } from '../src/hosts/loopback-eval/managed.ts'

export const LOCAL_MODEL = Object.freeze({
  command: '.dsh-home/alaira/engines/llama.cpp/b12283-vulkan-d55d90e9/llama-server.exe',
  weights: '.runtime/g2-weights/Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf',
  sha256: 'c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612',
  alias: 'nemotron-bolt-e4b-q4-k-m',
  baseUrl: 'http://127.0.0.1:8089',
})

/** The id of the RTX 2050; ids are not stable across machines, so the name decides. */
export function rtxDevice(listing) {
  const found = parseDevices(listing).find(entry => /NVIDIA.*RTX 2050/i.test(entry.name))
  if (!found) throw new Error('RTX 2050 not listed; refusing to fall back to another GPU')
  return found.id
}

/** Layers llama.cpp reports on the GPU. A receipt without this figure is not real-GPU evidence. */
export function offloadedLayers(log) {
  const match = [...log.matchAll(/offloaded (\d+)\/(\d+) layers to GPU/g)].at(-1)
  return match ? { gpu: Number(match[1]), total: Number(match[2]) } : undefined
}

async function sha256(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function main(mode, out) {
  assertNode24()
  const workspace = fileURLToPath(new URL('../..', import.meta.url))
  const command = resolve(workspace, LOCAL_MODEL.command)
  const weights = resolve(workspace, LOCAL_MODEL.weights)
  const device = rtxDevice(execFileSync(command, ['--list-devices'], { encoding: 'utf8' }))
  const digest = await sha256(weights)
  if (digest !== LOCAL_MODEL.sha256) throw new Error('Weights hash mismatch: ' + digest)
  const preflight = { node: process.versions.node, device, weights: LOCAL_MODEL.weights, sha256: digest }
  if (mode === 'preflight') return console.log(JSON.stringify(preflight, null, 2))
  if (!out) throw new Error('serve needs --out=<receipt.json>')
  const log = resolve(out) + '.server.log'
  await withLlama(command, { baseUrl: LOCAL_MODEL.baseUrl, model: LOCAL_MODEL.alias, weights, device }, 'auto', log,
    AbortSignal.timeout(300_000), async () => {
      const layers = offloadedLayers(readFileSync(log, 'utf8'))
      if (!layers || layers.gpu === 0) throw new Error('No layers on the GPU. See ' + log)
      const gpu = execFileSync('nvidia-smi', ['--query-gpu=name,memory.used,memory.free', '--format=csv,noheader'], { encoding: 'utf8' }).trim()
      writeFileSync(resolve(out), JSON.stringify({ ...preflight, layers, nvidiaSmi: gpu, log }, null, 2) + '\n')
    })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const mode = process.argv[2]
  if (mode !== 'preflight' && mode !== 'serve') throw new Error('Usage: local-model.mjs preflight|serve --out=<receipt.json>')
  await main(mode, process.argv.find(argument => argument.startsWith('--out='))?.slice('--out='.length))
}
