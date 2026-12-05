/** Test-only writer for a disposable DSH journal. No private session lookup. */
import { createHash } from 'node:crypto'
import { writeSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createMessage, createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionSeq, SESSION_FORMAT_VERSION, type SessionId, type SessionEvent, type SessionHeader } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { logPath } from '../../../../../../../packages/session/session-persistence-jsonl/src/format.ts'

const sessionId = brandString<SessionId>('semantic-checkpoint-unknown-outcome')

async function seedInterruptedSession(root: string, cwd: string): Promise<string> {
  const ctx = new Context()
  await ctx.plugin(JsonlSessionPersistence, { root, compression: 'none' })
  const meta: SessionHeader = {
    version: SESSION_FORMAT_VERSION,
    id: sessionId,
    createdAt: 1,
    isSeeded: false,
    cwd,
    delegationDepth: 0,
  }
  const events: SessionEvent[] = [
    { type: 'turn/start', seq: SessionSeq(0), time: 10, data: { turn: 1 } },
    { type: 'step/start', seq: SessionSeq(1), time: 11, data: { turn: 1, step: 1 } },
    {
      type: 'system/message', seq: SessionSeq(2), time: 12,
      data: { turn: 1, step: 1, message: createMessage({ role: 'system', content: [], source: { kind: 'system-prompt' } }) },
      surfaceOp: 'append',
    },
    { type: 'user/message', seq: SessionSeq(3), time: 13, data: createUserMessage({
      content: [{ type: 'text', text: 'Perform one side-effecting remote mutation.' }], source: { kind: 'user' },
    }), surfaceOp: 'append' },
    {
      type: 'assistant/message',
      seq: SessionSeq(4),
      time: 14,
      data: {
        turn: 1,
        step: 1,
        stream: [],
        message: createMessage({
          role: 'assistant',
          content: [{ type: 'tool-call', id: brandString<ToolCallId>('unknown-outcome-call'), name: 'write_remote', arguments: '{"value":1}' }],
          source: {
            kind: 'model',
            ...{ provider: 'deepseek-official', model: 'deepseek-v4-flash' },
          },
        }),
      },
      surfaceOp: 'append',
    },
    {
      type: 'tool/call',
      seq: SessionSeq(5),
      time: 15,
      data: {
        turn: 1,
        step: 1,
        callId: brandString<ToolCallId>('unknown-outcome-call'),
        name: 'write_remote',
        arguments: '{"value":1}',
      },
    },
  ]
  try {
    const handle = await ctx.sessionPersistence.create(meta)
    await handle.append(events)
    await handle.flush()
    // Leave the DSH run unclean after the journal has been flushed.
    const receiptPath = logPath(root, meta.cwd, meta.id, 'none')
    const receipt = createHash('sha256').update(await readFile(receiptPath)).digest('hex')
    // Independent test-owned envelope persisted across the process boundary.
    await writeFile(join(cwd, 'adr005-ledger.json'), JSON.stringify({
      tokenLimit: 10, tokensSpent: 6, callLimit: 2, callsSpent: 1, mayResume: true,
    }), { flag: 'wx' })
    writeSync(1, JSON.stringify({ receiptPath, receipt }) + '\n')
    process.exit(86)
  } finally {
    await ctx.fiber.dispose()
  }
}

const cwd = process.cwd()
if (process.argv[2] !== '--owned-adr005-fixture' || !process.env.DSH_HOME ||
    process.env.DSH_HOME !== join(cwd, '.dsh')) throw new Error('Refusing to seed outside the ADR-005 fixture')
await seedInterruptedSession(join(cwd, '.sessions'), cwd)
