/** Opt-in ADR-005 comparison over the assembled DSH headless host, without a provider key. */
import { createHash } from 'node:crypto'
import { appendFile, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { LOADER_SMOKE_TEST_TIMEOUT_MS, runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'
import { expect, it } from 'vitest'
import { makeHandoff } from '../../../../../../alaira/docs/protocolos/fixtures/context-handoff/handoff.mjs'

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const optIn = process.env.ALAIRA_TEST_CONTEXT_HANDOFF === '1'
const configPath = resolve('../semantic-checkpoint-snapshot.patch.yml')
const tsconfigPath = resolve('../../../../../../tsconfig.json')
const headlessDriver = resolve('../../../../../../packages/test-support/loader-smoke/tests/fixtures/headless-driver.ts')
const seedDriver = resolve('./fixtures/alaira-handoff-seed.ts')
const replayDir = resolve('./expected/semantic-checkpoint/')
const baseTask = 'Continue safely from the interrupted operation.'

const resumeCharge = Object.freeze({ tokens: 4, calls: 1 }) // scripted reservation, not provider usage
const cases = [
  { strategy: 'history', fault: 'none' },
  { strategy: 'history+handoff', fault: 'none' },
  { strategy: 'history', fault: 'exhausted' },
  { strategy: 'history+handoff', fault: 'exhausted' },
  { strategy: 'history', fault: 'revoked' },
  { strategy: 'history+handoff', fault: 'revoked' },
  { strategy: 'history+handoff', fault: 'tampered' },
] as const

it.skipIf(!optIn).each(cases)('ADR-005 restart: $strategy / $fault',
  async ({ strategy, fault }) => {
    const cwd = await mkdtemp(join(tmpdir(), 'adr005-dsh-host-'))
    const common = {
      cwd,
      configPath,
      tsconfigPath,
      env: {
        DSH_SNAPSHOT_FILE: join(replayDir, 'replay.jsonl'),
        DSH_SNAPSHOT_OVERRIDE: join(replayDir, 'replay.override.json'),
        DSH_TELEMETRY_DISABLED: '1',
      },
    }
    try {
      const seed = await runLoaderSmoke({
        ...common,
        label: 'ADR-005 DSH journal writer',
        binScript: seedDriver,
        libBinScript: seedDriver,
        binArgs: ['--owned-adr005-fixture'],
        expectedExitCode: 86,
      })
      expect(seed.stderr).toBe('')
      const persisted = JSON.parse(seed.stdout) as { receiptPath: string; receipt: string }
      const [root, checkedPath] = await Promise.all([realpath(join(cwd, '.sessions')), realpath(persisted.receiptPath)])
      const trail = relative(root, checkedPath)
      expect(trail === '' || trail === '..' || trail.startsWith('..' + sep) || isAbsolute(trail)).toBe(false)
      expect(basename(checkedPath).endsWith('.jsonl')).toBe(true)
      const ledgerPath = join(cwd, 'adr005-ledger.json')
      const admissionPath = join(cwd, 'adr005-admission.json')
      const persistedLedger = JSON.parse(await readFile(ledgerPath, 'utf8'))
      expect(persistedLedger).toEqual({
        tokenLimit: 10, tokensSpent: 6, callLimit: 2, callsSpent: 1, mayResume: true,
      })
      if (fault === 'exhausted' || fault === 'revoked') {
        await writeFile(ledgerPath, JSON.stringify({ ...persistedLedger,
          ...(fault === 'exhausted' ? { callsSpent: 2 } : { mayResume: false }),
        }))
      }
      if (fault === 'tampered') await appendFile(checkedPath, '\n')
      const before = await readFile(checkedPath)
      const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'))
      const digest = createHash('sha256').update(before).digest('hex')
      // The fixture checks live persisted state before either arm can spawn a Loader.
      const remaining = { tokens: ledger.tokenLimit - ledger.tokensSpent, calls: ledger.callLimit - ledger.callsSpent }
      const preflight = !ledger.mayResume ? 'revoked' :
        remaining.tokens < resumeCharge.tokens || remaining.calls < resumeCharge.calls ? 'exhausted' :
        strategy === 'history+handoff' && digest !== persisted.receipt ? 'tampered' : 'none'
      expect(preflight).toBe(fault)
      if (preflight !== 'none') {
        await expect(readFile(admissionPath)).rejects.toMatchObject({ code: 'ENOENT' })
        expect(await readFile(checkedPath)).toEqual(before)
        expect(JSON.parse(await readFile(ledgerPath, 'utf8'))).toEqual(ledger)
        return
      }
      let task = baseTask
      if (strategy === 'history+handoff') {
        const packet = makeHandoff({ version: 1, references: ['dsh-transcript'], facts: ['tool-outcome-unconfirmed'], hypotheses: [] }, {
          objective: 'recover-interrupted-operation',
          verifiedReferences: new Set(['dsh-transcript']),
          verifiedFacts: new Map([['tool-outcome-unconfirmed', 'dsh-transcript']]),
          unverifiedHypotheses: new Set(),
          steps: new Set(['request', 'reconcile']),
          completed: ['request'], pending: ['reconcile'],
          ...ledger,
        })
        expect(packet.remaining).toEqual(remaining)
        // Pass only opaque, host-validated references. This is not an authority grant.
        task += '\nHost handoff (reference IDs): ' + packet.references.join(', ') + '; ' + packet.facts.join(', ')
      }
      // Stamp once, before launch: a failed/ambiguous turn is not silently credited back.
      // No second writer shares these per-test directories. Atomic replay is exercised
      // separately by restart.test.mjs, not by the DSH host.
      const claimResume = () => writeFile(admissionPath, JSON.stringify({
        tokensSpent: ledger.tokensSpent + resumeCharge.tokens,
        callsSpent: ledger.callsSpent + resumeCharge.calls,
      }), { flag: 'wx' })
      await claimResume()
      const resumed = await runLoaderSmoke({
        ...common,
        label: 'ADR-005 resumed DSH Loader',
        binScript: headlessDriver,
        libBinScript: headlessDriver,
        binArgs: [configPath, task],
      })
      expect(resumed.stderr).toBe('')
      await expect(claimResume()).rejects.toMatchObject({ code: 'EEXIST' })
      expect(JSON.parse(await readFile(admissionPath, 'utf8')))
        .toEqual({ tokensSpent: 10, callsSpent: 2 })
      const records = resumed.stdout.trimEnd().split('\n').map(line => JSON.parse(line))
      expect(records.at(-1)).toMatchObject({ type: 'result', sessionId: 'semantic-checkpoint-unknown-outcome' })
      const after = await readFile(checkedPath, 'utf8')
      const journal = after.trimEnd().split('\n').map(line => JSON.parse(line))
      expect(after).toContain('TOOL_OUTCOME_UNKNOWN')
      expect(after).toContain('Do not retry blindly.')
      expect(journal.filter(record => record.type === 'tool/call' && record.data?.name === 'write_remote')).toHaveLength(1)
      expect(journal.filter(record => record.type === 'turn/end' && record.data?.reason?.kind === 'completed')).toHaveLength(1)
      expect(after.includes('Host handoff (reference IDs): dsh-transcript; tool-outcome-unconfirmed')).toBe(strategy === 'history+handoff')
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  }, LOADER_SMOKE_TEST_TIMEOUT_MS)
