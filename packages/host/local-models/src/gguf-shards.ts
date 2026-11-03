/** GGUF shard sets retain original filenames and require every checksummed member. */
export interface GgufPart { file: string; size: number; sha256: string }

/** Resolve one filename into its complete ordered shard set.
 * @param files Verified catalogue members from one immutable repository revision.
 * @param file Selected GGUF filename.
 * @returns All shard members, or undefined for an ordinary single-file model.
 */
export function ggufParts(files: readonly GgufPart[], file: string): GgufPart[] | undefined {
  const match = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i.exec(file)
  if (!match) return undefined
  const count = Number(match[3])
  if (count < 2 || count > 512 || Number(match[2]) < 1 || Number(match[2]) > count) throw new Error('Invalid GGUF shard count')
  const parts: GgufPart[] = []
  for (let index = 1; index <= count; index++) {
    const name = `${match[1]}-${String(index).padStart(5, '0')}-of-${match[3]}.gguf`
    const rows = files.filter(row => row.file === name)
    const part = rows[0]
    if (rows.length !== 1 || !part || !Number.isSafeInteger(part.size) || part.size < 4 || !/^[a-f0-9]{64}$/.test(part.sha256)) throw new Error(`Incomplete or unverified GGUF shard set: ${name}`)
    parts.push({ file: part.file, size: part.size, sha256: part.sha256 })
  }
  return parts
}

/** Validate a persisted complete manifest before any path or network operation.
 * @param value Untrusted shard metadata.
 * @param first First member's original filename.
 * @param size Aggregate byte size recorded for the model.
 * @returns Validated ordered parts; throws for duplicates, missing members or inconsistent totals.
 */
export function parseGgufParts(value: unknown, first: string, size: number): GgufPart[] {
  if (!Array.isArray(value)) throw new Error('Invalid GGUF shard manifest')
  const rows: GgufPart[] = value.map((row: unknown) => {
    if (!row || typeof row !== 'object' || !('file' in row) || typeof row.file !== 'string' || !('size' in row) || typeof row.size !== 'number' || !('sha256' in row) || typeof row.sha256 !== 'string') throw new Error('Invalid GGUF shard member')
    if (row.file.includes('\\') || row.file.split('/').some(part => !part || part === '.' || part === '..' || /[:<>"|?*\x00-\x1f]/.test(part))) throw new Error('Invalid GGUF shard path')
    return { file: row.file, size: row.size, sha256: row.sha256 }
  })
  const parts = ggufParts(rows, first)
  if (!parts || parts[0]?.file !== first || parts.length !== rows.length || parts.reduce((sum, part) => sum + part.size, 0) !== size || !Number.isSafeInteger(size)) throw new Error('Inconsistent GGUF shard manifest')
  return parts
}
