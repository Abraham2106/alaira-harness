/** Agent-created documents persisted through the existing session journal. */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { ArtifactRevision } from './types.ts'

/** Register the artifact tool in the same agent scope as present.
 * @param ctx - scoped tool and session services.
 * @param limits - deployment limits on document bytes and revisions.
 */
export function registerArtifact(ctx: Context, limits: { maxArtifactBytes: number; maxArtifactRevisions: number }): void {
  ctx.tools.register(defineTool({
    name: 'artifact',
    description: 'Create or update a visual artifact for the user: SVG graphics, Markdown documents, or self-contained HTML. '
      + 'The user can preview it, inspect its code and download it. Supply complete content, not a patch or Markdown code fences. '
      + 'Preview has no filesystem, network or script access. To update, reuse the returned artifact_id and expected_revision; previous revisions remain available.',
    parameters: {
      title: { type: 'string', required: true, description: 'Short document title.' },
      format: { type: 'string', enum: ['svg', 'markdown', 'html'], required: true },
      content: { type: 'string', required: true, description: 'Complete document source. SVG must have an svg root; HTML must be self-contained.' },
      artifact_id: { type: 'string', description: 'ID returned by an earlier artifact call in this conversation. Omit to create.' },
      expected_revision: { type: 'integer', description: 'Latest revision returned by the tool. Required when updating an existing artifact.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          artifact_id: { type: 'string', required: true },
          revision: { type: 'integer', required: true },
          title: { type: 'string', required: true },
          format: { type: 'string', required: true },
        },
      },
      render: (_args, result) => [{ type: 'text', text: JSON.stringify(result) }],
    },
    async execute(args, exec) {
      const session = exec.agent?.session
      if (!session) throw new Error('artifact requires an agent conversation')
      const boundary = ctx.sessionProjections.stateOf(session, 'turnBoundary')
      if (!boundary || boundary.openTurnStartSeq === null) throw new Error('artifact requires an open turn')
      const title = args.title.trim()
      if (!title || title.length > 120 || /[\x00-\x1f]/u.test(title)) throw new Error('Use a single-line title of 1 to 120 characters.')
      if (!args.content.trim() || Buffer.byteLength(args.content, 'utf8') > limits.maxArtifactBytes) {
        throw new Error(`Artifact content must contain 1 to ${limits.maxArtifactBytes} UTF-8 bytes. Split large documents into separate artifacts.`)
      }
      if (args.format !== 'svg' && args.format !== 'markdown' && args.format !== 'html') throw new Error('Unsupported artifact format.')
      let previous: ArtifactRevision | undefined
      if (args.artifact_id !== undefined) {
        // The session journal is authoritative; no second document database or mutable global index.
        for (const event of session.snapshotEvents()) {
          if (event.type === 'artifacts/revision' && event.data.id === args.artifact_id) previous = event.data
        }
        if (!previous) throw new Error('Artifact not found in this conversation. Omit artifact_id to create one.')
        if (args.expected_revision !== previous.revision) throw new Error(`Artifact changed. Current revision is ${previous.revision}; retry using that expected_revision.`)
        if (args.format !== previous.format) throw new Error('Keep the existing artifact format, or create a separate artifact.')
      } else if (args.expected_revision !== undefined) {
        throw new Error('expected_revision requires artifact_id.')
      }
      const revision = (previous?.revision ?? 0) + 1
      if (revision > limits.maxArtifactRevisions) throw new Error('This artifact reached its revision limit. Create a separate artifact.')
      exec.signal.throwIfAborted()
      const value: ArtifactRevision = {
        id: previous?.id ?? exec.callId, callId: exec.callId, turn: boundary.lastTurn,
        title, format: args.format, revision, content: args.content,
      }
      // Admission and revision assignment are synchronous, including the journal append.
      session.append('artifacts/revision', value)
      return { artifact_id: value.id, revision, title, format: value.format }
    },
  }))
}
