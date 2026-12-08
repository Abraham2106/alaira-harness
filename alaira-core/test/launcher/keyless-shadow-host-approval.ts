import { randomBytes, verify, type KeyObject } from 'node:crypto'
import { campaignPlanDigest } from '../../src/tasks/campaign-evaluator.ts'
import { KEYLESS_SHADOW_REQUEST, runKeylessShadow } from './keyless-shadow-admission.ts'

type Args = Parameters<typeof runKeylessShadow>
type Observed = Args[1]
type Scope = { readonly planDigest: string; readonly maxExecutions: number; readonly expiresAt: number }
const maxLifetimeMs = 300_000

export function hostApprovalBytes(challenge: string, identity: Observed, scope: Scope) {
  return Buffer.from(JSON.stringify([
    'alaira:r2:keyless-shadow:host-approval:v1', challenge,
    identity.image, identity.entry, identity.patches, identity.policyDigest, identity.evaluatorDigest,
    scope.planDigest, scope.maxExecutions, scope.expiresAt,
  ]), 'utf8')
}

/** Research seam. A protected host provisions the key, observations and run lifetime separately from the signature. */
export function prepareHostShadow(
  key: KeyObject, observed: Observed, scope: Scope,
  evaluator: Args[2], catalog: Args[3], split: Args[4], driver: Args[5], authority: Args[6],
) {
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') throw new Error('keyless shadow: invalid host trust anchor')
  const challenge = randomBytes(32).toString('hex')
  const identity = Object.freeze({ ...observed, patches: Object.freeze([...observed.patches]) })
  const planDigest = campaignPlanDigest(catalog.hash, split.splitsHash, 1, KEYLESS_SHADOW_REQUEST)
  const { expiresAt, maxExecutions } = scope
  const live = () => Date.now() < expiresAt && !authority.signal.aborted && authority.alive()
  if (scope.planDigest !== planDigest || !Number.isSafeInteger(maxExecutions) || maxExecutions < 1
    || !Number.isSafeInteger(expiresAt) || expiresAt - Date.now() > maxLifetimeMs || !live()) {
    throw new Error('keyless shadow: invalid host run scope')
  }
  const expected = hostApprovalBytes(challenge, identity, { planDigest, maxExecutions, expiresAt })
  let consumed = false
  return Object.freeze({
    challenge,
    async run(signature: string) {
      if (consumed || !live() || !/^[a-f0-9]{128}$/.test(signature)
        || !verify(null, expected, key, Buffer.from(signature, 'hex'))) {
        throw new Error('keyless shadow: invalid or consumed host signature')
      }
      consumed = true
      return runKeylessShadow({ ...identity, maxExecutions }, identity, evaluator, catalog, split, driver, {
        signal: AbortSignal.any([authority.signal, AbortSignal.timeout(Math.max(1, expiresAt - Date.now()))]),
        alive: live,
      })
    },
  })
}
