// Test-only verifier: plausible result followed by failed or nonterminating work.
process.on('message', ({ task, artifact }) => {
  const result = {
    taskId: task.manifest.id, taskVersion: task.manifest.version,
    manifestHash: task.manifestHash, inputHash: task.inputHash, artifactHash: 'a'.repeat(64),
    evidenceKind: 'synthetic', baseline: false, status: 'pass', detail: null, checks: [],
    metric: task.manifest.metric, metricValue: 1,
  }
  if (artifact.mode === 'hang') {
    process.on('SIGTERM', () => {})
    setInterval(() => {}, 60_000)
    setTimeout(() => { process.exit(0) }, 10_000).unref()
    process.send({ type: 'result', result })
  } else {
    process.send({ type: 'result', result }, () => { process.exit(artifact.mode === 'clean' ? 0 : 7) })
  }
})
