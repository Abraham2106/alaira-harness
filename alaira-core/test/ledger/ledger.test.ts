/** Real temporary SQLite persistence; no prompts, partition contents or GPU transport. */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname,join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import { createHostMarkCredential,issueVerificationMark,issueAcceptedCandidateMark } from '../../src/ledger/marks.ts'
import type { ExperimentEntry } from '../../src/ledger/ledger.ts'

const zero='0'.repeat(64)
const entry:ExperimentEntry={
  roundId:'round-1',candidateId:'candidate-1',diffDigest:zero,
  auditRecord:{
    runId:'run-1',driverId:'driver-1',origin:'evaluation',phase:'completed',at:'1970-01-01T00:00:00.000Z',
    native:{ engine:'scripted',version:'1.0.0',modelDigest:zero },
    usage:{ inputTokens:10,outputTokens:5,latencyMs:12 },
  },
  partitionMetrics:{
    heldIn:{ meanP:0.8,cost:12,violations:0 },heldOut:{ meanP:0.7,cost:11,violations:0 },
  },
  gateVersion:'gamma-1',driverVersion:'1.0.0',driverFingerprint:zero,
  seeds:{ heldIn:zero,heldOut:zero,sealed:zero },decision:'accept',reasonCodes:['R1','R2'],
}

async function setup(maximum=100){
  const prefix=join(tmpdir(),'alaira-experiment-'),root=await mkdtemp(prefix),path=join(root,'experiment.sqlite')
  const handles:ExperimentLedger[]=[]
  onTestFinished(async()=>{
    for(const handle of handles)handle.close()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned experiment fixture')
    await rm(root,{ recursive:true,force:true })
  })
  const open=async()=>{const ledger=await ExperimentLedger.open(path,maximum);handles.push(ledger);return ledger}
  return { root,path,open,ledger:await open() }
}

it('appends monotonic experiment records, exports a reproducible campaign snapshot, and emits a host verification mark',async()=>{
  const { path,ledger }=await setup()
  const first=ledger.appendCandidate(entry)
  const second=ledger.appendCandidate({ ...entry,candidateId:'candidate-2',decision:'reject',reasonCodes:['R1'] })
  expect(second.previous).toBe(first.digest)
  expect(ledger.read()).toHaveLength(2)

  const snapshot=await ledger.exportSnapshot('campaign-r1.jsonl')
  const contents=await readFile(join(dirname(path),'campaign-r1.jsonl'),'utf8')
  expect(snapshot.records).toBe(2)
  expect(createHash('sha256').update(contents).digest('hex')).toBe(snapshot.sha256)
  expect(contents).toBe(ledger.read().map(record=>JSON.stringify(record)+'\n').join(''))

  const credential=createHostMarkCredential('kernel-host-1')
  const mark=issueVerificationMark(credential,ledger,{
    artifactDigest:entry.diffDigest,gateVersion:entry.gateVersion,suiteDigest:zero,metricsDigest:zero,
  })
  expect(mark.digest).toBe(createHash('sha256').update(JSON.stringify({
    artifactDigest:entry.diffDigest,gateVersion:entry.gateVersion,suiteDigest:zero,metricsDigest:zero,ledgerSequence:2,
  })).digest('hex'))
  expect(ledger.read()).toHaveLength(3)
  expect(ledger.read().at(-1)?.payload).toEqual({ kind:'verification-mark',mark:mark.body })
})

it('rejects ledger-untrusted corruption and verification marks without host actor credential',async()=>{
  const { path,open,ledger }=await setup()
  ledger.appendCandidate(entry);ledger.close()
  const db=new DatabaseSync(path)
  try{db.prepare('INSERT INTO experiment_records(sequence,record) VALUES(?,?)').run(2,'{}')}
  finally{db.close()}
  await expect(open()).rejects.toThrow('ledger-untrusted')

  const clean=await ExperimentLedger.open(join(dirname(path),'ledger-clean.sqlite'),100)
  clean.appendCandidate(entry)
  expect(()=>issueVerificationMark({ actor:'forged-host' } as never,clean,{
    artifactDigest:zero,gateVersion:'gamma-1',suiteDigest:zero,metricsDigest:zero,
  })).toThrow('verification-mark-unauthorized')
  clean.close()
})

it('requires host authority and the prepared tip before committing the accepted pair', async () => {
  const { ledger } = await setup(4)
  const input = { artifactDigest: zero, gateVersion: entry.gateVersion, suiteDigest: zero, metricsDigest: zero }
  expect(() => issueAcceptedCandidateMark({ actor: 'forged' } as never, ledger, entry, input, zero)).toThrow('unauthorized')
  expect(ledger.read()).toHaveLength(0)
  const prior = ledger.appendCandidate({ ...entry, decision: 'keep' })
  const credential = createHostMarkCredential('kernel-atomic-pair')
  expect(() => issueAcceptedCandidateMark(credential, ledger, entry, input, zero)).toThrow('tip changed')
  expect(ledger.read()).toEqual([prior])
  expect(() => issueAcceptedCandidateMark(credential, ledger, entry, { ...input, gateVersion: 'other' }, prior.digest))
    .toThrow('gate version mismatch')
  expect(ledger.read()).toEqual([prior])
  const mark = issueAcceptedCandidateMark(credential, ledger, entry, input, prior.digest)
  expect(mark.body.ledgerSequence).toBe(2)
  expect(ledger.read()).toHaveLength(3)
})

it('requires an explicit rollback transition and consumption before recording a sealed decision', async () => {
  const { ledger } = await setup()
  const sealedDecision = {
    checkId: 'late-regression', policyDigest: zero, baselineCheckpointId: 'baseline', candidateCheckpointId: 'candidate',
    baselineReceiptDigest: zero, candidateReceiptDigest: zero, lateRegressions: 1,
  }
  expect(() => ledger.appendCandidate({ ...entry, sealedDecision })).toThrow('Sealed decision requires')
  expect(() => ledger.appendCandidate({ ...entry, decision: 'rollback', sealedDecision })).toThrow('Sealed decision requires')
  expect(ledger.read()).toHaveLength(0)
  const rollback: ExperimentEntry = {
    ...entry, decision: 'rollback', sealedDecision,
    transition: { fromProfileDigest: zero, toProfileDigest: 'a'.repeat(64) },
    reasonCodes: ['dsl-checkpoint-regression', 'sealed-partition-consumed'],
  }
  ledger.appendCandidate(rollback)
  expect(ledger.read().at(-1)?.payload).toEqual({ kind: 'candidate', entry: rollback })
})

it('revalidates write tips after another connection appends or corrupts an older row', async () => {
  const { ledger, open, path } = await setup()
  const first = ledger.appendCandidate(entry)
  const other = await open()
  const second = other.appendCandidate({ ...entry, candidateId:'other' })
  expect(() => ledger.appendCandidate(entry, first.digest)).toThrow('tip changed')
  const third = ledger.appendCandidate(entry, second.digest)
  expect(third.sequence).toBe(3)
  const raw = new DatabaseSync(path)
  try {
    raw.exec('DROP TRIGGER experiment_no_update')
    raw.prepare('UPDATE experiment_records SET record = ? WHERE sequence = 1').run('{}')
    expect(() => ledger.appendCandidate(entry)).toThrow('ledger-untrusted')
    expect(() => ledger.read()).toThrow('ledger-untrusted')
    expect(raw.prepare('SELECT COUNT(*) AS total FROM experiment_records').get()?.total).toBe(3)
  } finally { raw.close() }
})

it('does not let a returned record or a rejected transaction advance the cached tip', async () => {
  const { ledger } = await setup(5)
  const first = ledger.appendCandidate(entry)
  const currentDigest = first.digest
  first.digest = zero
  first.sequence = 4
  const input={artifactDigest:zero,gateVersion:'other',suiteDigest:zero,metricsDigest:zero}
  const credential=createHostMarkCredential('cache-rollback')
  expect(()=>issueAcceptedCandidateMark(credential,ledger,entry,input,currentDigest)).toThrow('gate version mismatch')
  const second=ledger.appendCandidate(entry,currentDigest)
  expect(second.sequence).toBe(2)
  expect(second.previous).toBe(currentDigest)
})

it('rejects an unexpected insert trigger before it can mutate the retained chain', async () => {
  const { ledger, path } = await setup()
  const first=ledger.appendCandidate(entry)
  const raw=new DatabaseSync(path)
  try{
    raw.exec("DROP TRIGGER experiment_no_update; CREATE TRIGGER unexpected AFTER INSERT ON experiment_records BEGIN UPDATE experiment_records SET record='{}' WHERE sequence=1; END;")
    expect(()=>ledger.appendCandidate(entry,first.digest)).toThrow('unexpected experiment schema')
    expect(()=>ledger.read()).toThrow('unexpected experiment schema')
    expect(raw.prepare('SELECT record FROM experiment_records WHERE sequence=1').get()?.record).toBe(JSON.stringify(first))
  }finally{raw.close()}
})

it('observes detached committed tips and rejects a witnessed rewind', async () => {
  const { ledger, open, path }=await setup()
  const first=ledger.appendCandidate(entry)
  const external=await open()
  const second=external.appendCandidate({...entry,candidateId:'next'})
  expect(ledger.readTip()).toEqual({sequence:2,digest:second.digest})
  expect(()=>ledger.appendVerificationMarkPayload({artifactDigest:zero,gateVersion:'gamma-1',
    suiteDigest:zero,metricsDigest:zero,ledgerSequence:2},first.digest)).toThrow('tip changed')
  const raw=new DatabaseSync(path)
  try {
    raw.exec(`BEGIN IMMEDIATE;
      DROP TRIGGER experiment_no_delete;
      DELETE FROM experiment_records WHERE sequence=2;
      CREATE TRIGGER experiment_no_delete BEFORE DELETE ON experiment_records BEGIN
        SELECT RAISE(ABORT,'experiment records are append-only'); END;
      COMMIT;`)
    expect(()=>ledger.readTip()).toThrow('observed experiment prefix truncated')
  } finally { raw.close() }
})
