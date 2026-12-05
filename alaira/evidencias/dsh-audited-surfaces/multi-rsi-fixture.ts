/** Deterministic test provider. It exercises the SDK, tools and audit, not model quality. */
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LlmAdapter, type GenerateOptions, type StreamChunk, type ToolCallId, type RequestMessage } from '@deepseek-ai/dsh-llm'

const routing = [
  {domain:'Biblioteca',state:'ATRASADO',output:'AVISAR'},
  {domain:'Soporte',state:'DUPLICADO',output:'UNIR'},
  {domain:'Biblioteca',state:'RESERVADO',output:'APARTAR'},
  {domain:'Soporte',state:'ESCALADO',output:'DERIVAR'},
]
const directive = (rule: typeof routing[number]) => `${rule.domain} ${rule.state}→${rule.output}`
class RsiFixtureAdapter extends LlmAdapter {
  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const textOf = (message: RequestMessage | undefined) => message?.content
      .flatMap(block => block.type === 'text' ? [block.text] : []).join('') ?? ''
    const task = options.messages.filter(message => message.role === 'user').map(textOf).join(' ')
    const evidence = options.tools?.some(tool => tool.name === 'alaira_read_held_in') === true
    const last = options.messages.at(-1)
    yield { type: 'usage', usage: { inputTokens: 11, outputTokens: 3 } }
    if (last?.role !== 'tool') {
      const id = brandString<ToolCallId>('rsi-fixture-call')
      const name = evidence ? 'alaira_read_held_in' : 'skill'
      const args = evidence ? '{}' : '{"name":"alaira-format-lab"}'
      yield { type:'block-start',index:0,blockType:'tool-call' }
      yield { type:'tool-call-delta',index:0,id,name,argumentsDelta:args }
      yield { type:'block-end',index:0,block:{type:'tool-call',id,name,arguments:args} }
      yield { type:'finish',reason:{kind:'tool-calls'} }
      return
    }
    const result=textOf(last)
    // Match the held-in input shape, not the task ID, and actually require a tool result.
    const ablation = result.includes('ARCHIVAR')
    const route = routing.find(rule=>task.includes(rule.domain+':')&&task.includes(rule.state)&&result.includes(directive(rule)))
    const text=ablation
      ? evidence
        ? JSON.stringify({skillBody:routing.filter(rule=>result.includes(directive(rule))||result.includes(rule.output))
          .map(directive).join('; ')+'; demás ARCHIVAR.'})
        : route?.output ?? 'ARCHIVAR'
      : evidence
      ? JSON.stringify({skillBody: result.includes('BLOQUEADO')?'URGENTE→REVISAR; BLOQUEADO→RETENER; por defecto LISTO.':'URGENTE→REVISAR; por defecto LISTO.'})
      : task.includes('URGENTE') && result.includes('URGENTE→REVISAR') ? 'REVISAR'
      : task.includes('BLOQUEADO') && result.includes('BLOQUEADO→RETENER') ? 'RETENER'
      : result.includes('LISTO') ? 'LISTO' : 'FIXTURE-MISSING-SKILL'
    yield { type:'block-start',index:0,blockType:'text' }
    yield { type:'text-delta',index:0,text }
    yield { type:'block-end',index:0,block:{type:'text',text} }
    yield { type:'finish',reason:{kind:'stop'} }
  }
}
export const name='alaira-rsi-fixture-llm'
export const inject=['llm']
export function apply(ctx: Context): void {
  ctx.llm.registerAdapter(['rsi-fixture'],new RsiFixtureAdapter())
}
