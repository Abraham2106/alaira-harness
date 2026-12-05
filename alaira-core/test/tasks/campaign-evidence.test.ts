import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from '../harness.ts'
import { CampaignEvidenceStore, type CampaignEvidenceKey } from '../../src/tasks/campaign-evidence.ts'

const key: CampaignEvidenceKey = { evaluationId:'eval', partition:'heldIn', taskId:'task', taskVersion:'1.0.0', repetition:1, seed:42, profileDigest:'a'.repeat(64), comparison:{ planDigest:'b'.repeat(64), modelDigest:'c'.repeat(64), evaluatorDigest:'d'.repeat(64) } }
it('projects content-free fields and rejects malformed persisted rows after reopening', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-evidence-schema-'))
  const path = join(root, 'evidence.sqlite')
  try {
    let store = new CampaignEvidenceStore(path)
    store.reserve(key)
    store.settle(key, { status:'pass', cost:{ unit:'tokens', total:7, modelCalls:1, complete:true, secret:'do-not-store' } as never, usage:{ inputTokens:3, outputTokens:4, prompt:'do-not-store' } as never })
    expect(JSON.stringify(store.read('eval'))).not.toContain('do-not-store')
    store.close()
    const corruptions = [
      "UPDATE observations SET status='invented'",
      "UPDATE observations SET usage='{\"inputTokens\":-1,\"outputTokens\":8}'",
      "UPDATE observations SET usage='{\"inputTokens\":3,\"outputTokens\":5}'",
      "UPDATE observations SET cost='{\"unit\":\"tokens\",\"total\":7,\"modelCalls\":1,\"complete\":true,\"extra\":\"secret\"}'",
      "UPDATE observations SET state='reserved'",
      "UPDATE observations SET state='failed'",
      `UPDATE observations SET policy_audit='{"state":"complete","violations":-1}'`,
    ]
    for (const sql of corruptions) {
      const db = new DatabaseSync(path)
      db.exec("UPDATE observations SET state='completed',status='pass',cost='{\"unit\":\"tokens\",\"total\":7,\"modelCalls\":1,\"complete\":true}',usage='{\"inputTokens\":3,\"outputTokens\":4}'")
      db.exec(sql); db.close()
      store = new CampaignEvidenceStore(path)
      expect(() => store.read('eval')).toThrow('Untrusted evidence row')
      store.close()
    }
  } finally { await rm(root, { recursive:true, force:true }) }
})

it('migrates old evidence without inventing audit coverage and persists new session summaries exactly', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-evidence-audit-'))
  const path = join(root, 'evidence.sqlite')
  try {
    const old = new DatabaseSync(path)
    old.exec(`PRAGMA user_version=1;PRAGMA application_id=0x41484556;
      CREATE TABLE observations(
        evaluation_id TEXT NOT NULL, partition_name TEXT NOT NULL, task_id TEXT NOT NULL, task_version TEXT NOT NULL,
        repetition INTEGER NOT NULL, seed INTEGER, identity TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('reserved','completed','failed')), status TEXT, cost TEXT, usage TEXT,
        PRIMARY KEY(evaluation_id, partition_name, task_id, task_version, repetition)
      ) STRICT`)
    const { profileDigest, comparison } = key
    const cost = { unit: 'tokens' as const, total: 7, modelCalls: 1, complete: true }
    const usage = { inputTokens: 3, outputTokens: 4 }
    old.prepare("INSERT INTO observations VALUES(?,?,?,?,?,?,?,'completed','pass',?,?)").run(
      key.evaluationId, key.partition, key.taskId, key.taskVersion, key.repetition, key.seed,
      JSON.stringify({ profileDigest, ...comparison }), JSON.stringify(cost), JSON.stringify(usage),
    )
    old.close()

    const freshKey = { ...key, taskId: 'next' }
    const policyAudit = { state: 'complete', violations: 1 } as const
    const store = new CampaignEvidenceStore(path)
    try {
      expect(store.read('eval')).toEqual([{ key, state: 'completed', status: 'pass', cost, usage }])
      store.reserve(freshKey)
      expect(() => store.settle(freshKey, { status: 'pass', cost, usage,
        policyAudit: { ...policyAudit, session: 'do-not-store' } as never })).toThrow('Invalid evidence result')
      expect(() => store.settle(freshKey, { status: null, cost, failed: true, policyAudit })).toThrow('Invalid evidence result')
      store.settle(freshKey, { status: 'pass', cost, usage, policyAudit })
    } finally { store.close() }
    const reopened = new CampaignEvidenceStore(path)
    try {
      const rows = reopened.read('eval')
      expect(rows.find(row => row.key.taskId === 'task')?.policyAudit).toBe(undefined)
      expect(rows.find(row => row.key.taskId === 'next')?.policyAudit).toEqual(policyAudit)
    } finally { reopened.close() }
  } finally { await rm(root, { recursive: true, force: true }) }
})

it('commits an evidence group all-or-none and leaves a prior reservation unchanged', async()=>{
  const root=await mkdtemp(join(tmpdir(),'alaira-evidence-batch-'))
  const path=join(root,'observations.sqlite')
  try {
    let store=new CampaignEvidenceStore(path)
    store.reserve(key)
    const one={...key,taskId:'first-new'}, two={...key,taskId:'second-new'}
    expect(()=>store.reserveBatch([one,key,two])).toThrow('reservation rejected')
    expect(store.read(key.evaluationId).map(row=>row.key.taskId)).toEqual([key.taskId])
    store.reserveBatch([one,two])
    store.close()
    store=new CampaignEvidenceStore(path)
    try {
      expect(store.read(key.evaluationId).map(row=>row.key.taskId)).toEqual([one.taskId,two.taskId,key.taskId])
    } finally { store.close() }
  } finally {await rm(root,{recursive:true,force:true})}
})
