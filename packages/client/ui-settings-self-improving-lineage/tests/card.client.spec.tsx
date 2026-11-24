// @vitest-environment jsdom
/** Lineage Plugins page: digest rows and recorded reason codes, including sealed rollback. */

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { LineagePanelCard, type LineagePanelCardProps } from '../src/client/LineagePanelCard.tsx'
import {
  CAMPAIGN_START_PATH,
  LINEAGE_EXPORT_FILENAME,
  LINEAGE_EXPORT_PATH,
  type SelfImprovingLineagePanelSnapshot,
} from '../src/client/lineage-api.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]
const digest = 'ab'.repeat(32)

const snapshot: SelfImprovingLineagePanelSnapshot = {
  rounds: [{
    roundId: 'camp-r2',
    roundNumber: 2,
    decision: 'rollback',
    candidateId: 'candidate-2',
    diffDigest: digest,
    reasonCodes: ['dsl-checkpoint-regression', 'sealed-partition-consumed'],
  }],
  activeProfile: { profileDigest: digest, markDigest: digest },
  marks: [{ digest, gateVersion: 'gamma-3', ledgerSequence: 5, at: '1970-01-01T00:00:00.000Z' }],
}

function renderCard(
  panel: SelfImprovingLineagePanelSnapshot | null,
  view: 'summary' | 'page' = 'page',
) {
  const store = createSnapshotStore<SelfImprovingLineagePanelSnapshot | null>(panel)
  const props = { view, t, useLineagePanel: bindSnapshotSelector(store) } as unknown as LineagePanelCardProps
  render(<LineagePanelCard {...props} />)
}

describe('LineagePanelCard', () => {
  it('renders its one-liner alone in the summary view', () => {
    renderCard(snapshot, 'summary')
    expect(document.body.textContent).toBe(en.description)
    expect(screen.queryByText(en.rounds)).toBeNull()
  })

  it('reports when the host panel is unavailable', () => {
    renderCard(null)
    expect(screen.getByText(en.unavailable)).toBeTruthy()
  })

  it('shows recorded sealed-rollback reasons without hiding dsl-checkpoint-regression', () => {
    renderCard(snapshot)
    expect(screen.getByText('dsl-checkpoint-regression, sealed-partition-consumed')).toBeTruthy()
    expect(screen.getByText('rollback')).toBeTruthy()
    expect(screen.getByText(en.activeProfile)).toBeTruthy()
    expect(Object.keys(en).every(key => key in zh)).toBe(true)
  })

  it('offers a campaign start control only when the host panel is present', () => {
    renderCard(snapshot)
    expect(screen.getByRole('button', { name: en.start })).toBeTruthy()
    cleanup()
    renderCard(null)
    expect(screen.queryByRole('button', { name: en.start })).toBeNull()
    cleanup()
    renderCard(snapshot, 'summary')
    expect(screen.queryByRole('button', { name: en.start })).toBeNull()
    expect(CAMPAIGN_START_PATH).toBe('/api/alaira/self-improving/campaign/start')
  })

  it('offers a same-origin JSONL download only when the host panel is present', () => {
    renderCard(snapshot)
    const link = screen.getByRole('link', { name: en.export })
    expect(link.getAttribute('href')).toBe(LINEAGE_EXPORT_PATH)
    expect(link.getAttribute('download')).toBe(LINEAGE_EXPORT_FILENAME)
    cleanup()
    renderCard(null)
    expect(screen.queryByRole('link', { name: en.export })).toBeNull()
    cleanup()
    renderCard(snapshot, 'summary')
    expect(screen.queryByRole('link', { name: en.export })).toBeNull()
  })
})
