/** Validated artifact records and resource identities shared by Host and Client. */
import type { ArtifactRevision } from '@deepseek-ai/dsh-tool-present/types'

export const ARTIFACT_PATH = '/api/artifacts'
export const ARTIFACT_TAB_ID = '@deepseek-ai/dsh-client-ui-deliverables/artifact'

/** Validate journal or HTTP data before rendering it. */
export function isArtifactRevision(value: unknown): value is ArtifactRevision {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const row = value as Record<string, unknown>
  return typeof row.id === 'string' && row.id.length > 0 && row.id.length <= 256
    && typeof row.callId === 'string' && typeof row.title === 'string' && row.title.length <= 120
    && (row.format === 'svg' || row.format === 'markdown' || row.format === 'html')
    && typeof row.content === 'string' && new TextEncoder().encode(row.content).byteLength <= 1048576
    && typeof row.revision === 'number' && Number.isSafeInteger(row.revision) && row.revision > 0
    && typeof row.turn === 'number' && Number.isSafeInteger(row.turn) && row.turn > 0
}

/** One tab per document and session; revision selection is local to its view. */
export function artifactAddress(sessionId: string, artifactId: string): string {
  return `dsh-resource://artifact/${encodeURIComponent(sessionId)}/${encodeURIComponent(artifactId)}`
}

/** Refuse malformed resource addresses instead of guessing a session. */
export function parseArtifactAddress(address: string): { sessionId: string; artifactId: string } | undefined {
  try {
    const url = new URL(address)
    const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (url.protocol !== 'dsh-resource:' || url.hostname !== 'artifact' || segments.length !== 2) return undefined
    if (!segments.every(part => part.length > 0 && part.length <= 256)) return undefined
    const sessionId = segments[0]
    const artifactId = segments[1]
    if (sessionId === undefined || artifactId === undefined) return undefined
    return { sessionId, artifactId }
  } catch { return undefined }
}
