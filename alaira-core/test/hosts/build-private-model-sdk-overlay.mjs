/** Render a source-only overlay; never overwrite the real SDK entry. */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function privateModelSdkOverlay(indexSource) {
  const anchor = '  const transport = new JsonRpcLineTransport(input, output)'
  if (indexSource.split(anchor).length !== 2 || !indexSource.includes('Required SDK evaluation policy is unavailable')) {
    throw new Error('The SDK transport/policy anchors do not match the expected audited source')
  }
  const importLine = "import { installPrivateModelFixture } from './private-model-keyless-adapter.mjs'"
  return importLine + '\n' + indexSource.replace(anchor, anchor + "\n  if (!evaluationPolicy) throw new Error('Fixture SDK requires a locked evaluation policy')\n  installPrivateModelFixture(ctx, transport)")
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 4) throw new Error('Expected audited SDK source path and new adjacent overlay path')
  const [source, output] = process.argv.slice(2).map(path => resolve(path))
  if (dirname(source) !== dirname(output) || source === output) throw new Error('Overlay must be a new adjacent file')
  await writeFile(output, privateModelSdkOverlay(await readFile(source, 'utf8')), { flag: 'wx' })
}
