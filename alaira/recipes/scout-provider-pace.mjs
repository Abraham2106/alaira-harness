/** Research-host pacing. This does not retry or change any tool permissions. */
import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { setTimeout } from 'node:timers/promises'

export const name = 'alaira-scout-provider-pace'
export function apply(ctx, config) {
  if (!isAbsolute(config?.statePath ?? '') || !Number.isSafeInteger(config?.gapMs) ||
      config.gapMs < 250 || config.gapMs > 30000) throw new Error('Invalid scout pacing config')

  let active = false
  const mark = () => writeFileSync(config.statePath, String(Date.now()), {mode:0o600})
  const last = () => {
    try {
      const raw = readFileSync(config.statePath,'utf8')
      if (!/^\d{1,16}$/.test(raw)) throw new Error('Invalid scout pacing timestamp')
      return Number(raw)
    } catch (error) {
      if (error?.code === 'ENOENT') return 0
      throw error
    }
  }
  ctx.on('agent/request', async ({signal}, next) => {
    if (active) throw new Error('Scout does not allow overlapping model requests')
    const plan = await next()
    const delay = config.gapMs - (Date.now() - last())
    if (delay > 0) await setTimeout(delay, undefined, {signal})
    signal.throwIfAborted()
    mark()
    active = true
    return plan
  })
  ctx.on('session/event', (_session, event) => {
    if (active && ['assistant/message','assistant/attempt','turn/end'].includes(event.type)) {
      mark()
      active = false
    }
  })
}
