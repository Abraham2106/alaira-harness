// Profile component (closed list, see profile-patch.ts): narrows the model-visible tools to `config.allow`.
// Narrowing only: it cannot add a tool, and the audited policy still decides every call that reaches a tool.
export const name = 'alaira-tool-surface'
export const inject = ['tools']
const SURFACE = new Set(['read', 'glob', 'grep'])

export function apply(ctx, config) {
  const allow = config?.allow
  if (!Array.isArray(allow) || allow.length === 0 || allow.some(tool => !SURFACE.has(tool))) {
    throw new Error('alaira-tool-surface: allow must be a non-empty subset of read/glob/grep')
  }
  ctx.on('agent/created', ({ agent }) => { agent.ctx.tools.restrict({ allow: [...allow] }) })
}
