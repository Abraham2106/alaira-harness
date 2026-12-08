/** Experiment-only model-facing narrowing. Do not change tool policy or audit authority. */
export const name = 'alaira-scout-read-surface'
export const inject = ['tools']

export function apply(ctx) {
  ctx.on('agent/created', ({ agent }) => {
    // Fail closed if the selected SDK deployment does not expose a required reader.
    // Scope disposal removes the restriction; it never reaches another SDK host.
    agent.ctx.tools.restrict({ allow: ['read', 'glob', 'grep'] })
  })
}
