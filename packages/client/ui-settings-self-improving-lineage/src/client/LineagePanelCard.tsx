/** Self-improving lineage panel plus a fail-closed campaign start control. */
import { useState } from 'react'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { LineagePanelFace } from './lineage-panel-controller.ts'
import {
  LINEAGE_EXPORT_FILENAME,
  LINEAGE_EXPORT_PATH,
  startSelfImprovingCampaign,
} from './lineage-api.ts'
import css from './LineagePanelCard.module.css'

export type LineagePanelCardProps =
  PropsRuntime<'plugins.item'>
  & PropsLocale<'settings.selfImprovingLineage'>
  & InjectFace<LineagePanelFace>

function shortDigest(digest: string): string {
  return digest.length > 16 ? `${digest.slice(0, 8)}…${digest.slice(-8)}` : digest
}

/**
 * Render round decisions, the active profile digest, and verification marks.
 * @param props Plugins page view, locale copy, and the bound lineage snapshot.
 * @returns the one-liner, an unavailable notice, or the read-only tables.
 */
export function LineagePanelCard(props: LineagePanelCardProps) {
  const { t } = props
  const snapshot = props.useLineagePanel(s => s)
  const [starting, setStarting] = useState(false)
  const [stopReason, setStopReason] = useState<string | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  if (props.view === 'summary') return t('description')

  if (!snapshot) {
    return <p className={css.empty}>{t('unavailable')}</p>
  }

  return (
    <div className={css.root}>
      <section className={css.section}>
        <h3>{t('activeProfile')}</h3>
        {snapshot.activeProfile
          ? (
            <dl className={css.dl}>
              <div><dt>{t('profileDigest')}</dt><dd title={snapshot.activeProfile.profileDigest}>{shortDigest(snapshot.activeProfile.profileDigest)}</dd></div>
              {snapshot.activeProfile.markDigest
                ? <div><dt>{t('markDigest')}</dt><dd title={snapshot.activeProfile.markDigest}>{shortDigest(snapshot.activeProfile.markDigest)}</dd></div>
                : null}
            </dl>
          )
          : <p className={css.muted}>{t('noActiveProfile')}</p>}
      </section>

      <section className={css.section}>
        <h3>{t('rounds')}</h3>
        {snapshot.rounds.length === 0
          ? <p className={css.muted}>{t('noRounds')}</p>
          : (
            <table className={css.table}>
              <thead>
                <tr>
                  <th>{t('round')}</th>
                  <th>{t('decision')}</th>
                  <th>{t('reasons')}</th>
                  <th>{t('diffDigest')}</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.rounds.map(row => (
                  <tr key={`${row.roundId}:${row.candidateId}`}>
                    <td>{row.roundId}</td>
                    <td>{row.decision}</td>
                    <td>{row.reasonCodes.join(', ') || '—'}</td>
                    <td title={row.diffDigest}>{shortDigest(row.diffDigest)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>

      <section className={css.section}>
        <h3>{t('marks')}</h3>
        {snapshot.marks.length === 0
          ? <p className={css.muted}>{t('noMarks')}</p>
          : (
            <ul className={css.list}>
              {snapshot.marks.map(mark => (
                <li key={mark.digest}>
                  <span title={mark.digest}>{shortDigest(mark.digest)}</span>
                  <span className={css.muted}> · {mark.gateVersion} · #{mark.ledgerSequence}</span>
                </li>
              ))}
            </ul>
          )}
      </section>

      <section className={css.section}>
        <h3>{t('start')}</h3>
        <button
          type="button"
          className={css.start}
          disabled={starting}
          onClick={() => {
            setStarting(true)
            setStartError(null)
            void startSelfImprovingCampaign()
              .then((receipt) => { setStopReason(receipt.stopReason) })
              .catch((error: unknown) => {
                setStartError(error instanceof Error ? error.message : String(error))
              })
              .finally(() => { setStarting(false) })
          }}
        >
          {starting ? t('starting') : t('start')}
        </button>
        {stopReason ? <p className={css.muted}>{t('lastStop')}: {stopReason}</p> : null}
        {startError ? <p className={css.muted}>{startError}</p> : null}
      </section>

      <p className={css.export}>
        <a href={LINEAGE_EXPORT_PATH} download={LINEAGE_EXPORT_FILENAME}>{t('export')}</a>
      </p>
    </div>
  )
}
