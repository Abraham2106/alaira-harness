import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relativeReadPresentation } from './scout-read-path-label.mjs'
import { authorizeWorkspaceCall } from '../../alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'

const value={path:'C:\\synthetic\\workspace\\records\\backup.txt'}
const exec={name:'read',arguments:{file_path:'records/backup.txt'},
  definition:{output:{render(_args,result) {return [{type:'text',text:'<path>'+result.path+'</path>\n<type>file</type>\n<content>\nline\n</content>'}]}}}}
const accept={kind:'accept',additionalContexts:[]}
test('only normalizes a successful tool-result label; file text and canonical identity do not change',() => {
  const result={isError:false,value}
  const rendered=relativeReadPresentation(exec,result,accept)
  assert.equal(rendered.content[0].text,'<path>records/backup.txt</path>\n<type>file</type>\n<content>\nline\n</content>')
  assert.equal(value.path,'C:\\synthetic\\workspace\\records\\backup.txt')
  assert.equal(rendered.additionalContexts,accept.additionalContexts)
})
test('a returned canonical local path cannot be copied back as an audited argument',() => {
  assert.equal(authorizeWorkspaceCall({...exec,arguments:{file_path:value.path}},'read-only'),false)
  assert.equal(authorizeWorkspaceCall(exec,'read-only'),true)
})
test('never rewrites a denial, a failure, nested execution, or another policy projection',() => {
  const failed={kind:'block',feedback:[]}
  const transformed={kind:'accept',content:[{type:'text',text:'other policy'}]}
  assert.equal(relativeReadPresentation(exec,{value},failed),failed)
  assert.equal(relativeReadPresentation(exec,{value,isError:true},accept),accept)
  assert.equal(relativeReadPresentation({...exec,parent:{}},{value},accept),accept)
  assert.equal(relativeReadPresentation(exec,{value},transformed),transformed)
  assert.equal(relativeReadPresentation({...exec,arguments:{file_path:'x</path>\nother'}},{value},accept),accept)
})

test('preserves the exact body across a generated path matrix', () => {
  const roots=['leaf','lower/a','folder with spaces','café/dir','dir\\nested','dir/$name','dir/./a','folder..file']
  const leaves=['x','r s','a$x','b$1','a.b','A_B','é','nested/z']
  const body='row\r\n<path>unaltered literal in file</path>\nUTF-8: é\r\n'
  const tail='</path>\n<type>file</type>\n<content>\n'+body+'</content>'
  const result=Object.freeze({isError:false,value:Object.freeze({path:'C:/fiction/local.txt',content:body})})
  const decision=Object.freeze({kind:'accept',additionalContexts:Object.freeze([])})
  for (const folder of roots) for (const leaf of leaves) {
    const file_path=folder+'/'+leaf
    const call={name:'read',arguments:{file_path},definition:{output:{render:()=>[{type:'text',text:'<path>'+result.value.path+tail}]}}}
    assert.equal(authorizeWorkspaceCall(call,'read-only'),true,file_path)
    const out=relativeReadPresentation(call,result,decision)
    assert.equal(out.content[0].text,'<path>'+file_path+tail,file_path)
    assert.equal(result.value.path,'C:/fiction/local.txt')
    assert.equal(out.additionalContexts,decision.additionalContexts)
    assert.equal(Object.hasOwn(out,'value'),false)
  }
})
test('does not relabel a rejected or ambiguous presentation', () => {
  const result={isError:false,value}
  const refusals=[null,'','../file','a/../b','/tmp/x','C:local','~name','x\ny','x<y','x&y','x\0z']
  const before=JSON.stringify(accept)
  for (const file_path of refusals) {
    assert.equal(relativeReadPresentation({...exec,arguments:{file_path}},result,accept),accept)
  }
  assert.equal(JSON.stringify(accept),before)
  const multiblock={...exec,definition:{output:{render:()=>[{type:'text',text:'a'},{type:'text',text:'b'}]}}}
  assert.equal(relativeReadPresentation(multiblock,result,accept),accept)
})
