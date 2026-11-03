/** Bounded discovery of GGUF weights inside an explicitly selected local folder. */
import { lstat, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execute=promisify(execFile)
/** Metadata-only candidate; hashes and native compatibility are checked during import and Load. */
export interface LocalModelCandidate { path:string;name:string;size:number;parts:number;missing:string[] }

/** Find GGUF models without traversing links or scanning unrelated disks.
 * @param path Explicit local folder, explored up to four levels and 10000 entries.
 * @returns Candidates and whether exploration hit its bounds.
 */
export async function discoverLocalModels(path:string):Promise<{ candidates:LocalModelCandidate[];truncated:boolean }>{
  if(!isAbsolute(path)||path.startsWith('\\\\')||path.startsWith('//'))throw new Error('Choose an absolute folder on a local drive')
  const root=await realpath(path);if(!(await lstat(root)).isDirectory())throw new Error('Choose a local folder')
  const files=new Map<string,{ name:string;size:number }>();let visited=0,truncated=false
  const queue=[{ path:root,depth:0 }]
  while(queue.length&&visited<10000&&files.size<2000){
    const next=queue.shift()
    if(!next)break
    let entries
    try{entries=await readdir(next.path,{ withFileTypes:true })}catch(error){if(next.path===root)throw error;continue}
    for(const entry of entries){
      if(++visited>10000||files.size>=2000){truncated=true;break}
      if(entry.isSymbolicLink())continue
      const candidate=join(next.path,entry.name)
      if(entry.isDirectory()){if(next.depth<4)queue.push({ path:candidate,depth:next.depth+1 });else truncated=true}
      else if(entry.isFile()&&entry.name.toLowerCase().endsWith('.gguf')){const info=await lstat(candidate);if(info.isFile()&&!info.isSymbolicLink())files.set(candidate,{ name:entry.name,size:info.size })}
    }
  }
  if(queue.length)truncated=true
  const seen=new Set<string>(),candidates:LocalModelCandidate[]=[]
  for(const [path,file]of files){
    const match=/^(.*)-(\d{5})-of-(\d{5})\.gguf$/i.exec(path)
    if(!match){candidates.push({ path,name:file.name,size:file.size,parts:1,missing:[] });continue}
    const first=`${match[1]}-00001-of-${match[3]}.gguf`;if(seen.has(first))continue;seen.add(first)
    const count=Number(match[3]);if(count<2||count>512){candidates.push({ path,name:file.name,size:file.size,parts:count,missing:['Invalid GGUF shard count'] });continue}
    let size=0;const missing:string[]=[]
    for(let i=1;i<=count;i++){const member=`${match[1]}-${String(i).padStart(5,'0')}-of-${match[3]}.gguf`;const found=files.get(member);if(found)size+=found.size;else missing.push(member)}
    const baseName=first.split(/[\\/]/).at(-1)
    if(!baseName)throw new Error('Invalid GGUF shard path')
    candidates.push({ path:first,name:baseName,size,parts:count,missing })
  }
  return { candidates:candidates.sort((a,b)=>a.name.localeCompare(b.name)),truncated }
}

/** Open a native Windows chooser, returning only the selected path (never file bytes).
 * @param kind Choose a GGUF file or its containing folder.
 * @returns Local path or null when cancelled.
 */
export async function pickLocalModelPath(kind:'file'|'folder'):Promise<string|null>{
  if(process.platform!=='win32')throw new Error('Native selection is available on Windows; enter an absolute path instead')
  const script=kind==='file'?"Add-Type -AssemblyName System.Windows.Forms; $dialog=New-Object System.Windows.Forms.OpenFileDialog; $dialog.Filter='GGUF models (*.gguf)|*.gguf'; $dialog.Title='Alaira - Select existing model'; try { if($dialog.ShowDialog() -eq 'OK'){[Console]::Write($dialog.FileName)} } finally {$dialog.Dispose()}":"Add-Type -AssemblyName System.Windows.Forms; $dialog=New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description='Alaira - Select existing model folder'; $dialog.ShowNewFolderButton=$false; try { if($dialog.ShowDialog() -eq 'OK'){[Console]::Write($dialog.SelectedPath)} } finally {$dialog.Dispose()}"
  const { stdout }=await execute('powershell.exe',['-NoProfile','-STA','-NonInteractive','-Command','[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); '+script],{ windowsHide:true,timeout:300000,maxBuffer:32768 })
  return stdout.trim()||null
}
