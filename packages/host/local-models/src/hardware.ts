import { cpus, freemem, totalmem } from 'node:os'
import { statfs } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
export async function hardware(modelsRoot: string) {
  const gpus: { name: string; vramBytes: number }[] = []
  try {
    const { stdout } = await execFileAsync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { timeout: 5000, windowsHide: true })
    for (const line of stdout.trim().split('\n')) {
      const parts = line.split(','); const memory = Number(parts.pop()?.trim())
      if (Number.isFinite(memory) && memory > 0) gpus.push({ name: parts.join(',').trim(), vramBytes: memory * 1024 ** 2 })
    }
  } catch (error) { /* Missing NVIDIA tooling leaves VRAM unknown, not zero. */ void error }
  const disk = await statfs(modelsRoot)
  return { ramTotalBytes: totalmem(), ramAvailableBytes: freemem(), cpu: cpus()[0]?.model ?? 'unknown', gpus, gpuDetection: gpus.length ? 'nvidia-smi' : 'unknown', diskAvailableBytes: Number(disk.bavail) * Number(disk.bsize) }
}
export function estimateFit(size: number, availableRamBytes: number, availableVramBytes = 0) {
  const estimatedMemoryBytes = Math.ceil(size * 1.2 + 1024 ** 3)
  const usable = Math.max(availableRamBytes, availableVramBytes)
  return { status: usable < size + 1024**3 ? 'insufficient' : 'unknown', estimatedMemoryBytes, confidence: 'low', lowerBoundOnly:true, reason: 'Advisory lower bound: file size + 20% + 1 GiB runtime. Architecture and context-dependent KV cache are unknown, so enough memory cannot establish fit. Assess a downloaded model with its native engine for a real verdict.' }
}
