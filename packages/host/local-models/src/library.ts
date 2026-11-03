import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, copyFile, lstat, mkdir, open, readFile, realpath, rename, stat, statfs, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { catalogueFiles, modelFilename, object, repoId, revisionId } from './catalog.ts'
import { ggufParts, parseGgufParts, type GgufPart } from './gguf-shards.ts'

function leadGgufPart(parts: GgufPart[]): GgufPart {
  const first = parts[0]
  if (!first) throw new Error('Invalid GGUF shard manifest')
  return first
}

export interface LibraryEntry { id: string; name: string; path: string; size: number; sha256: string; format: 'GGUF'; engine: 'gguf'; external: boolean; repo?: string; file?: string; revision?: string;parts?:GgufPart[] }
export interface Download { id: string; repo: string; revision: string; file: string; sha256: string; size: number; status: 'queued'|'downloading'|'paused'|'completed'|'failed'; receivedBytes: number; totalBytes: number; error?: string;notice?:string;parts?:GgufPart[];useInSessionId?:string;activationError?:string }
/** Enumerate every verified member represented by one selectable model.
 * @param entry Library model with either one file or a complete shard manifest.
 * @returns Local paths and integrity metadata, preserving the native first-shard entry path.
 */
export function modelFiles(entry:LibraryEntry):{ path:string;size:number;sha256:string }[]{
  return entry.parts
    ? entry.parts.map(part => ({
      path: join(dirname(entry.path), basename(part.file)),
      size: part.size,
      sha256: part.sha256,
    }))
    : [{ path: entry.path, size: entry.size, sha256: entry.sha256 }]
}
interface Registry { version: 2; modelsRoot: string; library: LibraryEntry[]; downloads: Download[] }
export function inside(root: string, target: string): boolean {
  const path = relative(resolve(root), resolve(target))
  return path === '' || (!path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path))
}
function profileDirectory(env: NodeJS.ProcessEnv): string {
  const base = env.LOCALAPPDATA || env.HOME
  if (!base || !isAbsolute(base)) throw new Error('A user profile directory is required for model storage outside the installation')
  return base
}
/** Suggested Windows model folder, or the user profile equivalent when LocalAppData is absent. */
export function proposedModelsRoot(env: NodeJS.ProcessEnv = process.env): string {
  return join(profileDirectory(env), 'Alaira', 'models')
}
/** Absolute record of the chosen model folder, stored under the user profile rather than the install tree. */
export function defaultRootRecord(env: NodeJS.ProcessEnv = process.env): string {
  return join(profileDirectory(env), 'Alaira', 'models-root.json')
}
/** A catalogue revision supplies a published digest. A local hash only detects later changes. */
export function digestSource(row: { external: boolean; repo?: string; revision?: string }): 'published' | 'local' {
  return !row.external && row.repo && row.revision ? 'published' : 'local'
}
/** Refuse a copy migration that cannot keep the original until the destination is complete. */
export function assertDestinationRoom(freeBytes: number, neededBytes: number) {
  const margin = 64 * 1024 ** 2
  if (!Number.isFinite(freeBytes) || freeBytes < neededBytes + margin) throw new Error('Destination does not have enough free space; originals preserved')
}
function resourceDigest(response: Response): string | undefined {
  const raw = response.headers.get('x-linked-etag') ?? response.headers.get('etag')
  return raw ? /([a-f0-9]{64})/i.exec(raw)?.[1]?.toLowerCase() : undefined
}
function resumeRestartReason(status: number, rangeOk: boolean): string {
  return status === 200 || !rangeOk ? 'The server did not accept the partial range.' : 'The resource validator does not match the published digest.'
}
export async function sha256File(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
async function assertGgufFile(path:string){
  const handle=await open(path,'r');try{const header=Buffer.alloc(4);await handle.read(header,0,4,0);if(header.toString()!=='GGUF')throw new Error('Invalid GGUF header')}finally{await handle.close()}
}
async function existsSize(path: string) {
  try { const info = await lstat(path); if (!info.isFile() || info.isSymbolicLink()) throw new Error('Expected regular file'); return info.size }
  catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return 0; throw error }
}
/** Durable single-user library. Partial files stay in the selected asset volume. */
export class LocalLibrary {
  /** Optional owner-requested action after all model parts are durably verified. */
  onCompleted:((row:Download,sessionId:string)=>Promise<void>)|undefined
  state: Registry
  private writes = Promise.resolve()
  private active = new Map<string, AbortController>()
  private transfers = new Map<string, Promise<void>>()
  private initialized = false
  private storageBusy=false
  private async storageTransaction<T>(action:()=>Promise<T>):Promise<T>{
    if(this.storageBusy)throw new Error('Another model storage transaction is in progress; retry after it completes')
    this.storageBusy=true;try{return await action()}finally{this.storageBusy=false}
  }
  constructor(
    readonly dataDirectory: string,
    modelsRoot: string,
    readonly downloadFetch: typeof fetch = fetch,
    private readonly rootRecord?: string,
  ) {
    if (rootRecord !== undefined && !isAbsolute(rootRecord)) throw new Error('Model root record must be an absolute path outside the installation directory')
    this.state = { version: 2, modelsRoot, library: [], downloads: [] }
  }
  async init() {
    if (this.initialized) return
    if (!isAbsolute(this.dataDirectory) || !isAbsolute(this.state.modelsRoot)) throw new Error('Library paths must be absolute')
    await mkdir(this.dataDirectory, { recursive: true })
    let registryLoaded = false
    try {
      let text:string;let version=2
      try{text=await readFile(join(this.dataDirectory,'library.v2.json'),'utf8')}
      catch(error){if(!(error&&typeof error==='object'&&'code'in error&&error.code==='ENOENT'))throw error;version=1;text=await readFile(join(this.dataDirectory,'library.v1.json'),'utf8')}
      const stored = object(JSON.parse(text))
      if (stored.version !== version || typeof stored.modelsRoot !== 'string' || !isAbsolute(stored.modelsRoot) || !Array.isArray(stored.library) || !Array.isArray(stored.downloads)) throw new Error('Invalid model library registry; preserve it for recovery')
      // Persisted rows are a trust boundary: reject paths and digests before use.
      for (const value of stored.library) {
        const row = object(value)
        if (typeof row.id !== 'string' || !/^[a-f0-9-]{36}$/.test(row.id) || typeof row.path !== 'string' || !isAbsolute(row.path) || typeof row.name !== 'string' || typeof row.external !== 'boolean' || typeof row.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.sha256) || typeof row.size !== 'number' || !Number.isSafeInteger(row.size) || row.size<4 || row.format!=='GGUF' || row.engine!=='gguf') throw new Error('Invalid persisted model entry')
        if(row.parts!==undefined){
          const parts=parseGgufParts(row.parts,String(row.file),row.size)
          const first=leadGgufPart(parts)
          if(first.sha256!==row.sha256||basename(row.path)!==basename(first.file))throw new Error('Invalid shard model entry')
          if(!row.external&&(!/^split-[a-f0-9-]{36}$/.test(basename(dirname(row.path)))||resolve(dirname(dirname(row.path)))!==resolve(stored.modelsRoot)))throw new Error('Managed shard folder is outside its storage root')
        }
        if (!row.external && (!inside(stored.modelsRoot,row.path) || row.parts===undefined&&basename(row.path)!==`${row.sha256}.gguf`)) throw new Error('Managed model path is outside its registered storage root')
      }
      for (const value of stored.downloads) {
        const row = object(value)
        if (typeof row.id !== 'string' || !/^[a-f0-9-]{36}$/.test(row.id) || typeof row.repo !== 'string' || typeof row.revision !== 'string' || typeof row.file !== 'string' || typeof row.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.sha256) || typeof row.size !== 'number' || !Number.isSafeInteger(row.size) || row.size<4 || typeof row.receivedBytes!=='number' || !Number.isSafeInteger(row.receivedBytes) || row.receivedBytes<0 || row.receivedBytes>row.size || row.totalBytes!==row.size || !['queued','downloading','paused','completed','failed'].includes(String(row.status))) throw new Error('Invalid persisted download')
        repoId(row.repo); revisionId(row.revision); modelFilename(row.file)
        if(row.useInSessionId!==undefined&&(typeof row.useInSessionId!=='string'||! /^[A-Za-z0-9_-]{1,200}$/.test(row.useInSessionId)))throw new Error('Invalid download chat destination')
        if(row.activationError!==undefined&&typeof row.activationError!=='string')throw new Error('Invalid download activation error')
        if(row.notice!==undefined&&(typeof row.notice!=='string'||row.notice.length>500))throw new Error('Invalid download notice')
        if(row.parts!==undefined){
          const parts=parseGgufParts(row.parts,row.file,row.size)
          if(leadGgufPart(parts).sha256!==row.sha256)throw new Error('Invalid download shard digest')
        }
      }
      this.state = {
        version: 2,
        modelsRoot: stored.modelsRoot,
        library: stored.library as LibraryEntry[],
        downloads: stored.downloads as Download[],
      }
      for (const row of this.state.downloads) if (row.status === 'downloading' || row.status === 'queued') row.status = 'paused'
      registryLoaded = true
    } catch (error) { if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error }
    if (!registryLoaded) await this.readRootRecord()
    await mkdir(this.state.modelsRoot, { recursive: true })
    this.state.modelsRoot = await realpath(this.state.modelsRoot)
    this.initialized = true
  }
  persist() {
    const snapshot = JSON.stringify(this.state, null, 2)
    // A failed write is reported to its caller; it must not poison later retries.
    const modelsRoot = this.state.modelsRoot
    this.writes = this.writes.catch((error) => {
      void error /* The failed caller already receives this error; this is its retry. */
    }).then(async () => {
      if (this.rootRecord) await this.writeRootRecord(modelsRoot)
      const path = join(this.dataDirectory, 'library.v2.json')
      await writeFile(`${path}.tmp`, snapshot, { mode: 0o600 }); await rename(`${path}.tmp`, path)
    })
    return this.writes
  }
  async ownedPath(name: string) {
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) throw new Error('Invalid internal filename')
    const root = await realpath(this.state.modelsRoot)
    const path = join(root, name)
    if (await existsSize(path)) { if (!inside(root, await realpath(path))) throw new Error('Model path escaped selected root') }
    return path
  }
  async setRoot(root: string, migrate: boolean) {
    return this.storageTransaction(()=>this.changeRoot(root,migrate))
  }
  private async changeRoot(root: string, migrate: boolean) {
    if (this.active.size) throw new Error('Pause downloads before changing model storage')
    if (!isAbsolute(root)) throw new Error('Choose an absolute model directory')
    await mkdir(root, { recursive: true }); root = await realpath(root)
    if (root === this.state.modelsRoot) return
    if (this.state.downloads.some(row => row.status !== 'completed')) throw new Error('Remove partial download jobs before moving storage')
    const owned = this.state.library.filter(row => !row.external)
    if (owned.length && !migrate) throw new Error('Existing managed models require migrate:true; source files are preserved')
    const replacements: { row: LibraryEntry; path: string }[] = []
    const members = owned.flatMap(row => modelFiles(row).map(member => ({
      row,
      ...member,
      destination: row.parts
        ? join(root, basename(dirname(row.path)), basename(member.path))
        : join(root, basename(member.path)),
    })))
    for (const member of members) {
      const path = member.destination
      if (await existsSize(path) || await existsSize(`${path}.migrating`)) throw new Error('Migration destination already exists; originals preserved')
    }
    if (inside(this.state.modelsRoot, root) || inside(root, this.state.modelsRoot)) throw new Error('Choose a model folder outside the current folder; originals preserved')
    if (members.length) {
      const disk = await statfs(root)
      assertDestinationRoom(Number(disk.bavail) * Number(disk.bsize), members.reduce((sum, member) => sum + member.size, 0))
    }
    const created: string[] = []
    const previousRoot = this.state.modelsRoot
    const previousPaths = new Map(owned.map(row => [row.id, row.path]))
    try {
      for (const member of members) {
        if (!inside(this.state.modelsRoot, member.path)) throw new Error('Managed entry is outside its model root')
        const path = member.destination
        await mkdir(dirname(path),{ recursive:true })
        if(!inside(root,await realpath(dirname(path))))throw new Error('Migration directory escaped selected root')
        await copyFile(member.path, `${path}.migrating`, 1)
        created.push(`${path}.migrating`)
        if (await sha256File(`${path}.migrating`) !== member.sha256) throw new Error('Migration integrity check failed; originals preserved')
        if (await existsSize(path)) throw new Error('Migration destination already exists; originals preserved')
        await rename(`${path}.migrating`, path); created.push(path);if(member.row.path===member.path)replacements.push({ row:member.row, path })
      }
      for (const item of replacements) item.row.path = item.path
      this.state.modelsRoot = root; await this.persist()
    } catch (error) {
      this.state.modelsRoot = previousRoot
      for (const row of owned) {
        const previousPath = previousPaths.get(row.id)
        if (previousPath === undefined) throw new Error('Migration state lost for a managed model')
        row.path = previousPath
      }
      for (const path of created) {
        try {await unlink(path)} catch (cleanupError) {if (!(cleanupError && typeof cleanupError==='object' && 'code' in cleanupError && cleanupError.code==='ENOENT')) throw new AggregateError([error,cleanupError],'Migration failed and requires destination cleanup; source files preserved')}
      }
      throw error
    }
  }
  async importFile(path: string) {
    return this.storageTransaction(()=>this.importReference(path))
  }
  /** Repair a moved external model without changing its chat alias or trusting different bytes.
   * @param id Existing external library alias.
   * @param path New file location, including any member of a complete shard set.
   * @returns The same model identity after content verification and durable publication.
   */
  async relocate(id:string,path:string){return this.storageTransaction(()=>this.importReference(path,id))}
  private async importReference(path:string,replaceId?:string){
    if (!isAbsolute(path)||path.startsWith('\\\\')||path.startsWith('//')) throw new Error('Import requires an absolute path on a local drive')
    let actual = await realpath(path); const info = await stat(actual)
    if (!info.isFile() || !actual.toLowerCase().endsWith('.gguf')) throw new Error('Choose a GGUF file')
    const previous=replaceId?this.state.library.find(row=>row.id===replaceId):undefined
    if(replaceId&&(!previous||!previous.external))throw new Error('Only external model references can be relocated')
    const inspect=async(member:string)=>{const before=await lstat(member,{ bigint:true });if(!before.isFile()||before.isSymbolicLink())throw new Error('Choose regular GGUF files');await assertGgufFile(member);const sha256=await sha256File(member);const after=await lstat(member,{ bigint:true });if([before.dev,before.ino,before.size,before.mtimeNs,before.ctimeNs].join(':')!==[after.dev,after.ino,after.size,after.mtimeNs,after.ctimeNs].join(':'))throw new Error('Model changed while importing; retry once the file stops changing');return { file:basename(member),size:Number(after.size),sha256 }}
    const match=/^(.*)-(\d{5})-of-(\d{5})\.gguf$/i.exec(actual)
    let parts:GgufPart[]|undefined
    if(match){
      const count=Number(match[3]);if(count<2||count>512||Number(match[2])<1||Number(match[2])>count)throw new Error('Invalid GGUF shard count')
      const folder=dirname(actual),members:string[]=[]
      for(let i=1;i<=count;i++){const member=`${match[1]}-${String(i).padStart(5,'0')}-of-${match[3]}.gguf`;try{const entry=await lstat(member);if(!entry.isFile()||entry.isSymbolicLink()||dirname(await realpath(member))!==folder)throw new Error('Invalid shard file')}catch(error){throw new Error(`Missing or unsafe GGUF part: ${basename(member)}`,{ cause:error })}members.push(member)}
      parts=[];for(const member of members)parts.push(await inspect(member))
      const leadMember=members[0]
      if(!leadMember)throw new Error('Invalid GGUF shard set')
      actual=leadMember
    }
    const first=parts?.[0]??await inspect(actual),size=parts?parts.reduce((total,part)=>total+part.size,0):first.size
    if(!Number.isSafeInteger(size))throw new Error('Model size exceeds supported bounds')
    if(previous&&(previous.sha256!==first.sha256||previous.size!==size||JSON.stringify(previous.parts?.map(part=>({ size:part.size,sha256:part.sha256 })))!==JSON.stringify(parts?.map(part=>({ size:part.size,sha256:part.sha256 })))))throw new Error('These weights differ from the registered model; add them as a new model instead')
    const existing = this.state.library.find(row => row.path === actual&&row.id!==replaceId); if (existing){if(replaceId)throw new Error('This path is already registered as another model');if(existing.sha256!==first.sha256||existing.size!==size||JSON.stringify(existing.parts)!==JSON.stringify(parts))throw new Error('The registered file has changed; remove its library reference before adding the replacement');return existing}
    const row: LibraryEntry = { id: previous?.id??randomUUID(), name: basename(actual), path: actual, size, sha256:first.sha256, format: 'GGUF', engine: 'gguf', external: true,...(parts?{ parts,file:leadGgufPart(parts).file }:{}) }
    if (previous) {
      const index = this.state.library.indexOf(previous)
      this.state.library[index] = row
      try {
        await this.persist()
      } catch (error) {
        this.state.library[index] = previous
        throw error
      }
      return row
    }
    this.state.library.push(row)
    try {
      await this.persist()
    } catch (error) {
      this.state.library = this.state.library.filter(item => item.id !== row.id)
      throw error
    }
    return row
  }
  async remove(id: string, deleteFile: boolean) {
    return this.storageTransaction(()=>this.removeReference(id,deleteFile))
  }
  private async removeReference(id:string,deleteFile:boolean){
    const row = this.state.library.find(item => item.id === id); if (!row) throw new Error('Unknown library model')
    if(row.parts&&deleteFile)return this.removeShardFiles(row)
    let staged:string|undefined
    if (deleteFile) {
      if (row.external) throw new Error('Imported external files are never deleted')
      if (!inside(this.state.modelsRoot, row.path) || !inside(await realpath(this.state.modelsRoot), await realpath(row.path))) throw new Error('Refusing deletion outside model directory')
      if (this.state.library.some(item => item.id !== id && item.path === row.path)) throw new Error('File has other library references')
      await this.assertUnreferenced(row.path, row.sha256, id)
      staged=await this.ownedPath(`${row.sha256}.${randomUUID()}.deleting`)
      await rename(row.path,staged)
    }
    const previousIndex=this.state.library.findIndex(item=>item.id===id)
    this.state.library = this.state.library.filter(item => item.id !== id)
    try{await this.persist()}
    catch (error) {
      if (!this.state.library.some(item => item.id === id)) this.state.library.splice(previousIndex, 0, row)
      if (staged) await rename(staged, row.path)
      throw error
    }
    if(staged)await unlink(staged)
  }
  private async removeShardFiles(row:LibraryEntry){
    if(row.external)throw new Error('Imported external files are never deleted')
    const staged:{ path:string;temporary:string }[]=[]
    const original=[...this.state.library]
    try{
      for(const member of modelFiles(row)){
        if(!inside(this.state.modelsRoot,member.path)||!inside(await realpath(this.state.modelsRoot),await realpath(member.path)))throw new Error('Refusing shard deletion outside model directory')
        if(this.state.library.some(other=>other.id!==row.id&&modelFiles(other).some(file=>file.path===member.path)))throw new Error('Shard has other library references')
        await this.assertUnreferenced(member.path, member.sha256, row.id)
        const temporary=await this.ownedPath(`${member.sha256}.${randomUUID()}.deleting`);await rename(member.path,temporary);staged.push({ path:member.path,temporary })
      }
      this.state.library=this.state.library.filter(other=>other.id!==row.id);await this.persist()
    }catch(error){this.state.library=original;for(const member of staged.reverse())await rename(member.temporary,member.path);throw error}
    for(const member of staged)await unlink(member.temporary)
  }
  async enqueue(repo: string, revision: string, file: string) {
    if(this.storageBusy)throw new Error('Wait for the model storage transaction before starting a download')
    const metadata = await catalogueFiles(repo, revision)
    if(this.storageBusy)throw new Error('Wait for the model storage transaction before starting a download')
    const found = metadata.files.find(row => row.file === file||row.parts?.some(part=>part.file===file)); if (!found) throw new Error('No verified GGUF metadata for this file')
    if(found.unavailableReason)throw new Error(found.unavailableReason)
    const parts=found.parts?parseGgufParts(found.parts,found.file,found.size):ggufParts(metadata.files,file)
    const artifact = parts ? {
      ...found,
      file: leadGgufPart(parts).file,
      sha256: leadGgufPart(parts).sha256,
      size: parts.reduce((sum, part) => sum + part.size, 0),
      parts,
    } : found
    if(!Number.isSafeInteger(artifact.size))throw new Error('Model byte size is not safe')
    const sameParts=(value:{ parts?:GgufPart[] })=>JSON.stringify(value.parts)===JSON.stringify(parts)
    const result = await this.storageTransaction(async () => {
      const existing = this.state.downloads.find(row => row.sha256 === artifact.sha256 && sameParts(row) && row.status !== 'completed'); if (existing) return { row:existing,start:false }
      const saved = this.state.library.find(row => row.sha256 === artifact.sha256 && sameParts(row))
      if (saved) {
        const members = parts
          ? parts.map(part => ({ path: join(dirname(saved.path), basename(part.file)), size: part.size, sha256: part.sha256 }))
          : [{ path: saved.path, size: artifact.size, sha256: artifact.sha256 }]
        for(const member of members)if (await existsSize(member.path) !== member.size || await sha256File(member.path) !== member.sha256) throw new Error('The downloaded model changed; preserve the file and verify it before downloading again')
        const completed = this.state.downloads.find(row => row.sha256 === artifact.sha256 && sameParts(row) && row.status === 'completed')
        if (completed) return { row:completed,start:false }
      }
      const row: Download = { id: randomUUID(), repo: metadata.repo, revision: metadata.revision, ...artifact, status: saved ? 'completed' : 'queued', receivedBytes: saved ? artifact.size : 0, totalBytes: artifact.size }
      this.state.downloads.push(row)
      try {await this.persist()} catch(error) {this.state.downloads=this.state.downloads.filter(item=>item.id!==row.id);throw error}
      return { row,start:!saved }
    })
    if (result.start) this.resume(result.row.id)
    return result.row
  }
  resume(id: string) {
    if(this.storageBusy)throw new Error('Wait for the model storage transaction before resuming a download')
    const row = this.state.downloads.find(item => item.id === id); if (!row) throw new Error('Unknown download')
    if (this.active.has(id) || row.status === 'completed') return
    const controller = new AbortController(); this.active.set(id, controller)
    const transfer = this.transfer(row, controller.signal).then(()=>this.completeUse(row)).catch(async (error) => {
      row.status = controller.signal.aborted ? 'paused' : 'failed'; row.error = error instanceof Error ? error.message : String(error); await this.persist()
    }).finally(() => {this.active.delete(id);this.transfers.delete(id)})
    this.transfers.set(id,transfer)
    // Retain the rejection for pause() while avoiding an unhandled rejection
    // in a background job. The visible row remains failed with its error.
    void transfer.catch((error)=>{row.status='failed';row.error=`Could not persist download state: ${String(error)}`})
  }
  async pause(id: string) { const row = this.state.downloads.find(item => item.id === id); if (!row) throw new Error('Unknown download'); this.active.get(id)?.abort(); await this.transfers.get(id); if(row.status!=='completed') row.status = 'paused'; await this.persist() }
  /** Consume a durable download destination once, independently of the Settings screen.
   * @param row Completed transfer whose bytes have already been published to the library.
   */
  async completeUse(row:Download):Promise<void>{
    if(row.status!=='completed'||!row.useInSessionId||!this.onCompleted)return
    const sessionId=row.useInSessionId;delete row.useInSessionId;delete row.activationError;await this.persist()
    try {
      await this.onCompleted(row, sessionId)
    } catch (error) {
      row.activationError = error instanceof Error ? error.message : String(error)
      await this.persist()
    }
  }
  async deleteDownload(id: string) {
    if (this.active.has(id)) throw new Error('Wait until the download is paused')
    const row = this.state.downloads.find(item => item.id === id); if (!row) throw new Error('Unknown download')
    const identifiers=row.parts?row.parts.map((_part,index)=>`${id}-${index}`):[id]
    for(const identifier of identifiers){const partial = await this.ownedPath(`${identifier}.part`); if (await existsSize(partial)) await unlink(partial)}
    if(row.parts&&!this.state.library.some(entry=>dirname(entry.path)===join(this.state.modelsRoot,`split-${id}`))){for(const part of row.parts){const path=join(this.state.modelsRoot,`split-${id}`,basename(part.file));if(await existsSize(path)){if(!inside(await realpath(this.state.modelsRoot),await realpath(path)))throw new Error('Shard path escaped model root');await unlink(path)}}}
    this.state.downloads = this.state.downloads.filter(item => item.id !== id); await this.persist()
  }
  async transfer(row: Download, signal: AbortSignal) {
    if(!row.parts)return this.transferFile(row,signal)
    const parts=parseGgufParts(row.parts,row.file,row.size)
    let completed=0
    for(let index=0;index<parts.length;index++){
      signal.throwIfAborted()
      const part=parts[index]
      if(!part)throw new Error('Invalid GGUF shard manifest')
      const child:Download={ ...row,...part,id:`${row.id}-${index}`,receivedBytes:0,totalBytes:part.size };delete child.parts
      await this.transferFile(child,signal,{ folder:`split-${row.id}`,progress:(received)=>{row.status='downloading';row.receivedBytes=completed+received} })
      completed+=part.size
    }
    signal.throwIfAborted()
    const path=join(this.state.modelsRoot,`split-${row.id}`,basename(leadGgufPart(parts).file))
    const previousStatus=row.status
    const entry:LibraryEntry={ id:randomUUID(),name:basename(row.file),path,size:row.size,sha256:row.sha256,format:'GGUF',engine:'gguf',external:false,repo:row.repo,revision:row.revision,file:row.file,parts }
    const registered=this.state.library.some(value=>value.path===path)
    if(!registered)this.state.library.push(entry);row.status='completed';row.receivedBytes=row.size
    try {
      await this.persist()
    } catch (error) {
      if (!registered) this.state.library = this.state.library.filter(value => value.id !== entry.id)
      row.status = previousStatus
      throw error
    }
  }
  private async transferFile(row:Download,signal:AbortSignal,group?:{ folder:string;progress:(received:number)=>void }) {
    if(group){
      if(!/^split-[a-f0-9-]{36}$/.test(group.folder))throw new Error('Invalid shard destination')
      const folder=join(this.state.modelsRoot,group.folder);const completed=join(folder,basename(row.file))
      if(await existsSize(completed)){if(await realpath(folder)!==folder||!inside(folder,await realpath(completed))||await existsSize(completed)!==row.size||await sha256File(completed)!==row.sha256)throw new Error('Existing shard integrity verification failed');group.progress(row.size);return}
    }
    if(this.storageBusy)throw new Error('Wait for the model storage transaction before transferring a model')
    const partial = await this.ownedPath(`${row.id}.part`); let offset = await existsSize(partial)
    if(row.status==='failed'&&offset===row.size&&await sha256File(partial)!==row.sha256){await writeFile(partial,Buffer.alloc(0));offset=0}
    if (offset > row.size) throw new Error('Partial file exceeds expected model size')
    const disk=await statfs(this.state.modelsRoot)
    if(Number(disk.bavail)*Number(disk.bsize)<row.size-offset+64*1024**2)throw new Error('Insufficient disk space for the model and download safety margin')
    row.status = 'downloading'; row.receivedBytes = offset; delete row.error; if (!offset) delete row.notice; group?.progress(offset); await this.persist()
    if (offset < row.size) {
      let response = await this.fetchArtifact(row, offset, signal)
      if (offset) {
        const validator = resourceDigest(response)
        const rangeOk = response.status === 206 && (response.headers.get('content-range') ?? '').startsWith(`bytes ${offset}-`)
        if (rangeOk && (validator === undefined || validator === row.sha256)) delete row.notice
        else {
          row.notice = `${resumeRestartReason(response.status, rangeOk)} The download restarted from the beginning.`
          const keepFullBody = response.status === 200 && response.ok && Boolean(response.body)
          if (!keepFullBody) await response.body?.cancel()
          await writeFile(partial, Buffer.alloc(0)); offset = 0; row.receivedBytes = 0; group?.progress(0)
          if (!keepFullBody) response = await this.fetchArtifact(row, 0, signal)
        }
      }
      if (!response.ok || !response.body) throw new Error(`Download HTTP ${response.status}`)
      for await (const chunk of response.body) {
        signal.throwIfAborted()
        if (row.receivedBytes + chunk.byteLength > row.size) throw new Error('Download exceeds trusted catalogue size')
        await appendFile(partial, chunk); row.receivedBytes += chunk.byteLength;group?.progress(row.receivedBytes)
      }
    }
    signal.throwIfAborted()
    if (await existsSize(partial) !== row.size || await sha256File(partial) !== row.sha256) throw new Error('Model integrity verification failed; partial preserved for inspection')
    await assertGgufFile(partial)
    let destination:string
    if(group){if(!/^split-[a-f0-9-]{36}$/.test(group.folder))throw new Error('Invalid shard destination');const folder=join(this.state.modelsRoot,group.folder);await mkdir(folder,{ recursive:true });const actual=await realpath(folder);if(actual!==folder||!inside(this.state.modelsRoot,actual))throw new Error('Shard directory escaped model root');destination=join(folder,basename(row.file));if(await existsSize(destination)&&!inside(actual,await realpath(destination)))throw new Error('Shard file escaped model root')}
    else destination = await this.ownedPath(`${row.sha256}.gguf`)
    if (await existsSize(destination)) {
      if (await sha256File(destination) !== row.sha256) throw new Error('Existing model is corrupted')
      await unlink(partial)
    } else await rename(partial, destination)
    if (!group&&!this.state.library.some(item => item.sha256 === row.sha256 && item.path === destination)) this.state.library.push({ id: randomUUID(), name: basename(row.file), path: destination, size: row.size, sha256: row.sha256, format: 'GGUF', engine: 'gguf', external: false, repo: row.repo, revision: row.revision, file: row.file })
    row.status = 'completed'; row.receivedBytes = row.size; await this.persist()
  }
  /** Follow only Hugging Face artifact redirects. A ranged request carries the published digest as its validator. */
  private async fetchArtifact(row: Download, offset: number, signal: AbortSignal): Promise<Response> {
    const url = `https://huggingface.co/${repoId(row.repo)}/resolve/${revisionId(row.revision)}/${modelFilename(row.file).split('/').map(encodeURIComponent).join('/')}`
    let destinationURL = url
    let response!: Response
    let redirects = 0
    for (;;) {
      const target = new URL(destinationURL)
      if (target.protocol !== 'https:' || !(target.hostname === 'huggingface.co' || target.hostname.endsWith('.huggingface.co') || target.hostname.endsWith('.hf.co'))) throw new Error('Unexpected download redirect host')
      const headers: Record<string, string> = {}
      if (offset) { headers.Range = `bytes=${offset}-`; headers['If-Range'] = `"${row.sha256}"` }
      response = await this.downloadFetch(destinationURL, { headers, signal, redirect: 'manual' })
      if (![301, 302, 303, 307, 308].includes(response.status)) break
      const location = response.headers.get('location'); if (!location || ++redirects > 6) throw new Error('Invalid download redirect')
      await response.body?.cancel(); destinationURL = new URL(location, destinationURL).href
    }
    const final = new URL(response.url || url)
    if (final.protocol !== 'https:' || !(final.hostname === 'huggingface.co' || final.hostname.endsWith('.huggingface.co') || final.hostname.endsWith('.hf.co') || final.hostname.endsWith('.xethub.hf.co'))) throw new Error('Unexpected download redirect host')
    return response
  }
  private async readRootRecord() {
    if (!this.rootRecord) return
    let text: string
    try { text = await readFile(this.rootRecord, 'utf8') }
    catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return; throw error }
    const stored = object(JSON.parse(text))
    if (stored.version !== 1 || typeof stored.modelsRoot !== 'string' || !isAbsolute(stored.modelsRoot)) throw new Error('Invalid model root record; preserve it for recovery')
    this.state.modelsRoot = stored.modelsRoot
  }
  private async writeRootRecord(modelsRoot: string) {
    if (!this.rootRecord) return
    await mkdir(dirname(this.rootRecord), { recursive: true })
    const path = this.rootRecord
    await writeFile(`${path}.tmp`, JSON.stringify({ version: 1, modelsRoot }, null, 2), { mode: 0o600 })
    await rename(`${path}.tmp`, path)
  }
  /** Free bytes on the volume that would hold an absolute model folder, without creating it. */
  async volumeFreeBytes(path: string): Promise<number> {
    if (!isAbsolute(path)) throw new Error('Choose an absolute model directory')
    let target = path
    for (;;) {
      try {
        const info = await stat(target)
        if (!info.isDirectory()) target = dirname(target)
        else break
      } catch (error) {
        if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error
        const parent = dirname(target)
        if (parent === target) throw new Error('Model directory volume is unavailable')
        target = parent
      }
    }
    const disk = await statfs(target)
    return Number(disk.bavail) * Number(disk.bsize)
  }
  private async assertUnreferenced(path: string, sha256: string, id: string) {
    let identity: string
    try { const info = await lstat(path, { bigint: true }); if (!info.isFile() || info.isSymbolicLink()) throw new Error('Expected regular file'); identity = `${info.dev}:${info.ino}` }
    catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return; throw error }
    for (const other of this.state.library) {
      if (other.id === id) continue
      for (const member of modelFiles(other)) {
        if (member.sha256 !== sha256) continue
        try {
          const info = await lstat(member.path, { bigint: true })
          if (info.isFile() && !info.isSymbolicLink() && `${info.dev}:${info.ino}` === identity) throw new Error('File has other library references')
        } catch (error) { if (error instanceof Error && error.message === 'File has other library references') throw error; if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error }
      }
    }
  }
  async close() { for (const controller of this.active.values()) controller.abort(); await Promise.allSettled(this.transfers.values()) }
}
