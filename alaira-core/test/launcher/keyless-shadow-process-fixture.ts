import { createPublicKey } from 'node:crypto'
import { once } from 'node:events'
import { registerHooks } from 'node:module'

const refused = 'keyless shadow fixture refused\n'

async function main() {
  if (!process.connected || !process.send || process.argv.length !== 2) throw new Error()
  // Only the protected starter provides IPC. Stdin contains the opaque signature, never the trust anchor.
  const provisioning = once(process, 'message')
  const authority = new AbortController()
  process.once('disconnect', () => authority.abort())
  const guard = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context)
      if (/\/alaira-core\/(?:bin\/|src\/(?:launcher|hosts|userland|loop|proposer|ledger)\/)/.test(result.url)) throw new Error()
      return result
    },
  })
  try {
    const [{ fixtureWiring }, { prepareHostShadow }] = await Promise.all([
      import('./keyless-shadow-process-wiring.ts'), import('./keyless-shadow-host-approval.ts'),
    ])
    const config: unknown = (await provisioning)[0]
    if (!config || typeof config !== 'object' || !('key' in config) || !('expiresAt' in config)
      || typeof config.key !== 'string' || !/^[a-f0-9]{88}$/.test(config.key)
      || typeof config.expiresAt !== 'number') throw new Error()
    const key = createPublicKey({ key: Buffer.from(config.key, 'hex'), type: 'spki', format: 'der' })
    const fixture = fixtureWiring(() => process.send?.({ state: 'dispatch' }))
    const approval = prepareHostShadow(key, fixture.identity,
      { planDigest: fixture.planDigest, maxExecutions: 6, expiresAt: config.expiresAt },
      fixture.evaluator, fixture.catalog, fixture.split, fixture.driver,
      { signal: authority.signal, alive: () => process.connected ?? false })
    process.send({ state: 'challenge', value: approval.challenge })
    let signature = ''
    for await (const part of process.stdin) {
      if (signature.length + part.length > 128 || !/^[a-f0-9]*$/.test(part.toString('latin1'))) throw new Error()
      signature += part.toString('latin1')
    }
    const result = await approval.run(signature)
    await new Promise<void>((done, reject) => process.stdout.write(JSON.stringify(result) + '\n', error => error ? reject(error) : done()))
  } finally {
    guard.deregister()
  }
}

const timeout = setTimeout(() => process.exit(1), 12_000)
try {
  await main()
} catch {
  process.stderr.write(refused)
  process.exitCode = 1
} finally {
  clearTimeout(timeout)
  if (process.connected) process.disconnect()
}
