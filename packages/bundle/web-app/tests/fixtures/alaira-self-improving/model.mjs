// The only substituted boundary is the nondeterministic model; all campaign services are real.
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadTaskCatalog, splitTaskCatalog } from '@deepseek-ai/dsh-alaira-task-suite'

export const name = 'alaira-loader-model-fixture'
export const inject = ['alairaDrivers']
export function apply(ctx) {
  const driverId = process.env.ALAIRA_TEST_DRIVER_ID || 'loader-fixture'
  const provider = driverId.startsWith('alaira-') ? driverId : 'self-improving'
  const split = process.env.ALAIRA_TEST_SEALED_REGRESSION
    ? splitTaskCatalog(loadTaskCatalog(join(process.cwd(), 'catalog')), { seed: 'loader-campaign' }) : undefined
  ctx.effect(() => ctx.alairaDrivers.registerModel({
    metadata: {
      apiVersion: 1, id: driverId, kind: 'model', tools: 'declarative',
      implementation: { name: 'loader-fixture', version: process.env.ALAIRA_TEST_DRIVER_VERSION || '1' },
    },
    async listModels() { return [] },
    async resolveModel(requestProvider, model) {
      if (requestProvider !== provider) throw new Error(`Unexpected model provider ${requestProvider}; expected ${provider}`)
      return { provider: requestProvider, id: model, name: model }
    },
    async dispose() {},
    async *stream(request) {
      if (request.provider !== provider) throw new Error(`Unexpected generation provider ${request.provider}; expected ${provider}`)
      await appendFile(join(process.cwd(), 'requests.jsonl'), JSON.stringify({
        provider: request.provider, model: request.model, messages: request.messages,
        temperature: request.temperature, maxTokens: request.maxTokens,
      }) + '\n')
      const text = request.messages.flatMap(message => message.content)
        .filter(block => block.type === 'text').map(block => block.text).join('\n')
      const proposing = text.includes('Return ONLY JSON')
      const candidate = !proposing && text.includes('CANDIDATE_ACTIVE')
      const regressed = !proposing && text.includes('CANDIDATE_REGRESSION')
      const sealedTask = split?.sealed.tasks.some(task => text.includes(`For ${task.id},`)) ?? false
      const baselineFailure = split?.heldIn.tasks[0]?.id
      const wrong = candidate && !regressed && baselineFailure && text.includes(`For ${baselineFailure},`)
        || regressed && sealedTask && !process.env.ALAIRA_TEST_SEALED_KEEP
      const answer = proposing ? JSON.stringify({ patches: [{
        relativePath: process.env.ALAIRA_TEST_SECOND_PROMOTION ? 'userland/prompts/regression.txt' : 'userland/prompts/candidate.txt',
        content: process.env.ALAIRA_TEST_SECOND_PROMOTION ? 'CANDIDATE_REGRESSION\n' : 'CANDIDATE_ACTIVE\n',
        audit: { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Use the task format', regressionRisks: [] },
      }] }) : candidate && !wrong ? 'OK' : 'wrong'
      yield { type: 'block-end', index: 0, block: { type: 'text', text: answer } }
      if (!(regressed && sealedTask && process.env.ALAIRA_TEST_MISSING_USAGE)) {
        yield { type: 'usage', usage: { inputTokens: candidate ? 40 : 4, outputTokens: candidate ? 40 : 4 } }
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }))
}
