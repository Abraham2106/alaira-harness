/** Memory-fit verdict per library variant. It reuses the factory profile and never claims speed. */
import type { FactoryHardware, FactoryPolicy, ModelProfile } from './model-factory.ts'

export const FIT_STATES = ['probablemente cabe', 'muy ajustado', 'no cabe', 'desconocido'] as const
export type FitState = (typeof FIT_STATES)[number]
export const FIT_LABEL = 'estimación de memoria, distinta de una medición real. No promete velocidad.'

/** Second label from QVAC. It never replaces `FitVerdict.state`. */
export interface QvacFitLabel { source: 'assessModelFit'; verdict: string; uncertainty: string; assessedAt: string }
export interface QvacFitSdk { assessModelFit?: (input: Record<string, unknown>) => Promise<unknown> }

/** One variant, one memory estimate, with the configured margin and offload. */
export interface FitVerdict {
  state: FitState
  reason: string
  assessedAt: string
  label: typeof FIT_LABEL
  engine: string
  quantization: string | null
  weightBytes: number | null
  contextWindow: number | null
  kvEstimateBytes: number | null
  cacheType: ModelProfile['cacheType'] | null
  offload: 'auto' | 'cpu' | 'capas'
  reserveMiB: number
  weightsOnGpuBytes: number | null
  weightsOnRamBytes: number | null
  kvOnGpuBytes: number | null
  kvOnRamBytes: number | null
  qvac?: QvacFitLabel
}

export interface FitVerdictInput {
  profile?: ModelProfile
  weightBytes: number | null
  ramAvailableBytes: number
  reserveMiB: number
  kvMemoryFraction: number
  gpuLayers: number
  engine: string
  assessedAt: string
  error?: string
}

interface AnnotateRow { id: string; path: string; size: number; sha256: string; parts?: { size: number }[] }
export interface AnnotateFitOptions<T> {
  preview: (row: T) => Promise<ModelProfile>
  hardware: FactoryHardware
  policy: Pick<FactoryPolicy, 'memoryReserveMiB' | 'kvMemoryFraction'>
  gpuLayers: number
  engine: string
  now?: Date
  qvacSdk?: QvacFitSdk
  qvacContextWindow: number
  qvacDevice: 'cpu' | 'gpu'
  qvacTimeoutMs?: number
}

const qvacCache = new Map<string, QvacFitLabel>()

function variantBytes(row: { size: number; parts?: { size: number }[] }): number | null {
  if (row.parts) {
    if (row.parts.length === 0 || row.parts.some(part => !Number.isSafeInteger(part.size) || part.size <= 0)) return null
    const total = row.parts.reduce((sum, part) => sum + part.size, 0)
    return Number.isSafeInteger(total) ? total : null
  }
  return Number.isSafeInteger(row.size) && row.size > 0 ? row.size : null
}

function verdict(state: FitState, reason: string, input: FitVerdictInput, placement: Pick<FitVerdict, 'offload' | 'weightsOnGpuBytes' | 'weightsOnRamBytes' | 'kvOnGpuBytes' | 'kvOnRamBytes'>): FitVerdict {
  const profile = input.profile
  return {
    state,
    reason: `${reason} ${FIT_LABEL}`,
    assessedAt: input.assessedAt,
    label: FIT_LABEL,
    engine: input.engine,
    quantization: profile?.quantization ?? null,
    weightBytes: input.weightBytes,
    contextWindow: profile?.contextWindow ?? null,
    kvEstimateBytes: profile?.kvEstimateBytes ?? null,
    cacheType: profile?.cacheType ?? null,
    reserveMiB: input.reserveMiB,
    ...placement,
  }
}

/** Classify a factory profile against variant weight, KV, offload and the system reserve.
 * @param input Profile from `planModelProfile` or `preview`, plus the configured margin.
 * @returns A dated memory estimate. Missing KV or an unknown layer cap stays `desconocido`.
 */
export function fitVerdict(input: FitVerdictInput): FitVerdict {
  const unknown = (reason: string, offload: FitVerdict['offload'] = 'cpu'): FitVerdict => verdict('desconocido', reason, input, { offload, weightsOnGpuBytes: null, weightsOnRamBytes: null, kvOnGpuBytes: null, kvOnRamBytes: null })
  if (input.error) return unknown(`No hay datos suficientes para estimar el ajuste: ${input.error}`)
  const profile = input.profile
  const weight = input.weightBytes
  const kv = profile?.kvEstimateBytes ?? null
  if (!profile || weight === null || kv === null) return unknown('Faltan el tamaño de la variante o las dimensiones de la caché KV. Caber en memoria no se afirma sin esos datos.')
  if (!Number.isFinite(input.ramAvailableBytes) || input.ramAvailableBytes < 0 || !Number.isInteger(input.reserveMiB) || input.reserveMiB < 0 || !(input.kvMemoryFraction > 0) || input.kvMemoryFraction > 1) return unknown('El margen del sistema o la memoria disponible no son utilizables.')
  const reserve = input.reserveMiB * 1024 ** 2
  const ram = input.ramAvailableBytes
  const vram = profile.hardware.gpuVramBytes
  const warnings = profile.warnings.length ? ` Aviso de la factory: ${profile.warnings.join(' ')}` : ''
  const place = (state: FitState, offload: FitVerdict['offload'], weightsOnGpuBytes: number, weightsOnRamBytes: number, kvOnGpuBytes: number, kvOnRamBytes: number, detail: string): FitVerdict => verdict(state, `Variante ${profile.quantization} de ${weight} bytes, motor ${input.engine}, contexto ${profile.contextWindow}, caché KV ${kv} bytes (${profile.cacheType}), ${detail}, margen ${input.reserveMiB} MiB.${warnings}`, input, { offload, weightsOnGpuBytes, weightsOnRamBytes, kvOnGpuBytes, kvOnRamBytes })
  const classify = (need: number, budget: number, comfort: number): FitState => need > budget ? 'no cabe' : need > comfort ? 'muy ajustado' : 'probablemente cabe'
  if (input.gpuLayers > 0) return unknown(`El offload está limitado a ${input.gpuLayers} capas y esta estimación no convierte ese tope en bytes.`)
  if (input.gpuLayers === 0 || vram === null) {
    const need = weight + kv
    const state = classify(need, ram - reserve, ram - 2 * reserve)
    return place(state, 'cpu', 0, weight, 0, kv, `offload desactivado, ${need} bytes en RAM`)
  }
  const kvBudget = Math.max(0, Math.min(ram, vram) - reserve) * input.kvMemoryFraction
  const kvOnGpu = Math.min(kv, kvBudget)
  const kvOnRam = kv - kvOnGpu
  const weightsOnGpu = Math.min(weight, Math.max(0, vram - reserve - kvOnGpu))
  const weightsOnRam = weight - weightsOnGpu
  const ramNeed = weightsOnRam + kvOnRam
  const state = classify(ramNeed, ram - reserve, ram - 2 * reserve)
  const gpuNeed = weightsOnGpu + kvOnGpu
  const gpuState = classify(gpuNeed, vram - reserve, vram - 2 * reserve)
  const combined: FitState = state === 'no cabe' || gpuState === 'no cabe' ? 'no cabe' : state === 'muy ajustado' || gpuState === 'muy ajustado' ? 'muy ajustado' : 'probablemente cabe'
  return place(combined, 'auto', weightsOnGpu, weightsOnRam, kvOnGpu, kvOnRam, `offload automático, ${weightsOnGpu} bytes de pesos y ${kvOnGpu} bytes de KV en la GPU fijada (${profile.device}), ${weightsOnRam} bytes de pesos y ${kvOnRam} bytes de KV en RAM`)
}

/** Map an SDK result without letting it replace the local verdict.
 * @param raw Whatever `assessModelFit` returned.
 * @param assessedAt Clock used for this label.
 * @returns A secondary label whose uncertainty stays explicit.
 */
export function qvacFitLabel(raw: unknown, assessedAt: string): QvacFitLabel {
  const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const verdictText = typeof row.verdict === 'string' && row.verdict ? row.verdict : 'unknown'
  const text = (key: string) => Array.isArray(row[key]) ? row[key].filter((item): item is string => typeof item === 'string') : []
  const assumptions = text('assumptions')
  const reasons = text('reasons')
  return {
    source: 'assessModelFit',
    verdict: verdictText,
    uncertainty: `Incertidumbre de assessModelFit: no sustituye el veredicto de memoria de Alaira ni es una medición de velocidad. ${assumptions.length ? `Supuestos: ${assumptions.join(' ')}` : 'Sin supuestos declarados.'}${reasons.length ? ` Motivos del SDK: ${reasons.join(' ')}` : ''}`,
    assessedAt,
  }
}

async function readQvacLabel(sdk: QvacFitSdk, row: AnnotateRow, options: { qvacContextWindow: number; qvacDevice: 'cpu' | 'gpu' }, assessedAt: string, deadline: number): Promise<QvacFitLabel | undefined> {
  if (typeof sdk.assessModelFit !== 'function') return undefined
  const key = `${row.sha256}:${options.qvacContextWindow}:${options.qvacDevice}`
  const cached = qvacCache.get(key)
  if (cached) return cached
  const remaining = deadline - Date.now()
  if (remaining <= 0) return qvacFitLabel({ verdict: 'unknown', assumptions: ['La consulta a assessModelFit no entró en el plazo de la biblioteca.'] }, assessedAt)
  try {
    const raw = await Promise.race([
      sdk.assessModelFit({ models: [{ modelSrc: row.path, modelType: 'llamacpp-completion', modelConfig: { ctx_size: options.qvacContextWindow, parallel: 1, device: options.qvacDevice } }], execution: 'sequential', policy: 'interactive-v1' }),
      new Promise<never>((_resolve, reject) => { setTimeout(() => reject(new Error('tiempo agotado')), remaining) }),
    ])
    const label = qvacFitLabel(raw, assessedAt)
    qvacCache.set(key, label)
    return label
  } catch (error) {
    const label = qvacFitLabel({ verdict: 'unknown', assumptions: [error instanceof Error ? error.message : String(error)] }, assessedAt)
    qvacCache.set(key, label)
    return label
  }
}

/** Attach one verdict per library row. QVAC is consulted only when that SDK method exists.
 * @param rows Registered variants.
 * @param options Factory preview, configured limits and the optional SDK.
 * @returns The same rows plus `fit`. A QVAC failure leaves the local state unchanged.
 */
export async function annotateLibraryFits<T extends AnnotateRow>(
  rows: readonly T[],
  options: AnnotateFitOptions<T>,
): Promise<Array<T & { fit: FitVerdict }>> {
  const assessedAt = (options.now ?? new Date()).toISOString()
  const exposed = typeof options.qvacSdk?.assessModelFit === 'function'
  const deadline = Date.now() + (options.qvacTimeoutMs ?? 2000)
  const annotated: Array<T & { fit: FitVerdict }> = []
  for (const row of rows) {
    let profile: ModelProfile | undefined
    let error: string | undefined
    try { profile = await options.preview(row) }
    catch (cause) { error = cause instanceof Error ? cause.message : String(cause) }
    const fit = fitVerdict({
      ...(profile ? { profile } : {}),
      ...(error ? { error } : {}),
      weightBytes: variantBytes(row),
      ramAvailableBytes: options.hardware.ramAvailableBytes,
      reserveMiB: options.policy.memoryReserveMiB,
      kvMemoryFraction: options.policy.kvMemoryFraction,
      gpuLayers: options.gpuLayers,
      engine: options.engine,
      assessedAt,
    })
    if (exposed && options.qvacSdk) {
      const qvac = await readQvacLabel(options.qvacSdk, row, options, assessedAt, deadline)
      if (qvac) fit.qvac = qvac
    }
    annotated.push({ ...row, fit })
  }
  return annotated
}
