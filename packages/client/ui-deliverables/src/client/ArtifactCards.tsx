/** Compact artifact entries beside the existing turn deliverables. */
import { Button, IconDeliverDocRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ArtifactCard } from './artifact-turns.ts'
import type { NS } from './locales.ts'
import css from './Deliverables.module.css'

export interface ArtifactCardsInjected { openArtifact: (sessionId: string, artifactId: string) => void }

/** Show the latest revision per artifact created in this closing turn. */
export function ArtifactCards({ turn, seq, sessionId, t, openArtifact }:
  PropsRuntime<'conversation.chat.turnTail'> & PropsLocale<typeof NS> & InjectFace<ArtifactCardsInjected>) {
  const cards = new Map<string, ArtifactCard>()
  for (const card of turn.data.get('artifacts')?.revisions ?? []) if (card.seq < seq) cards.set(card.id, card)
  if (!cards.size) return null
  return <div className={css.root}>
    <span className={css.description}>{t('artifact.title')}</span>
    <div className={css.presented}>
      {[...cards.values()].map(card => <Button key={card.id} variant="outline" onClick={() => { openArtifact(sessionId, card.id) }}>
        <IconDeliverDocRegular /><span>{card.title}</span><small>{card.format.toUpperCase()} · {card.revision}</small>
      </Button>)}
    </div>
  </div>
}
