/** Artifact resources, cards and sidebar compose with the existing deliverables plugin. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { ArtifactRevision } from '@deepseek-ai/dsh-tool-present/types'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import { ARTIFACT_PATH, ARTIFACT_TAB_ID, artifactAddress, parseArtifactAddress, isArtifactRevision } from '../artifacts.ts'
import { ArtifactCards, type ArtifactCardsInjected } from './ArtifactCards.tsx'
import { ArtifactTab, type ArtifactTabInjected } from './ArtifactTab.tsx'
import { artifactDefinition } from './artifact-turns.ts'
import { ArtifactToolRow } from './ArtifactToolRow.tsx'
import type { DeliverablesKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface ResourceProtocolMap { artifact: readonly ArtifactRevision[] }
}
declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightResourceParamsMap { artifact: Record<string, never> }
}

/** Download source only after an explicit user gesture; filenames never become host paths. */
function downloadArtifact(revision: ArtifactRevision): void {
  const extension = revision.format === 'markdown' ? 'md' : revision.format
  const mime = revision.format === 'svg' ? 'image/svg+xml' : revision.format === 'html' ? 'text/html' : 'text/markdown'
  const url = URL.createObjectURL(new Blob([revision.content], { type: `${mime};charset=utf-8` }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${revision.title.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0,80) || 'artifact'}-r${revision.revision}.${extension}`
  anchor.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
}

/** Register the resource and presentation for this plugin's lifetime. */
export function registerArtifacts(ctx: Context, t: (key: DeliverablesKey) => string): void {
  const cardActions = (): ArtifactCardsInjected => ({
    openArtifact: (sessionId, id) => { ctx.sidebarRight.openResource(artifactAddress(sessionId, id)) },
  })
  ctx.uiConversation.events.register(artifactDefinition)
  ctx.effect(() => ctx.resources.register({
    protocol: 'artifact',
    async *open(address, { signal }): AsyncIterable<RemoteResult<readonly ArtifactRevision[]>> {
      const coordinates = parseArtifactAddress(address)
      if (!coordinates) return
      let revisions: ArtifactRevision[] = []
      do {
        try {
          const query = new URLSearchParams({ ...coordinates, after: String(revisions.at(-1)?.revision ?? 0) })
          const response = await fetch(`${ARTIFACT_PATH.slice(1)}?${query}`, { signal, cache: 'no-store' })
          if (!response.ok) throw new Error(`Artifact HTTP ${response.status}`)
          const data: unknown = await response.json()
          if (!Array.isArray(data) || !data.every(isArtifactRevision)
            || data.some(row => row.id !== coordinates.artifactId)) throw new Error('Invalid artifact data.')
          for (const row of data) {
            if (row.revision !== (revisions.at(-1)?.revision ?? 0) + 1) throw new Error('Artifact history has a gap.')
            revisions = [...revisions, row]
          }
          if (signal.aborted) return
          yield { ok: true, value: revisions }
        } catch (error) {
          if (signal.aborted) return
          yield { ok: false, error: Object.assign(new Error(error instanceof Error ? error.message : 'Artifact unavailable'), {
            code: 'gateway/bad-request' as const, details: {}, isDSHRemoteError: true as const,
          }) }
        }
        await new Promise<void>((resolve) => {
          const done = (): void => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
          const timer = setTimeout(done, 2000)
          signal.addEventListener('abort', done, { once: true })
          if (signal.aborted) done()
        })
      } while (!signal.aborted)
    },
  }), 'artifacts: document resource')
  ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
    name: 'conversation.chat.turnTail', id: ARTIFACT_TAB_ID, locale: 'deliverables',
    inject: cardActions,
  }, ArtifactCards))
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
    name: 'tool.call.toolview', key: 'artifact', locale: 'deliverables', inject: cardActions,
  }, ArtifactToolRow))
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: ARTIFACT_TAB_ID, kind: 'artifact', patterns: ['dsh-resource://artifact/**'], priority: 'builtin',
    canOpen: address => parseArtifactAddress(address) !== undefined,
    title: () => t('artifact.title'),
  }), 'artifacts: sidebar type')
  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: ARTIFACT_TAB_ID, locale: 'deliverables',
    inject: (): ArtifactTabInjected => ({ downloadArtifact }),
  }, ArtifactTab))
}
