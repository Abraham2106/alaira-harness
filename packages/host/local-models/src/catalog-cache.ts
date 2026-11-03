import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { object } from './catalog.ts'

/** Persistent metadata cache: offline state is always explicit to the caller. */
export class CatalogueCache {
  constructor(private readonly directory:string){}
  async get<T extends object>(
    key:string,
    load:()=>Promise<T>,
  ):Promise<T & { online:boolean;cached:boolean;cachedAt:string;offlineError?:string }> {
    const path=join(this.directory,`${createHash('sha256').update(key).digest('hex')}.json`)
    try {
      const value=await load();const cachedAt=new Date().toISOString()
      await mkdir(this.directory,{ recursive:true });const temporary=`${path}.${process.pid}.${Date.now()}.tmp`
      await writeFile(temporary,JSON.stringify({ cachedAt,value }),{ mode:0o600 });await rename(temporary,path)
      return { ...value,online:true,cached:false,cachedAt }
    }catch(error){
      let record:Record<string,unknown>
      try{record=object(JSON.parse(await readFile(path,'utf8')))}catch(cacheError){void cacheError;throw error}
      if(typeof record.cachedAt!=='string')throw error
      const value=object(record.value) as T
      return { ...value,online:false,cached:true,cachedAt:record.cachedAt,offlineError:error instanceof Error?error.message:String(error) }
    }
  }
}
