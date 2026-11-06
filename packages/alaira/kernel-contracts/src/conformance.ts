/** Executable behavior checks shared by synthetic and native driver suites; no provider is substituted here. */
import { isDeepStrictEqual } from 'node:util'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { ResolvedSubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import type { AgentDriver, AgentDriverResult, DriverAuditRecord, DriverAuditSink, ModelDriver } from './types.ts'

/**
 * Exercise model discovery, resolution and streamed completion using the supplied real or synthetic request.
 * @param driver Implementation under test; the caller owns disposal and any native resources.
 * @param request Exact provider/model/messages/tools with one operation signal.
 * @returns Observed chunks; error/cancelled, missing/duplicate or post-terminal output fails.
 */
export async function exerciseModelDriverContract(driver: ModelDriver, request: GenerateOptions): Promise<StreamChunk[]> {
  if ((driver.metadata.apiVersion as number) !== 1 || (driver.metadata.kind as string) !== 'model') throw new Error('Invalid model driver metadata')
  const models = await driver.listModels(request.provider)
  if (!models.some(row => row.provider === request.provider && row.id === request.model)) throw new Error('Model was not discoverable')
  const resolved = await driver.resolveModel(request.provider, request.model, request.signal)
  if (resolved.id !== request.model || resolved.provider !== request.provider) throw new Error('Resolved another model')
  const chunks: StreamChunk[] = []
  let finished = false
  for await (const chunk of driver.stream(request)) {
    if (finished) throw new Error('Driver emitted after completion')
    chunks.push(chunk)
    if (chunk.type === 'finish') {
      if (chunk.reason.kind === 'error') throw new Error('Driver completed with a provider failure')
      if (chunk.reason.kind === 'aborted') throw new Error('Driver completed with cancellation')
      finished = true
    }
  }
  if (!finished) throw new Error('Driver did not emit completion')
  return chunks
}

/**
 * Exercise agent publication and settle its owned handle before returning or propagating failure.
 * @param driver Implementation under test; the caller retains its registration.
 * @param request Upstream parent/context/tools policy and the single operation signal.
 * @returns Actual upstream outcome plus any typed driver failure.
 */
export async function exerciseAgentDriverContract(driver: AgentDriver, request: ResolvedSubagentStartRequest): Promise<AgentDriverResult> {
  if ((driver.metadata.apiVersion as number) !== 1 || (driver.metadata.kind as string) !== 'agent') throw new Error('Invalid agent driver metadata')
  const run = await driver.start(request)
  let result: AgentDriverResult
  try {
    result = await run.result
    if (result.stopReason !== 'completed') throw new Error(`Agent did not complete: ${result.stopReason}`)
  } catch (error) {
    try { await run.dispose() }
    catch (cleanup) { throw new AggregateError([error, cleanup], 'Agent result and cleanup failed') }
    throw error
  }
  await run.dispose()
  return result
}

/**
 * Check committed append/readback and preservation of the existing audit prefix.
 * @param sink Actual or synthetic audit writer under test; this helper supplies no storage backend.
 * @param read Readback projected to the writer's admitted driver records in commit order.
 * @param records Two host-authored synthetic invocation records in an isolated test log.
 * @returns Fulfillment only if both appends are visible and earlier records remain unchanged.
 */
export async function exerciseDriverAuditContract(
  sink: DriverAuditSink,
  read: () => Promise<readonly DriverAuditRecord[]>,
  records: readonly [DriverAuditRecord, DriverAuditRecord],
): Promise<void> {
  const expected = [...structuredClone(await read())]
  for (const record of records) {
    expected.push(structuredClone(record))
    await sink.append(record)
    if (!isDeepStrictEqual(await read(), expected)) throw new Error('Audit append changed or lost the committed prefix')
  }
}
