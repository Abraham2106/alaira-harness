/** Campaign model identity facts and the campaign suite error, shared by the evaluator and sealed receipts. Pure. */
import type { DriverModelIdentity } from './ports.ts'
import { isRecord } from './canonical.ts'

export class CampaignSuiteError extends Error {
  readonly code: 'BACKEND_DRIFT' | 'INVALID_REPETITIONS' | 'CAMPAIGN_INCOMPLETE'
  constructor(code: CampaignSuiteError['code'], message: string) {
    super(message)
    this.name = 'CampaignSuiteError'
    this.code = code
  }
}

export type CampaignModelIdentity = DriverModelIdentity | Readonly<{ source: 'requested-only' }>

const requestedOnly = Object.freeze({ source: 'requested-only' as const })

/** Compare the exact normalized scalar fields, independent of property order. */
export function matchesCampaignModelIdentity(pinned: CampaignModelIdentity, observed: CampaignModelIdentity): boolean {
  if (pinned === observed) return true
  if (!isRecord(pinned) || pinned.source !== observed.source) return false
  // 'observed' is canonical, freshly validated by the adapter read. Require the same
  // own key set, so omitting a device or adding an unrecognized field is not a match.
  const keys = Object.keys(observed) as (keyof CampaignModelIdentity)[]
  return Object.keys(pinned).length === keys.length
    && keys.every(key => Object.hasOwn(pinned, key) && pinned[key] === observed[key])
}


/** Validate bounded identity facts; never infer a weight digest from a model alias. */
export function normalizeCampaignModelIdentity(raw: unknown): CampaignModelIdentity {
  if (raw === undefined) return requestedOnly
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    && Object.keys(raw).length === 1 && (raw as Record<string, unknown>).source === 'requested-only') {
    return requestedOnly
  }
  if (typeof raw !== 'object' || raw === null
    || Object.keys(raw).some(key => !['source', 'engine', 'digest', 'version', 'device'].includes(key))) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Driver returned invalid native model identity fields')
  }
  const row = raw as Record<string, unknown>
  if ((row.source !== 'artifact-sha256' && row.source !== 'artifact-set-sha256' && row.source !== 'manifest-sha256' && row.source !== 'provider-reported')
    || typeof row.engine !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(row.engine)
    || row.version !== undefined && (typeof row.version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9.+_-]{0,99}$/.test(row.version))
    || row.device !== undefined && (typeof row.device !== 'string' || row.device.length < 1 || row.device.length > 200 || /[\u0000-\u001f]/.test(row.device))
    || (row.source === 'artifact-sha256' || row.source === 'artifact-set-sha256' || row.source === 'manifest-sha256')
      && (typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest))
    || row.source === 'provider-reported' && row.digest !== undefined
      && (typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest))) {
    throw new CampaignSuiteError('BACKEND_DRIFT', 'Driver returned invalid native model identity values')
  }
  return Object.freeze({
    source: row.source,
    engine: row.engine,
    ...(row.digest === undefined ? {} : { digest: row.digest as string }),
    ...(row.version === undefined ? {} : { version: row.version as string }),
    ...(row.device === undefined ? {} : { device: row.device as string }),
  }) as DriverModelIdentity
}
