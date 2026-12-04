#!/usr/bin/env -S node --experimental-transform-types --no-warnings
/** Entry point for the `alaira` launcher (ADR-D4). */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assertNode24 } from '../scripts/rules.mjs'
import { main } from '../src/launcher/main.ts'

assertNode24()
// Machine paths live in the untracked workspace file; variables already set in the environment win.
const localEnv = fileURLToPath(new URL('../../.env.local', import.meta.url))
if (existsSync(localEnv)) process.loadEnvFile(localEnv)

const result = await main(process.argv.slice(2))
for (const line of result.lines) (result.code === 0 ? process.stdout : process.stderr).write(`${line}\n`)
process.exitCode = result.code
