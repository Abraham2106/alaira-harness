import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LineagePanelCard } from './LineagePanelCard.tsx'
import { LineagePanelController } from './lineage-panel-controller.ts'
import { registerSelfImprovingLineageResources } from './lineage-api.ts'
import { en, zh, type SelfImprovingLineageLocaleKey } from './locales.ts'

export type { LineagePanelCardProps } from './LineagePanelCard.tsx'
export type { LineagePanelFace } from './lineage-panel-controller.ts'
export type { SelfImprovingLineageLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'settings.selfImprovingLineage': SelfImprovingLineageLocaleKey
  }
}

export const NS = 'settings.selfImprovingLineage'

export const inject = ['slots', 'locale', 'resources'] as const

/**
 * Register the lineage Plugins page when the host panel is reachable.
 * @param ctx Browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-self-improving-lineage: dictionaries')
  registerSelfImprovingLineageResources(ctx)
  const controller = new LineagePanelController()
  ctx.effect(() => () => { controller.dispose() }, 'ui-settings-self-improving-lineage: controller')

  ctx.effect(() => {
    let mounted: (() => void) | undefined
    const sync = () => {
      if (controller.store.getSnapshot() === null) {
        mounted?.()
        mounted = undefined
        return
      }
      if (mounted) return
      mounted = ctx.slots.inject('plugins.item', () => ctx.slots.register({
        name: 'plugins.item',
        id: 'self-improving-lineage',
        order: 45,
        label: () => t('title'),
        locale: NS,
        inject: () => controller.inject(),
      }, LineagePanelCard))
    }
    sync()
    const off = controller.store.subscribe(sync)
    return () => {
      off()
      mounted?.()
    }
  }, 'ui-settings-self-improving-lineage: page')
}
