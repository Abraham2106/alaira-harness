/** Turn cards derive only from committed artifact revisions, never streamed code. */
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ArtifactRevision } from '@deepseek-ai/dsh-tool-present/types'
import { isArtifactRevision } from '../artifacts.ts'

export type ArtifactCard = Pick<ArtifactRevision, 'id' | 'title' | 'format' | 'revision'> & { seq: number }
interface ArtifactTurn { turn: number; revisions: readonly ArtifactCard[] }

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ConversationTurnDataMap { artifacts: ArtifactTurn }
}

export const artifactDefinition: ConversationNodeDefinition<ArtifactTurn> = {
  kind: 'artifacts',
  match(event) {
    if (event.type === 'turn/start') return { id: String(event.data.turn), role: 'start' }
    if (event.type === 'artifacts/revision' && isArtifactRevision(event.data)) return { id: String(event.data.turn), role: 'update' }
    return null
  },
  start(_context, match) {
    if (match.event.type !== 'turn/start') throw new Error('Artifacts require a turn boundary.')
    return { turn: match.event.data.turn, revisions: [] }
  },
  update(context, match) {
    if (match.event.type !== 'artifacts/revision') return context.state
    const { id, title, format, revision } = match.event.data
    return { ...context.state, revisions: [...context.state.revisions, { id, title, format, revision, seq: match.event.seq }] }
  },
  buildLocationData(context, scope, previous) {
    if (scope !== 'turn' || !context.state) return null
    if (previous?.kind === 'turn' && previous.key === 'artifacts' && previous.value === context.state) return previous
    return { kind: 'turn', turn: context.state.turn, key: 'artifacts', value: context.state }
  },
}
