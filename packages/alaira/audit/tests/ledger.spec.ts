/** Real temporary SQLite persistence; no transcript, account, GPU or network transport. */
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect,it,onTestFinished } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionId } from '@deepseek-ai/dsh-session'
import { AuditLedger } from '../src/ledger.ts'
import type { AuditFact,AuditOperationId,AuditActorId } from '../src/types.ts'

const fact:AuditFact={
  operation:brandString<AuditOperationId>('operation-1'),actor:brandString<AuditActorId>('owner-1'),
  origin:'local',session:SessionId('session-1'),action:'read_file',
  policy:'policy-1',phase:'decision',result:'allow',
}
async function setup(maximum=100){
  const prefix=join(tmpdir(),'alaira-audit-'),root=await mkdtemp(prefix),path=join(root,'audit.sqlite')
  const handles:AuditLedger[]=[]
  onTestFinished(async()=>{
    for(const handle of handles)handle.close()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned audit fixture')
    await rm(root,{ recursive:true,force:true })
  })
  const open=async()=>{const ledger=await AuditLedger.open(path,maximum);handles.push(ledger);return ledger}
  return { path,open,ledger:await open() }
}

it('retains append order across two real connections and reopening without changing earlier records',async()=>{
  const { ledger,open }=await setup(),other=await open()
  const first=ledger.append(fact)
  other.append({ ...fact,phase:'outcome',result:'success' })
  const second=expect.objectContaining({ sequence:2,previous:first.digest })
  const third=ledger.append({ ...fact,operation:brandString<AuditOperationId>('operation-2') })
  expect(other.read()).toEqual([first,second,third])
  ledger.close();other.close()
  const restored=await open()
  expect(restored.read()[0]).toEqual(first)
  expect(restored.read()).toHaveLength(3)
})

it('rejects SQL update/delete and preserves a decision without inventing a completed outcome',async()=>{
  const { ledger,path }=await setup()
  ledger.append(fact)
  const db=new DatabaseSync(path)
  try{
    expect(()=>{db.exec("UPDATE audit_records SET record='{}'")}).toThrow('append-only')
    expect(()=>{db.exec('DELETE FROM audit_records')}).toThrow('append-only')
  }finally{db.close()}
  expect(ledger.read()).toHaveLength(1)
  expect(ledger.read()[0]?.fact.phase).toBe('decision')
})

it('rejects extra payload fields, invalid identifiers and the retention boundary before altering the ledger',async()=>{
  const { ledger }=await setup(1)
  expect(()=>ledger.append({ ...fact,...{ arguments:'private file contents' } })).toThrow()
  expect(()=>ledger.append({ ...fact,actor:brandString<AuditActorId>('Bearer private secret') })).toThrow()
  expect(ledger.read()).toEqual([])
  ledger.append(fact)
  expect(()=>ledger.append({ ...fact,phase:'outcome',result:'success' })).toThrow('retention bound')
  expect(ledger.read()).toHaveLength(1)
})

it('rejects a stale or malformed on-disk chain without deleting the offending record',async()=>{
  const { ledger,path,open }=await setup()
  ledger.append(fact);ledger.close()
  const db=new DatabaseSync(path)
  try{db.prepare('INSERT INTO audit_records(sequence,record) VALUES(?,?)').run(3,'{}')}
  finally{db.close()}
  await expect(open()).rejects.toThrow()
  const retained=new DatabaseSync(path)
  try{expect(retained.prepare('SELECT count(*) AS count FROM audit_records').get()?.count).toBe(2)}
  finally{retained.close()}
})

it('rejects unsupported schema versions and releases only its own connection',async()=>{
  const { ledger,path,open }=await setup()
  ledger.close();ledger.close()
  expect(()=>ledger.append(fact)).toThrow('closed')
  const db=new DatabaseSync(path)
  try{db.exec('PRAGMA user_version=2')}
  finally{db.close()}
  await expect(open()).rejects.toThrow('Unsupported audit schema')
})

it('detects a changed retained fact even if an external administrator bypasses the SQL trigger',async()=>{
  const { ledger,path,open }=await setup()
  const record=ledger.append(fact);ledger.close()
  const db=new DatabaseSync(path)
  try{
    db.exec('DROP TRIGGER audit_no_update')
    db.prepare('UPDATE audit_records SET record=? WHERE sequence=1')
      .run(JSON.stringify({ ...record,fact:{ ...fact,result:'deny' } }))
  }finally{db.close()}
  await expect(open()).rejects.toThrow('integrity check failed')
})

it('does not reuse a cached prefix when a second connection appends or when retained history rewinds',async()=>{
  const { ledger,path,open }=await setup(),other=await open()
  const first=ledger.append(fact)
  const second=other.append({ ...fact,phase:'outcome',result:'success' })
  expect(ledger.read()).toEqual([first,second])
  const db=new DatabaseSync(path)
  try {
    db.exec(`BEGIN IMMEDIATE;
      DROP TRIGGER audit_no_delete;
      DELETE FROM audit_records WHERE sequence=2;
      CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_records BEGIN
        SELECT RAISE(ABORT,'audit records are append-only'); END;
      COMMIT;`)
    expect(()=>ledger.append({ ...fact,result:'deny' })).toThrow('observed prefix truncated')
    expect(db.prepare('SELECT count(*) AS count FROM audit_records').get()?.count).toBe(1)
  } finally { db.close() }
})

it('refuses another append when the trusted schema changes while the connection is open',async()=>{
  const { ledger,path }=await setup()
  ledger.append(fact)
  const db=new DatabaseSync(path)
  try{
    db.exec('DROP TRIGGER audit_no_update')
    expect(()=>ledger.read()).toThrow('Unexpected audit ledger schema')
    expect(()=>ledger.append(fact)).toThrow('Unexpected audit ledger schema')
    expect(db.prepare('SELECT count(*) AS count FROM audit_records').get()?.count).toBe(1)
  }finally{db.close()}
})
