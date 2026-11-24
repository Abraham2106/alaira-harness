/** Usage facts stay inside the existing audit label. */
import { expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuditLedger } from '../../../alaira/audit/src/ledger.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { DriverAuditRecord, DriverId, DriverRunId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { driverAuditFact } from '../src/driver-audit.ts'

const record = {
  runId: brandString<DriverRunId>('run'),
  sessionId: SessionId('session'),
  driverId: brandString<DriverId>('alaira-ollama'),
  origin: 'local',
  phase: 'completed',
  at: '2026-11-11T00:00:00.000Z',
  native: { engine: 'alaira-ollama-bridge', version: '1' },
  usage: { inputTokens: 10, outputTokens: 4, latencyMs: 12 },
} satisfies DriverAuditRecord

it('encodes tokens and version without a prompt', () => {
  expect(driverAuditFact(record)).toMatchObject({
    action: 'model-call.i10.o4.ms12',
    policy: 'alaira-ollama-bridge/1',
    result: 'success',
    origin: 'local',
  })
  expect(JSON.stringify(driverAuditFact(record))).not.toMatch(/prompt|file_path/)
})

it('persists native usage in the real audit ledger, including versions with unsupported label characters', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-driver-audit-'))
  const path = join(root, 'audit.sqlite')
  let ledger = await AuditLedger.open(path, 32)
  try {
    ledger.append(driverAuditFact(record) as Parameters<AuditLedger['append']>[0])
    ledger.append(driverAuditFact({ ...record, native: { engine: 'native engine', version: '1+cuda@build' } }) as Parameters<AuditLedger['append']>[0])
    ledger.close()
    ledger = await AuditLedger.open(path, 32)
    const rows = ledger.read()
    expect(rows).toHaveLength(2)
    expect(rows[0]?.fact.policy).toBe('alaira-ollama-bridge/1')
    expect(rows[1]?.fact.policy).toMatch(/^model-runtime\/sha256-[a-f0-9]{64}$/)
    expect(rows[0]?.fact.action).toBe('model-call.i10.o4.ms12')
  } finally { ledger.close(); await rm(root, { recursive: true, force: true }) }
})
