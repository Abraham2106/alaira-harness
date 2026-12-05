import { observeLedgerTip, type LedgerStore } from '../stores/ledger-store.ts'
import { s, type Infer } from '../schema.ts'
import {
  canonicalVerificationMarkDigest,type ExperimentEntry,type VerificationMarkBody,
} from './ledger.ts'

const label=s.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/)

const issuedCredentials=new WeakSet<HostMarkCredential>()
const HostMarkCredentialBrand=Symbol('alaira.experiment-ledger.host-mark-credential')

/** Host-injected kernel capability; models and tools must never synthesize this object. */
export interface HostMarkCredential {
  readonly actor: string
  readonly [HostMarkCredentialBrand]: true
}

const credentialSchema=s.custom<HostMarkCredential>((value):value is HostMarkCredential=>{
  return typeof value==='object'&&value!==null
    &&issuedCredentials.has(value as HostMarkCredential)
    &&typeof (value as HostMarkCredential).actor==='string'
    &&label.safeParse((value as HostMarkCredential).actor).success
})

/** Issued only from host bootstrap code that already authenticated the kernel actor. */
export function createHostMarkCredential(actor:string):HostMarkCredential{
  const parsed=label.parse(actor)
  const credential=Object.freeze({ actor:parsed,[HostMarkCredentialBrand]:true as const })
  issuedCredentials.add(credential)
  return credential
}

export interface VerificationMark {
  readonly version: 1
  readonly at: string
  readonly actor: string
  readonly digest: string
  readonly body: VerificationMarkBody
}

const markInputSchema=s.strictObject({
  artifactDigest:s.string().regex(/^[a-f0-9]{64}$/),
  gateVersion:label,
  suiteDigest:s.string().regex(/^[a-f0-9]{64}$/),
  metricsDigest:s.string().regex(/^[a-f0-9]{64}$/),
})

export type VerificationMarkInput=Infer<typeof markInputSchema>

/** Validate mark fields recovered from an owner-controlled durable intent. */
export function parseVerificationMarkInput(value:unknown):VerificationMarkInput{
  return markInputSchema.parse(value)
}

/** Host-only atomic acceptance and mark issuance; rejected credentials cannot append either record. */
export function issueAcceptedCandidateMark(
  credential:HostMarkCredential,ledger:LedgerStore,entry:ExperimentEntry,input:VerificationMarkInput,expectedTip:string,
):VerificationMark{
  return commitAcceptedCandidateMark(credential,ledger,entry,input,expectedTip).mark
}

/** Return the exact committed tip so publication need not scan the ledger again on the normal path. */
export function commitAcceptedCandidateMark(
  credential:HostMarkCredential,ledger:LedgerStore,entry:ExperimentEntry,input:VerificationMarkInput,expectedTip:string,
):{readonly mark:VerificationMark;readonly tip:string}{
  if(!credentialSchema.safeParse(credential).success)throw new Error('verification-mark-unauthorized')
  const parsed=markInputSchema.parse(input)
  const {body,tip}=ledger.appendAcceptanceWithMark(entry,parsed,expectedTip)
  return {mark:{version:1,at:new Date().toISOString(),actor:credential.actor,digest:canonicalVerificationMarkDigest(body),body},tip}
}

/**
 * Emit and persist a verification mark using host kernel credential only.
 * @param credential Injected host actor capability; never constructed from model output.
 * @param ledger Open experiment ledger whose tip must match the requested sequence.
 */
export function issueVerificationMark(
  credential:HostMarkCredential,ledger:LedgerStore,input:VerificationMarkInput,
):VerificationMark{
  if(!credentialSchema.safeParse(credential).success)throw new Error('verification-mark-unauthorized')
  const parsed=markInputSchema.parse(input)
  const tip=observeLedgerTip(ledger)
  const ledgerSequence=tip.sequence
  if(parsed.artifactDigest.length!==64)throw new Error('verification-mark-unauthorized')
  const body:VerificationMarkBody={
    artifactDigest:parsed.artifactDigest,gateVersion:parsed.gateVersion,suiteDigest:parsed.suiteDigest,
    metricsDigest:parsed.metricsDigest,ledgerSequence,
  }
  const at=new Date().toISOString()
  const mark:VerificationMark={
    version:1,at,actor:credential.actor,digest:canonicalVerificationMarkDigest(body),body,
  }
  ledger.appendVerificationMarkPayload(body,tip.digest)
  return mark
}
