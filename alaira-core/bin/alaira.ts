#!/usr/bin/env -S node --experimental-transform-types --no-warnings
/** Entry point for the `alaira` launcher (ADR-D4). */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assertNode24 } from '../scripts/rules.mjs'
import { main } from '../src/launcher/main.ts'

assertNode24()
const args = process.argv.slice(2)
if (args[0] === 'recipe') {
  // The local research workflow is offline: branch before loading model credentials.
  const { runRecipeCommand } = await import('../../alaira/recipes/commands.mjs')
  const response = runRecipeCommand(args.slice(1))
  const output = response.code === 0 ? process.stdout : process.stderr
  output.write(JSON.stringify(response.result, null, 2) + '\n')
  process.exitCode = response.code
} else {
  // Machine paths live in the untracked workspace file; variables already set in the environment win.
  const localEnv = fileURLToPath(new URL('../../.env.local', import.meta.url))
  if (existsSync(localEnv)) process.loadEnvFile(localEnv)

  const result = await main(process.argv.slice(2))
  for (const line of result.lines) (result.code === 0 ? process.stdout : process.stderr).write(`${line}\n`)
  process.exitCode = result.code
}
