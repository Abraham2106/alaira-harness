/** Session workspace persistence; Docker checks opt in explicitly. */
import { expect, it } from '../harness.ts'
import { TaskSuiteError } from '../../src/tasks/error.ts'
import { evaluateTask } from '../../src/tasks/runner.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import { workContainerPath } from '../../src/tasks/path.ts'
import { DockerEvaluationRunner } from '../../src/tasks/isolation.ts'
import type { EvaluationWorkspaceSession } from '../../src/tasks/evaluation-session.ts'

const fileTask=parseTaskManifest({ suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'file-output',version:'1.0.0',title:'Write output',
  modality:'files',input:{ fixtures:{} },
  verifier:{ kind:'file-set',expected:{ 'result.txt':{ kind:'text',text:'OK' } },allowExtra:false } },'inline-session')

class MapEvaluationSession implements EvaluationWorkspaceSession {
  private readonly files=new Map<string,string>()
  async readFile(path:string):Promise<string|undefined>{
    return this.files.get(workContainerPath(path).replace(/^\/work\//,''))
  }
  async writeFile(path:string,text:string):Promise<void>{
    const relative=workContainerPath(path).replace(/^\/work\//,'')
    this.files.set(relative,text)
  }
  async close():Promise<{ cleanupConfirmed:boolean }>{return { cleanupConfirmed:true }}
  async exec(script:string):Promise<{ status:'completed'|'failed';stdout:string;exitCode:number|null }>{
    const target=script.match(/TARGET='([^']+)'/)?.[1]
    const b64=script.match(/B64='([^']+)'/)?.[1]
    if(target&&b64&&script.includes('base64 -d')){
      const relative=target.replace(/^\/work\//,'')
      this.files.set(relative,Buffer.from(b64,'base64').toString('utf8'))
      return { status:'completed',stdout:'',exitCode:0 }
    }
    if(target&&script.includes('cat "$TARGET"')){
      const relative=target.replace(/^\/work\//,'')
      if(!this.files.has(relative))return { status:'completed',stdout:'',exitCode:3 }
      return { status:'completed',stdout:this.files.get(relative)!,exitCode:0 }
    }
    return { status:'failed',stdout:'',exitCode:1 }
  }
}

it('rejects escaping workspace paths before any container dispatch',async()=>{
  expect(()=>workContainerPath('../outside.txt')).toThrow(TaskSuiteError)
  expect(()=>workContainerPath('C:/Windows/win.ini')).toThrow(TaskSuiteError)
  const session=new MapEvaluationSession()
  await expect(session.writeFile('../outside.txt','x')).rejects.toThrow(TaskSuiteError)
})

it('second exec observes the first exec write and the verifier fails when the file is absent',async()=>{
  const session=new MapEvaluationSession()
  const target=workContainerPath('result.txt')
  const payload=Buffer.from('OK','utf8').toString('base64')
  const write=`set -eu
TARGET='${target}'
B64='${payload}'
mkdir -p "$(dirname "$TARGET")"
printf '%s' "$B64" | base64 -d > "$TARGET"
`
  const read=`set -eu
TARGET='${target}'
if [ ! -f "$TARGET" ]; then exit 3; fi
cat "$TARGET"
`
  expect((await session.exec(write)).exitCode).toBe(0)
  expect((await session.exec(read)).stdout).toBe('OK')
  expect((await evaluateTask(fileTask,{ files:{} })).status).toBe('fail')
  expect((await evaluateTask(fileTask,{ files:{ 'result.txt':'OK' } })).status).toBe('pass')
})

const dockerConfigured=!!process.env.ALAIRA_EVAL_DOCKER&&!!process.env.ALAIRA_EVAL_IMAGE
const docker=dockerConfigured?it:it.skip

docker('persists /work files across real exec calls in one container',async()=>{
  const runner=new DockerEvaluationRunner({ executable:process.env.ALAIRA_EVAL_DOCKER!,image:process.env.ALAIRA_EVAL_IMAGE! })
  const session=await runner.openSession({})
  try{
    await session.writeFile('persist.txt','persisted')
    expect(await session.readFile('persist.txt')).toBe('persisted')
  }finally{
    const closed=await session.close()
    expect(closed.cleanupConfirmed).toBe(true)
  }
},30000)

if(!dockerConfigured){
  it('records that the native Docker persistence check was skipped, not passed',()=>{
    expect(process.env.ALAIRA_EVAL_DOCKER&&process.env.ALAIRA_EVAL_IMAGE).toBeFalsy()
  })
}
