/** Candidate files are bounded data, never paths opened on the host filesystem. */
import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import { normalizeArtifact } from './artifact.ts'
import { normalizeTaskPath } from './path.ts'
import type { TaskDefinition } from './types.ts'

export const fileTools:readonly ToolSchema[]=[
  { name:'read_file',description:'Read a task fixture or a file written during this evaluation.',
    parameters:{ type:'object',properties:{ path:{ type:'string' } },required:['path'],additionalProperties:false } },
  { name:'write_file',description:'Write a task output file by relative path.',
    parameters:{ type:'object',properties:{ path:{ type:'string' },text:{ type:'string' } },required:['path','text'],additionalProperties:false } },
]

interface FileReply { isError:boolean;value:Readonly<Record<string,string|number>> }

/** One evaluation owns its output map; input fixtures are read-only fallback data. */
export class EvaluationFiles {
  private outputs=new Map<string,string>()
  constructor(private readonly task:TaskDefinition){}

  /** Validate before an audit allow; commit the returned operation only after authority is rechecked.
   * @param name Fixed file tool name, never a filesystem operation selected by the model.
   * @param value Untrusted JSON arguments; paths and complete output limits are enforced here.
   * @returns Deferred data operation; malformed calls throw without changing outputs.
   */
  prepare(name:string,value:unknown):{ action:string;body:()=>FileReply }{
    if(name!=='read_file'&&name!=='write_file')throw new Error('File evaluation tool is not allowed')
    if(!value||typeof value!=='object'||Array.isArray(value)||!('path'in value)||typeof value.path!=='string'
      ||Object.keys(value).length!==(name==='read_file'?1:2))throw new Error('Invalid file tool arguments')
    const path=normalizeTaskPath(value.path)
    if(name==='read_file')return { action:'evaluation-file-read',body:()=>{
      const fixtures=this.task.manifest.input.fixtures
      const text=this.outputs.get(path)??(Object.hasOwn(fixtures,path)?fixtures[path]:undefined)
      return text===undefined?{ isError:true,value:{ status:'not-found' } }:{ isError:false,value:{ path,text } }
    } }
    if(!('text'in value)||typeof value.text!=='string')throw new Error('Invalid file content')
    const text=value.text,candidate=new Map(this.outputs)
    candidate.set(path,text)
    normalizeArtifact({ files:Object.fromEntries(candidate) },this.task.manifest.limits)
    return { action:'evaluation-file-write',body:()=>{
      this.outputs=candidate
      return { isError:false,value:{ path,bytes:Buffer.byteLength(text) } }
    } }
  }

  /** Return only files actually written through the host tool; final model claims and untouched fixtures are excluded. */
  artifact():{ files:Record<string,string> }{return { files:Object.fromEntries(this.outputs) }}
}
