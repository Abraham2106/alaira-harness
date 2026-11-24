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
