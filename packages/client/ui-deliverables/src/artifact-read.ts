/** Authenticated, cold-safe reads of artifact revisions from the existing journal. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-session-query'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { ARTIFACT_PATH, isArtifactRevision } from './artifacts.ts'

/** Register only JSON reads; generated source is never served as same-origin executable HTML. */
export function registerArtifactRead(ctx: Context): void {
  ctx.connection.fetch.register({
    path: ARTIFACT_PATH, methods: ['GET'], requestBody: 'buffered',
    async fetch(request) {
      const query = new URL(request.url).searchParams
      const sessionId = query.get('sessionId')
      const artifactId = query.get('artifactId')
      const after = Number(query.get('after') ?? 0)
      if (!sessionId || !artifactId || sessionId.length > 256 || artifactId.length > 256 || !Number.isSafeInteger(after) || after < 0) {
        return new Response('Invalid artifact coordinates.', { status: 400 })
      }
      try {
        request.signal.throwIfAborted()
        const snapshot = await ctx.sessionQuery.readSession(sessionId as SessionId)
        request.signal.throwIfAborted()
        const revisions = snapshot.events.flatMap(event => event.type === 'artifacts/revision'
          && isArtifactRevision(event.data) && event.data.id === artifactId ? [event.data] : [])
        if (!revisions.length) return new Response('Artifact unavailable in this conversation.', { status: 404 })
        return Response.json(revisions.filter(row => row.revision > after), { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        if (request.signal.aborted) return new Response(null, { status: 499 })
        const missing = error instanceof Error && 'code' in error && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND'
        return new Response(missing ? 'Conversation not found.' : 'Artifact could not be read.', { status: missing ? 404 : 500 })
      }
    },
  })
}
