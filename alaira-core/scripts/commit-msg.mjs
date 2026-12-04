// commit-msg hook: no AI co-author or generator trailers.
import { readFileSync } from 'node:fs'
import { aiTrailers } from './rules.mjs'

const found = aiTrailers(readFileSync(process.argv[2], 'utf8'))
if (found.length > 0) {
  console.error('commit rejected: AI credit lines are not allowed:\n  ' + found.join('\n  '))
  process.exit(1)
}
