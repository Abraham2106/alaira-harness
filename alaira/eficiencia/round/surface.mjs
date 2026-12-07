const texts = (request, kind) => request.user.filter(m => m.kind === kind).map(m => m.text)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const entries = /^- \x60([a-z0-9][a-z0-9-]*)\x60: .+$/

export function retainNonRepoSkills(message, fromRepo) {
  const lines = message.split('\n')
  const start = lines.indexOf('<available_skills>'), end = lines.indexOf('</available_skills>')
  if (start < 0 || end <= start || lines.lastIndexOf('<available_skills>') !== start ||
      lines.lastIndexOf('</available_skills>') !== end) return null
  const ids = new Set(), retained = []
  for (const line of lines.slice(start + 1, end)) {
    const id = entries.exec(line)?.[1]
    if (!id || ids.has(id)) return null
    ids.add(id)
    if (!fromRepo(id)) retained.push(line)
  }
  return [...lines.slice(0, start + 1), ...retained, ...lines.slice(end)].join('\n')
}

export function candidateSurfaceChecks(change, base, candidate, fromRepo) {
  const baseSkills = texts(base,'skill-catalog'), candidateSkills = texts(candidate,'skill-catalog')
  const baseInstructions = texts(base,'inherited-instructions'), candidateInstructions = texts(candidate,'inherited-instructions')
  if (change.contextBoundary === true) {
    const residual = baseSkills.map(text => retainNonRepoSkills(text, fromRepo))
    return { toolSchemasExpected: base.toolsDigest === candidate.toolsDigest,
      inheritedInstructionsExpected: baseInstructions.length > 0 && candidateInstructions.length === 0,
      residualCatalogExpected: residual.every(x => x !== null) && same(residual, candidateSkills) }
  }
  if (change.systemPrompt === 'minimal') {
    // Only the system prompt may change: tools, inherited instructions and the skill catalog stay identical.
    return { toolSchemasExpected: base.toolsDigest === candidate.toolsDigest, inheritedInstructionsExpected: same(baseInstructions,candidateInstructions),
      residualCatalogExpected: same(baseSkills,candidateSkills) }
  }
  const allowed = new Set(change.tools ?? [])
  return { toolSchemasExpected: allowed.size > 0 && same([...allowed].sort(), candidate.toolNames) &&
      same(base.toolSchemas.filter(schema => allowed.has(schema.name)), candidate.toolSchemas),
    inheritedInstructionsExpected: same(baseInstructions,candidateInstructions),
    residualCatalogExpected: same(baseSkills,candidateSkills) }
}
