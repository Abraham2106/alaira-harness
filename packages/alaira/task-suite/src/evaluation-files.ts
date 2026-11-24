/** Candidate file tools operate on one confined session workspace, never a host map. */
import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import { normalizeArtifact } from './artifact.ts'
import { normalizeTaskPath } from './path.ts'
import type { EvaluationWorkspaceSession } from './evaluation-session.ts'
import type { TaskDefinition } from './types.ts'

export const fileTools:readonly ToolSchema[]=[
  { name:'read_file',description:'Read a task fixture or a file written during this evaluation.',
    parameters:{ type:'object',properties:{ path:{ type:'string' } },required:['path'],additionalProperties:false } },
  { name:'write_file',description:'Write a task output file by relative path.',
    parameters:{ type:'object',properties:{ path:{ type:'string' },text:{ type:'string' } },required:['path','text'],additionalProperties:false } },
]

interface FileReply { isError:boolean;value:Readonly<Record<string,string|number>> }

export type UserlandWriteIntent = { readonly path:string; readonly text:string }

/**
 * Parse a workspace-write handler payload. Only `{ writes:[{path,text}] }` is accepted.
 * Paths are session-relative; this is not OS confinement.
 */
export function parseUserlandWriteIntent(value:unknown):readonly UserlandWriteIntent[]{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid userland write intent')
  const keys=Object.keys(value)
  if(keys.length!==1||keys[0]!=='writes')throw new Error('Invalid userland write intent')
  const writes=(value as{ writes:unknown }).writes
  if(!Array.isArray(writes)||writes.length<1||writes.length>8)throw new Error('Invalid userland write intent')
  const out:UserlandWriteIntent[]=[]
  const seen=new Set<string>()
  for(const entry of writes){
    if(!entry||typeof entry!=='object'||Array.isArray(entry))throw new Error('Invalid userland write intent')
    const record=entry as Record<string,unknown>
    if(Object.keys(record).length!==2||typeof record.path!=='string'||typeof record.text!=='string'){
      throw new Error('Invalid userland write intent')
    }
    const path=normalizeTaskPath(record.path)
    if(seen.has(path))throw new Error('Invalid userland write intent')
    seen.add(path)
    out.push({ path,text:record.text })
  }
  return out
}

/** One evaluation owns a session workspace; verification reads bytes back from that workspace. */
export class EvaluationFiles {
  private readonly written=new Set<string>()
  /** Limit checks only; verifier evidence is always read back from the session. */
  private readonly limits=new Map<string,string>()
  constructor(
    private readonly task:TaskDefinition,
    private readonly session:EvaluationWorkspaceSession,
    private readonly signal:AbortSignal,
  ){}

  /** Validate before an audit allow; commit the returned operation only after authority is rechecked.
   * @param name Fixed file tool name, never a filesystem operation selected by the model.
   * @param value Untrusted JSON arguments; paths and complete output limits are enforced here.
   * @returns Deferred workspace operation; malformed calls throw without mutating the session.
   */
  prepare(name:string,value:unknown):{ action:string;body:()=>Promise<FileReply> }{
    if(name!=='read_file'&&name!=='write_file')throw new Error('File evaluation tool is not allowed')
    if(!value||typeof value!=='object'||Array.isArray(value)||!('path'in value)||typeof value.path!=='string'
      ||Object.keys(value).length!==(name==='read_file'?1:2))throw new Error('Invalid file tool arguments')
    const path=normalizeTaskPath(value.path)
    if(name==='read_file')return { action:'evaluation-file-read',body:async()=>{
      const text=await this.session.readFile(path,this.signal)
      return text===undefined?{ isError:true,value:{ status:'not-found' } }:{ isError:false,value:{ path,text } }
    } }
    if(!('text'in value)||typeof value.text!=='string')throw new Error('Invalid file content')
    const text=value.text,candidate=new Map(this.limits)
    candidate.set(path,text)
    normalizeArtifact({ files:Object.fromEntries(candidate) },this.task.manifest.limits)
    return { action:'evaluation-file-write',body:async()=>{
      await this.session.writeFile(path,text,this.signal)
      this.written.add(path)
      this.limits.set(path,text)
      return { isError:false,value:{ path,bytes:Buffer.byteLength(text) } }
    } }
  }

  /** Bind a workspace-write handler payload onto this session before any host filesystem write. */
  prepareUserlandWrites(value:unknown):{ action:string;body:()=>Promise<FileReply> }{
    const writes=parseUserlandWriteIntent(value)
    const candidate=new Map(this.limits)
    for(const write of writes)candidate.set(write.path,write.text)
    normalizeArtifact({ files:Object.fromEntries(candidate) },this.task.manifest.limits)
    return { action:'evaluation-userland-write',body:async()=>{
      for(const write of writes){
        await this.session.writeFile(write.path,write.text,this.signal)
        this.written.add(write.path)
        this.limits.set(write.path,write.text)
      }
      return { isError:false,value:{ files:writes.length } }
    } }
  }

  /** Return only files that exist in the workspace after tool calls; model claims are not trusted. */
  async artifact():Promise<{ files:Record<string,string> }>{
    const files:Record<string,string>={}
    for(const path of [...this.written].sort()){
      const text=await this.session.readFile(path,this.signal)
      if(text!==undefined)files[path]=text
    }
    return { files }
  }
}
