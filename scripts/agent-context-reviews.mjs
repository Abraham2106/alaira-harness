/** Validate local, committed semantic review annotations before overlaying inferred ranges. */
const categories = new Set(['code-restatement', 'mechanically-enforceable', 'judgment', 'needs-review'])
const relativePath = path => typeof path === 'string' && !path.includes('\\') && !/[\0\r\n]/.test(path)
  && path.split('/').every(part => part && part !== '.' && part !== '..')

export function mergeReviewClaims(claims) {
  const result = new Map()
  for (const claim of claims) {
    const key = `${claim.startLine}:${claim.endLine}:${claim.category}`
    const prior = result.get(key)
    if (prior && prior.basis !== claim.basis) throw new Error(`conflicting claim review: ${key}`)
    result.set(key, claim)
  }
  return [...result.values()].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine ||
    (a.category < b.category ? -1 : a.category > b.category ? 1 : 0))
}

export function parseReviewDocuments(documents) {
  const result = new Map()
  for (const { path: source, text } of documents) {
    const invalid = () => new Error(`invalid claim review manifest: ${source}`)
    let data
    try { data = JSON.parse(text) } catch { throw invalid() }
    if (!data || !Array.isArray(data.files)) throw invalid()
    for (const file of data.files) {
      if (!file || !relativePath(file.path) || typeof file.blob !== 'string' ||
        !/^[0-9a-f]{40}$/.test(file.blob) || !Array.isArray(file.claims)) throw invalid()
      const key = `${file.path}\0${file.blob}`
      const claims = file.claims.map(claim => {
        if (!Array.isArray(claim) || claim.length !== 4) throw invalid()
        const [startLine, endLine, category, basis] = claim
        if (!Number.isSafeInteger(startLine) || !Number.isSafeInteger(endLine) || startLine < 1 || endLine < startLine ||
          !categories.has(category) || typeof basis !== 'string' || !basis.trim()) throw invalid()
        // Unresolved annotations do not certify anything: they remain in the inferred output.
        return { startLine, endLine, category, basis: basis.trim(), status: category === 'needs-review' ? 'unresolved' : 'reviewed' }
      })
      result.set(key, mergeReviewClaims([...(result.get(key) ?? []), ...claims]))
    }
  }
  return result
}

export function overlayReviewClaims(candidates, annotations, lineCount) {
  const reviewed = mergeReviewClaims(annotations)
  if (reviewed.some(range => range.endLine > lineCount)) throw new Error('claim review extends past matching blob')
  const coverage = reviewed // explicit unresolved ranges remain unresolved instead of being duplicated
  const remainder = []
  for (const candidate of candidates) {
    let start = candidate.startLine
    for (const interval of coverage) {
      if (interval.endLine < start) continue
      if (interval.startLine > candidate.endLine) break
      if (start < interval.startLine) {
        remainder.push({ ...candidate, startLine: start, endLine: interval.startLine - 1,
          category: 'needs-review', basis: 'unchecked remainder of a partially reviewed range' })
      }
      start = interval.endLine + 1
      if (start > candidate.endLine) break
    }
    if (start <= candidate.endLine) remainder.push(start === candidate.startLine ? candidate : {
      ...candidate, startLine: start, category: 'needs-review', basis: 'unchecked remainder of a partially reviewed range',
    })
  }
  return [...reviewed, ...remainder].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine)
}
