import { NativeModelOwnership } from '../../src/native-ownership.ts'
const owner = new NativeModelOwnership(process.argv[2])
let claim
try { claim = owner.claim() }
catch (error) {
  owner.close()
  if (!(error instanceof Error) || !/Another Harness boot|cleanup is unconfirmed/.test(error.message)) process.exit(1)
  process.stdout.write('blocked\n')
  process.exit(0)
}
process.stdout.write('claimed\n')
let command = ''
for await (const chunk of process.stdin) command += chunk.toString()
if (command === 'release') owner.release(claim)
owner.close()
