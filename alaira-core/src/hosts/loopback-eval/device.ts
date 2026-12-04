/** GPU selection for managed llama.cpp: only the NVIDIA device may be used, with no fallback to the integrated GPU. */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export interface LlamaDevice { readonly id: string, readonly name: string }

/** Parse the device lines of `llama-server --list-devices`. */
export function parseDevices(output: string): LlamaDevice[] {
  return [...output.matchAll(/^\s*([A-Za-z]+\d+):\s*(.+?)(?:\s*\(\d+ MiB.*\))?\s*$/gm)]
    .map(match => ({ id: match[1]!, name: match[2]! }))
}

/** Throw unless `device` is listed and is an NVIDIA GPU. */
export function assertNvidiaDevice(output: string, device: string): LlamaDevice {
  const devices = parseDevices(output)
  const found = devices.find(entry => entry.id === device)
  if (!found || !/\bNVIDIA\b/i.test(found.name)) {
    throw new Error(`GPU_DEVICE: ${device} is not an NVIDIA device. Listed: ${devices.map(entry => `${entry.id}=${entry.name}`).join('; ') || 'none'}`)
  }
  return found
}

export async function requireNvidiaDevice(command: string, device: string, signal: AbortSignal): Promise<LlamaDevice> {
  const { stdout, stderr } = await promisify(execFile)(command, ['--list-devices'], { signal, timeout: 60_000, windowsHide: true })
  return assertNvidiaDevice(stdout + '\n' + stderr, device)
}
