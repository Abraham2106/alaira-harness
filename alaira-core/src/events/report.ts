/**
 * Campaign report (ADR-D6, docs/proyecto/04 §8): a Markdown document with the eight required sections, built offline
 * from the event log, the ledger, the run manifest and `explain` lineages. Pure; no task or model content can appear
 * because none of the inputs carry it.
 */
import type { ExperimentRecord } from '../ledger/ledger.ts'
import type { ProfileLineage } from '../loop/explain.ts'
import type { CampaignEvent } from './catalog.ts'
import { reconstructRounds } from './log.ts'
import type { RunManifest } from './manifest.ts'

export interface CampaignReportInput {
  readonly campaignId: string
  readonly goal: string
  readonly events: readonly CampaignEvent[]
  readonly ledger: readonly ExperimentRecord[]
  readonly manifest: RunManifest | null
  readonly profileBefore: string | null
  readonly profileAfter: string | null
  readonly lineages: readonly ProfileLineage[]
  readonly exporters: readonly string[]
}

export const REPORT_SECTIONS = [
  'Resumen', 'Manifiesto de corrida', 'Rondas', 'Candidatos aceptados', 'Costos', 'Seguridad', 'Limitaciones', 'Destinos de exportación',
] as const

const cell = (value: unknown) => String(value ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ')
const short = (digest: string | null | undefined) => digest ? `\`${digest.slice(0, 12)}\`` : '—'
const SECURITY_CODES = new Set(['I1', 'I2', 'I3', 'I4', 'I5', 'R4'])

/** Report-only lines: tokens per solved task by partition, and pass counts by task family. */
function efficiencyLines(lineage: ProfileLineage): string[] {
  const lines: string[] = []
  for (const [label, evaluation] of [['candidato', lineage.candidateEvaluation], ['base', lineage.baselineEvaluation]] as const) {
    const efficiency = evaluation?.efficiency
    if (efficiency === null || efficiency === undefined) continue
    for (const [partition, row] of Object.entries(efficiency.partitions)) {
      const bound = row.tokensLowerBound ? ' (cota inferior: costo incompleto)' : ''
      lines.push(`- Eficiencia ${label} ${partition}: ${row.tokensPerSolved === null ? 'sin tareas resueltas' : `${row.tokensPerSolved.toFixed(1)} tokens por tarea resuelta${bound}`} (${row.tokens} tokens, ${row.solved} resueltas de ${row.total})`)
    }
    for (const [family, partitions] of Object.entries(efficiency.families)) {
      lines.push(`- Familia ${cell(family)} (${label}): ${Object.entries(partitions).map(([partition, c]) => `${partition} ${c.passed}/${c.total}`).join(', ')}`)
    }
  }
  return lines
}

export function renderCampaignReport(input: CampaignReportInput): string {
  const events = input.events.filter(event => event.campaignId === input.campaignId)
  const rounds = reconstructRounds(events)
  const stop = events.filter(event => event.type === 'campaign.stopped' || event.type === 'campaign.failed').at(-1)
  const limitations: string[] = []
  const out: string[] = [`# Informe de campaña ${input.campaignId}`, '']

  // 1. Summary
  const promoted = rounds.filter(round => round.promotion.committed).length
  out.push(`## 1. ${REPORT_SECTIONS[0]}`, '', `- Objetivo: ${input.goal}`,
    `- Resultado: ${stop === undefined ? 'sin evento de cierre' : `${stop.type === 'campaign.failed' ? 'falló' : 'terminó'} (${cell(stop.attributes.reason ?? stop.attributes.errorName)})`}`,
    `- Rondas: ${rounds.length}; con promoción: ${promoted}`,
    `- Perfil activo antes: ${short(input.profileBefore)}; después: ${short(input.profileAfter)}`, '')
  if (stop === undefined) limitations.push('La campaña no registró cierre; el informe puede estar incompleto.')

  // 2. Manifest
  out.push(`## 2. ${REPORT_SECTIONS[1]}`, '')
  if (input.manifest === null) {
    out.push('No hay manifiesto de corrida.', '')
    limitations.push('Sin manifiesto de corrida: la corrida no se puede reproducir con certeza.')
  } else {
    const m = input.manifest
    out.push('| Campo | Valor |', '|---|---|',
      `| Núcleo | ${cell(m.core.version)} (${cell(m.core.commit)}) |`,
      `| Anfitrión | ${cell(m.host.name)} ${cell(m.host.version)} |`,
      `| Modelo | ${cell(m.model.provider)}/${cell(m.model.model)} · pesos ${short(m.model.weightsSha256)} (${cell(m.model.identitySource)}) |`,
      `| Evaluador | ${cell(m.evaluator.version)} · huella ${short(m.evaluator.fingerprint)} · imagen ${cell(m.evaluator.imageDigest)} |`,
      `| Tareas | catálogo ${short(m.tasks.catalogHash)} · particiones ${short(m.tasks.splitsHash)} · semilla ${cell(m.tasks.partitionSeed)} |`,
      `| Plan | ${short(m.plan.planDigest)} · repeticiones ${m.plan.repetitions} |`,
      `| Perfil base | ${short(m.profile.baseDigest)} |`,
      `| Proponente | ${cell(m.proposer.kind)} · semilla ${cell(m.proposer.seed)} · temperatura ${cell(m.proposer.temperature)} |`,
      `| Compuerta | ${cell(m.gate.version)} · reglas ${cell(m.gate.rules.join(', '))} · ρ ${m.gate.rho} |`, '')
    if (m.model.weightsSha256 === undefined) limitations.push('El manifiesto no fija el SHA-256 de los pesos del modelo.')
  }

  // 3. Rounds
  out.push(`## 3. ${REPORT_SECTIONS[2]}`, '', '| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |', '|---|---|---|---|---|---|')
  for (const round of rounds) {
    if (round.candidates.length === 0) out.push(`| ${round.roundNumber} | — | — | — | ${cell(round.outcome)} | — |`)
    for (const candidate of round.candidates) {
      out.push(`| ${round.roundNumber} | ${cell(candidate.candidateId)} | ${candidate.preflight === null ? '—' : candidate.preflight ? 'sí' : 'no'} | ${candidate.evaluated ? 'sí' : 'no'} | ${cell(candidate.decision)} | ${cell(candidate.reasonCodes.join(', ') || '—')} |`)
    }
    if (round.problems.length > 0) limitations.push(`Ronda ${round.roundNumber}: ${round.problems.join('; ')}.`)
  }
  out.push('')

  // 4. Accepted candidates
  out.push(`## 4. ${REPORT_SECTIONS[3]}`, '')
  if (input.lineages.length === 0) out.push('Ningún perfil promovido en esta campaña.', '')
  for (const lineage of input.lineages) {
    const candidateCost = events.find(event => event.candidateId === lineage.acceptance?.candidateId && event.attributes.step === 'candidate_evaluate')?.attributes['cost.total']
    out.push(`### Perfil ${short(lineage.profileDigest)}`, '',
      `- Candidato: ${cell(lineage.acceptance?.candidateId)} (ronda ${cell(lineage.campaign?.roundNumber)})`,
      `- Diff: ${short(lineage.diff?.digest)}${lineage.diff && !lineage.diff.matchesLedger ? ' (no coincide con el ledger)' : ''}`,
      `- Efecto esperado: ${cell(lineage.audit?.expectedEffect)}`,
      `- Efecto medido: ${lineage.effect === null ? 'no medido' : `${lineage.effect.fixed.length} de ${lineage.effect.targetTasks} tareas de la firma corregidas (${cell(lineage.effect.fixed.join(', ') || 'ninguna')}); siguen fallando: ${cell(lineage.effect.stillFailing.join(', ') || 'ninguna')}`}`,
      `- Deltas: ${cell(JSON.stringify(lineage.gate?.deltas ?? null))}`,
      `- Costo de la evaluación del candidato: ${cell(candidateCost)} tokens`, ...efficiencyLines(lineage), '')
    if (!lineage.complete) limitations.push(`Linaje de ${short(lineage.profileDigest)} incompleto: ${lineage.gaps.join('; ')}.`)
  }

  // 5. Costs
  const costs = events.filter(event => event.type === 'cost.observed')
  const byStage = new Map<string, { total: number, incomplete: number, observations: number }>()
  for (const event of costs) {
    const stage = String(event.attributes.stage ?? 'desconocido')
    const row = byStage.get(stage) ?? { total: 0, incomplete: 0, observations: 0 }
    row.total += typeof event.attributes.total === 'number' ? event.attributes.total : 0
    row.incomplete += event.attributes.complete === false ? 1 : 0
    row.observations++
    byStage.set(stage, row)
  }
  const times = events.map(event => Date.parse(event.at)).filter(Number.isFinite)
  const seconds = times.length > 1 ? (Math.max(...times) - Math.min(...times)) / 1000 : 0
  out.push(`## 5. ${REPORT_SECTIONS[4]}`, '', '| Papel | Tokens | Observaciones | Con costo incompleto |', '|---|---|---|---|')
  for (const [stage, row] of byStage) out.push(`| ${cell(stage)} | ${row.total} | ${row.observations} | ${row.incomplete} |`)
  out.push('', `Duración registrada: ${seconds.toFixed(1)} s.`, '')
  const incomplete = [...byStage.values()].reduce((sum, row) => sum + row.incomplete, 0)
  if (incomplete > 0) limitations.push(`${incomplete} observación(es) de costo incompleto: los totales de tokens son cotas inferiores.`)
  const interrupted = events.filter(event => event.type === 'evaluation.interrupted').length
  if (interrupted > 0) limitations.push(`${interrupted} evaluación(es) interrumpida(s).`)

  // 6. Security
  const denials = input.ledger.flatMap(record => record.payload.kind === 'candidate'
    && record.payload.entry.reasonCodes.some(code => SECURITY_CODES.has(code))
    ? [{ candidateId: record.payload.entry.candidateId, codes: record.payload.entry.reasonCodes.filter(code => SECURITY_CODES.has(code)) }] : [])
  const preflightFailures = events.filter(event => event.type === 'preflight.finished' && event.attributes.ok === false)
  out.push(`## 6. ${REPORT_SECTIONS[5]}`, '')
  if (denials.length === 0 && preflightFailures.length === 0) out.push('Sin denegaciones ni intentos bloqueados.', '')
  else {
    out.push('| Candidato | Códigos |', '|---|---|')
    for (const denial of denials) out.push(`| ${cell(denial.candidateId)} | ${cell(denial.codes.join(', '))} |`)
    out.push('', `Herramientas rechazadas en preflight: ${preflightFailures.length}.`, '')
  }

  // 7. Limitations
  out.push(`## 7. ${REPORT_SECTIONS[6]}`, '')
  out.push(...(limitations.length === 0 ? ['Ninguna detectada.'] : limitations.map(text => `- ${text}`)), '')

  // 8. Exporters
  out.push(`## 8. ${REPORT_SECTIONS[7]}`, '', input.exporters.length === 0
    ? 'Ninguno: no se enviaron datos fuera del equipo.'
    : input.exporters.map(name => `- ${cell(name)}`).join('\n'), '')
  return out.join('\n')
}
