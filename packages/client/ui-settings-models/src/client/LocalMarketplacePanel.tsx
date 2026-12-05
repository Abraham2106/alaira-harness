/** Presentational marketplace panel within the existing Harness settings shell. */
import { Button, IconSearchOutlineRegular, IconDownloadOutlineRegular, IconChevronLeftOutlineRegular, IconPlayOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Dispatch, SetStateAction } from 'react'
import type { ResourceSnapshot } from '@deepseek-ai/dsh-client-resources/client'
import type { LocalSnapshot, LocalCatalog, LocalFiles, LocalPublishers } from './local-models-api.ts'
import type { LocalModelsKey } from './local-models-copy.ts'
import css from './LocalModelsSection.module.css'
import baseStyles from './ModelsSection.module.css'
import { explainProviderGate } from './provider-gate.ts'

function compactCount(value?: number) {
  return value === undefined ? '—' : new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

/** Same rule as evaluationNamesFile in the catalogue: only this GGUF filename counts as the evaluated artifact. */
function evaluationNamesFile(model: string | null, file: string) {
  if (!model) return false
  const leaf = (value: string) => value.replace(/\\/g, '/').split('/').filter(part => part.length > 0).pop()?.trim().toLowerCase() ?? ''
  const named = leaf(model)
  return named.endsWith('.gguf') && named === leaf(file)
}

function reportedEvaluations(rows: LocalFiles['evaluations']) {
  const kept: NonNullable<LocalFiles['evaluations']> = []
  for (const row of rows ?? []) {
    if (!Number.isFinite(row.value) || !row.revision || !row.metric || !row.sourceURL) continue
    try {
      const url = new URL(row.sourceURL)
      if (url.protocol !== 'https:' || !(url.hostname === 'huggingface.co' || url.hostname.endsWith('.huggingface.co'))) continue
    } catch { continue }
    kept.push(row)
  }
  return kept
}

type ShownEvaluation = NonNullable<LocalFiles['evaluations']>[number] & { baseModel?: boolean; dateKind?: string }

function VariantEvaluations({ file, evaluations, t }: { file: LocalFiles['files'][number]; evaluations: LocalFiles['evaluations']; t: (key: LocalModelsKey) => string }) {
  const attached = (file as { evaluations?: ShownEvaluation[] }).evaluations
  const rows: ShownEvaluation[] = Array.isArray(attached)
    ? attached
    : reportedEvaluations(evaluations).map(row => ({ ...row, baseModel: !evaluationNamesFile(row.model, file.file) }))
  if (rows.length === 0) return <small className={css.muted}>{t('noBenchmark')}</small>
  return (
    <ul className={css.list} aria-label={t('benchmarks')}>
      {rows.map(result => (
        <li key={`${result.model}:${result.task}:${result.dataset}:${result.datasetRevision}:${result.metric}:${result.revision}:${result.value}`}>
          <p>
            {t('source')}: <a href={result.sourceURL} target="_blank" rel="noreferrer">{result.dataset ?? result.sourceURL}</a>
            {' · '}{t('metric')}: {result.metric} = {result.value}
          </p>
          <small>
            {t('benchmarkVersion')}: {result.datasetRevision ?? t('unknown')}
            {' · '}{t('revision')}: {result.revision}
            {' · '}{t('date')}: {result.date ?? t('unknown')}{result.dateKind === 'repository-last-modified' ? ` (${t('evaluationDate')})` : ''}
            {' · '}{t('evaluatedModel')}: {result.model ?? t('unknown')}
            {result.task ? ` · ${t('task')}: ${result.task}` : ''}
          </small>
          {(result.baseModel ?? !evaluationNamesFile(result.model, file.file)) && <p className={css.muted}>{t('benchmarkNote')}</p>}
        </li>
      ))}
    </ul>
  )
}

function modelTags(
  t: (key: LocalModelsKey) => string,
  publisher: string,
  downloads?: number,
  likes?: number,
) {
  return (
    <ul className={css.tags}>
      <li className={`${css.chip} ${css.chipPublisher}`} aria-label={t('publisher')}>{publisher}</li>
      <li className={`${css.chip} ${css.chipStat}`} aria-label={t('downloads')}>↓ {compactCount(downloads)}</li>
      <li className={`${css.chip} ${css.chipStat}`} aria-label={t('likes')}>★ {compactCount(likes)}</li>
      <li className={`${css.chip} ${css.chipFormat}`}>{t('gguf')}</li>
    </ul>
  )
}

interface Props {
  tabsId: string
  snapshot: LocalSnapshot
  busy: boolean
  mutate: (path: string, body: object) => Promise<void>
  t: (key: LocalModelsKey) => string
  fitLabel: (status?: string) => string
  bytes: (value?: number) => string
  draft: string
  setDraft: Dispatch<SetStateAction<string>>
  setQuery: Dispatch<SetStateAction<string | undefined>>
  setRepo: Dispatch<SetStateAction<string | undefined>>
  setRevision: Dispatch<SetStateAction<number>>
  catalog: ResourceSnapshot<LocalCatalog>
  publishers: ResourceSnapshot<LocalPublishers>
  repo: string | undefined
  files: ResourceSnapshot<LocalFiles>
  quantFilter: string
  setQuantFilter: Dispatch<SetStateAction<string>>
  fitOnly: boolean
  setFitOnly: Dispatch<SetStateAction<boolean>>
  maxSize: string
  setMaxSize: Dispatch<SetStateAction<string>>
  targetEngine: string
  setTargetEngine: Dispatch<SetStateAction<string>>
}

export function LocalMarketplacePanel({
  tabsId,
  snapshot,
  busy,
  mutate,
  t,
  fitLabel,
  bytes,
  draft,
  setDraft,
  setQuery,
  setRepo,
  setRevision,
  catalog,
  publishers,
  repo,
  files,
  quantFilter,
  setQuantFilter,
  fitOnly,
  setFitOnly,
  maxSize,
  setMaxSize,
  targetEngine,
  setTargetEngine,
}: Props) {
  const visibleFiles = files.value?.files
    .filter(
      file =>
        (!quantFilter ||
                                    file.quantization === quantFilter) &&
                                  (!fitOnly ||
                                    file.fit?.status !== 'insufficient') &&
                                  (!maxSize ||
                                    (file.size !== undefined &&
                                      file.size <=
                                        Number(maxSize) * 1073741824)) &&
                                  (!targetEngine ||
                                    (file.format.toLowerCase() === 'gguf' &&
                                      ['ollama', 'qvac', 'llamacpp'].includes(
                                        targetEngine,
                                      ))),
    )
 ?? []
  const publisherMark = (author?: string) =>
    publishers.value?.publishers.find(
      row =>
        row.author.toLowerCase() === author?.toLowerCase() ||
        row.query.toLowerCase() === author?.toLowerCase(),
    )
  return (<div
    role="tabpanel"
    id={tabsId + '-marketplace-panel'}
    aria-labelledby={tabsId + '-marketplace'}
  >
    <form
      className={css.search}
      onSubmit={(event) => {
        event.preventDefault()
        setQuery(draft.trim())
        setRepo(undefined)
        setRevision(value => value + 1)
      }}
    >
      <label className={css.srOnly} htmlFor="alaira-model-query">{t('query')}</label>
      <div className={css.inline}>
        <input
          id="alaira-model-query"
          placeholder={t('query')}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
          }}
        />
        <Button variant="outline" type="submit" disabled={busy} aria-label={t('search')}>
          <IconSearchOutlineRegular />
        </Button>
      </div>

    </form>
    {publishers.status === 'loading' && <p role="status">{t('loading')}</p>}
    {publishers.value && (
      <div className={css.publishers}>
        <ul aria-label={t('publishers')}>
          {publishers.value.publishers.map(publisher => (
            <li key={publisher.id}>
              <Button
                variant={draft === publisher.query ? 'primary' : 'outline'}
                type="button"
                aria-pressed={draft === publisher.query}
                disabled={busy}
                onClick={() => {
                  setDraft(publisher.query)
                  setQuery(publisher.query)
                  setRepo(undefined)
                  setRevision(value => value + 1)
                }}
              >
                {publisher.avatar ? <img src={publisher.avatar} alt="" width={24} height={24} /> : <span aria-hidden className={css.publisherFallback}>{publisher.label.slice(0, 1)}</span>}
                {publisher.label}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    )}
    {publishers.value && !catalog.value && !repo && (
      <ul className={css.list} aria-label={t('featured')}>
        {publishers.value.publishers.map((publisher) => {
          const model = publisher.model
          if (!model) return null
          return (
            <li key={model.id}>
              <div className={css.row}>
                <strong className={css.identity}>
                  {publisher.avatar ? <img src={publisher.avatar} alt="" width={24} height={24} /> : <span aria-hidden className={css.publisherFallback}>{publisher.label.slice(0, 1)}</span>}
                  {model.id}
                </strong>
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => {
                    setRepo(model.id)
                    setQuantFilter('')
                  }}
                >
                  {t('variants')}
                </Button>
              </div>
              {modelTags(t, publisher.label, model.downloads, model.likes)}
            </li>
          )
        })}
      </ul>
    )}
    <details className={css.help}><summary>{t('marketplaceHelp')}</summary><p>{t('searchHint')}</p><p>{t('rankingNote')}</p></details>
    {catalog.status === 'loading' && (
      <p role="status">{t('loading')}</p>
    )}
    {catalog.status === 'failed' && catalog.failure?.message && (
      <>
        <p role="alert" className={css.error}>{explainProviderGate(catalog.failure.message, t('gatedHost'))}</p>
        {explainProviderGate(catalog.failure.message, t('gatedHost')) !== catalog.failure.message && (
          <details className={css.help}><summary>{t('details')}</summary><small>{catalog.failure.message}</small></details>
        )}
      </>
    )}
    {catalog.value && (
      <>
        <ul className={css.tags}>
          <li className={css.chip}>{catalog.value.source}</li>
          {catalog.value.cached && <li className={css.chip}>{t('offline')}</li>}
        </ul>
        {!repo && <ul className={css.list}>
          {catalog.value.models.map((model) => {
            const mark = publisherMark(model.author)
            return (
              <li key={model.id}>
                <div className={css.row}>
                  <strong className={css.identity}>{mark?.avatar && <img src={mark.avatar} alt="" width={24} height={24} />}{model.id}</strong>
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => {
                      setRepo(model.id)
                      setQuantFilter('')
                    }}
                  >
                    {t('variants')}
                  </Button>
                </div>
                {modelTags(t, model.author ?? model.id.split('/')[0] ?? model.id, model.downloads, model.likes)}
                {!!model.tags?.length && <details className={css.help}><summary>{t('details')}</summary><small>{model.tags.join(' · ')}</small></details>}

              </li>
            )})}
        </ul>}
        {catalog.value.models.length === 0 && <p>{t('noResults')}</p>}
      </>
    )}
    {repo && (
      <section className={css.variants}>
        <Button variant="outline" onClick={() => { setRepo(undefined) }}><IconChevronLeftOutlineRegular />{t('backToResults')}</Button>
        <h3>
          {t('variantTitle')}: {repo}
        </h3>
        <details className={css.help}><summary>{t('quantFitHelp')}</summary><p>{t('precisionNote')}</p><p>{t('fitNote')}</p><p>{t('downloadNote')}</p><p>{t('engineFilterNote')}</p></details>
        <a
          href={`https://huggingface.co/${encodeURI(repo)}`}
          target="_blank"
          rel="noreferrer"
        >
          {t('repoLink')}
        </a>
        {files.status === 'loading' && (
          <p role="status">{t('loading')}</p>
        )}
        {files.status === 'failed' && files.failure?.message && (
          <>
            <p role="alert" className={css.error}>{explainProviderGate(files.failure.message, t('gatedHost'))}</p>
            {explainProviderGate(files.failure.message, t('gatedHost')) !== files.failure.message && (
              <details className={css.help}><summary>{t('details')}</summary><small>{files.failure.message}</small></details>
            )}
          </>
        )}
        {files.value && (
          <>
            <details className={css.help}><summary>{t('modelDetails')}</summary>                      <p>
              {t('license')}: {files.value.license ?? t('unknown')} ·{' '}
              <code>{files.value.revision}</code>
            </p>
            {files.value.cached && <p className={css.muted}>{t('offline')} · {files.value.cachedAt}</p>}
            <p>
              {t('quantPublisher')}:{' '}
              {files.value.publisher ?? t('unknown')} ·{' '}
              {t('originalAuthor')}:{' '}
              {files.value.originalAuthors?.join(', ') ||
                          t('unknown')}{' '}
              · {t('host')}: {files.value.host ?? t('unknown')}
            </p>
            <p>
              {t('baseModels')}:{' '}
              {files.value.baseModels?.join(', ') || t('unknown')}
            </p>
            <p className={css.muted}>{t('toolUnknown')}</p>
            </details>
            <div className={css.filters}>
              <label>
                {t('engineFilter')}
                <select className={`${baseStyles.input} ${baseStyles.selectInput}`}
                  value={targetEngine}
                  onChange={(event) => {
                    setTargetEngine(event.target.value)
                  }}
                >
                  <option value="">{t('allEngines')}</option>
                  {snapshot.engines.map(engine => (
                    <option key={engine.id} value={engine.id}>
                      {engine.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('maxSize')}
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={maxSize}
                  onChange={(event) => {
                    setMaxSize(event.target.value)
                  }}
                />
              </label>
              <label>
                {t('filterQuant')}
                <select className={`${baseStyles.input} ${baseStyles.selectInput}`}
                  value={quantFilter}
                  onChange={(event) => {
                    setQuantFilter(event.target.value)
                  }}
                >
                  <option value="">{t('allVariants')}</option>
                  {Array.from(
                    new Set(
                      files.value.files
                        .map(file => file.quantization)
                        .filter((value): value is string => !!value),
                    ),
                  ).map(value => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={fitOnly}
                  onChange={(event) => {
                    setFitOnly(event.target.checked)
                  }}
                />{' '}
                {t('fitFilter')}
              </label>
            </div>
            <div className={css.tableScroll}>
              <table>
                <caption>{t('variantTitle')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('model')}</th>
                    <th scope="col">{t('size')}</th>
                    <th scope="col">{t('quant')}</th>
                    <th scope="col">{t('fit')}</th>
                    <th scope="col">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFiles.map((file) => {
                    const downloaded = snapshot.library.find(
                      model =>
                        file.sha256 &&
                        model.sha256 === file.sha256 &&
                        JSON.stringify(model.parts) === JSON.stringify(file.parts),
                    )
                    const downloading = snapshot.downloads.some(job => file.sha256 && job.sha256 === file.sha256 && ['queued', 'downloading'].includes(job.status))
                    return (
                      <tr key={file.file}>
                        <th scope="row">
                          {file.file}
                          <small>{file.format}</small>
                          {file.parts && <small>{file.parts.length} {t('shards')}</small>}
                          {file.unavailableReason && <small className={css.error}>{file.unavailableReason}</small>}
                          <VariantEvaluations file={file} evaluations={files.value?.evaluations} t={t} />
                        </th>
                        <td>{bytes(file.size)}</td>
                        <td>{file.quantization ?? t('unknown')}</td>
                        <td title={file.fit?.reason}>
                          {fitLabel(file.fit?.status)}
                          <small>
                            {bytes(file.fit?.estimatedMemoryBytes)}
                          </small>
                        </td>
                        <td>
                          <Button
                            variant={downloaded ? 'primary' : 'outline'}
                            type="button"
                            disabled={
                              busy || !file.sha256 || !file.size || (!downloaded && !!file.unavailableReason) || downloading
                            }
                            onClick={() => {
                              if (downloaded) { void mutate('/activate', { engine: 'llamacpp', model: downloaded.id }); return }
                              const catalogFiles = files.value
                              if (!catalogFiles) return
                              void mutate('/download', {
                                repo: catalogFiles.repo,
                                revision: catalogFiles.revision,
                                file: file.file,
                                sha256: file.sha256,
                                size: file.size,
                              })
                            }}
                          >
                            {downloaded ? <IconPlayOutlineRegular /> : <IconDownloadOutlineRegular />}{t(downloaded ? 'useInChat' : downloading ? 'downloading' : 'download')}
                          </Button>
                        </td>
                      </tr>
                    )})}
                </tbody>
              </table>
            </div>
            {visibleFiles.length === 0 && <p>{t(files.value.files.length === 0 ? 'noFiles' : 'noResults')}</p>}
          </>
        )}
      </section>
    )}
  </div>) }
