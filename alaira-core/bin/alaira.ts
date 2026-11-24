#!/usr/bin/env -S node --experimental-transform-types --no-warnings
/** Entry point for the `alaira` launcher (ADR-D4). */
import { main } from '../src/launcher/main.ts'

const result = await main(process.argv.slice(2))
for (const line of result.lines) (result.code === 0 ? process.stdout : process.stderr).write(`${line}\n`)
process.exitCode = result.code
