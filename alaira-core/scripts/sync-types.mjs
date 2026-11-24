// Sync package declarations from a TypeScript build. --check verifies them without writing.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const input = process.argv.find(arg => arg.startsWith('--from='))?.slice('--from='.length)
if (!input) throw new Error('Usage: node scripts/sync-types.mjs --from=<declarations> [--check]')
const source = resolve(input), target = join(root, 'types'), check = process.argv.includes('--check')

async function files(directory) {
  const found = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) found.push(...await files(path))
    else if (entry.isFile() && path.endsWith('.d.ts')) found.push(path)
  }
  return found
}

const declarations = await files(source)
if (declarations.length === 0) throw new Error('No declarations found')
for (const path of declarations) {
  const destination = join(target, relative(source, path))
  const content = (await readFile(path, 'utf8')).replace(/\/\/# sourceMappingURL=.*(?:\r?\n)?$/, '')
  if (check) {
    if (await readFile(destination, 'utf8') !== content) throw new Error(`Stale declaration: ${relative(target, destination)}`)
  } else {
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, content)
  }
}
const extra = (await files(target)).filter(path => !declarations.some(sourcePath => relative(source, sourcePath) === relative(target, path)))
if (extra.length) throw new Error(`Unexpected declarations: ${extra.map(path => relative(target, path)).join(', ')}`)
console.log(`sync-types: ${declarations.length} declaration(s) ${check ? 'verified' : 'written'}`)
