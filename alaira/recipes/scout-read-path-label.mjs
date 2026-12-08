/** Present successful read results using the same workspace-relative path the audit will accept. */
import { isWorkspaceRelative } from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'
export const name = 'alaira-scout-read-path-label'

export function relativeReadPresentation(exec, result, decision) {
  if (exec.name !== 'read' || exec.parent !== undefined || result.isError ||
      decision.kind !== 'accept' || Object.hasOwn(decision,'content') || Object.hasOwn(decision,'value')) return decision
  const path = exec.arguments?.file_path
  if (!isWorkspaceRelative(path) || /[<>&\r\n]/.test(path)) return decision
  const render = exec.definition?.output?.render
  if (!render || typeof result.value?.path !== 'string') return decision
  const content = render(exec.arguments, result.value)
  if (!Array.isArray(content) || content.length !== 1 || content[0]?.type !== 'text') return decision
  const block = content[0]
  if (!/^<path>[^\r\n<]*<\/path>\n<type>file<\/type>\n<content>\n/.test(block.text)) return decision
  return { ...decision, content:[{ ...block, text:block.text.replace(
    /^<path>[^\r\n<]*<\/path>/, () => '<path>'+path+'</path>') }] }
}

export function apply(ctx) {
  ctx.on('tools/post-execute', async (exec, result, next) => relativeReadPresentation(exec,result,await next()))
}
