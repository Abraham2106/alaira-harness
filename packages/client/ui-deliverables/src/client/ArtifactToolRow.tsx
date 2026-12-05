/** Keep completed artifacts accessible even if no closing assistant message follows. */
import { Button, IconDeliverDocRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ArtifactCardsInjected } from './ArtifactCards.tsx'
import type { NS } from './locales.ts'

/** Render only successful tool metadata as an artifact action; partial source stays inert. */
export function ArtifactToolRow(props: ToolCallViewProps & PropsLocale<typeof NS> & InjectFace<ArtifactCardsInjected>) {
  if (props.phase === 'preparing') return <span role="status">{props.t('artifact.creating')}</span>
  const { block, sessionId, openArtifact, t } = props
  if (!('kind' in block)) return <span role="status">{t('artifact.creating')}</span>
  const text = block.content.filter(item => item.type === 'text').map(item => item.type === 'text' ? item.text : '').join('\n')
  if (block.isError || block.error) return <pre role="alert">{text || t('artifact.readError')}</pre>
  let value: unknown
  try { value = JSON.parse(text) } catch { return <pre>{text}</pre> }
  if (typeof value !== 'object' || value === null || !('artifact_id' in value)
    || typeof value.artifact_id !== 'string' || !value.artifact_id || value.artifact_id.length > 256
    || !('title' in value) || typeof value.title !== 'string') return <pre>{text}</pre>
  const id = value.artifact_id
  return <Button variant="outline" onClick={() => { openArtifact(sessionId, id) }}>
    <IconDeliverDocRegular />{value.title}
  </Button>
}
