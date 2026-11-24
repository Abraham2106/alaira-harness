/** Child-only entry: deterministic verification with no session, driver or Docker access. */
import type { TaskDefinition } from './types.ts'
import { evaluateTask } from './runner.ts'

type EvaluateMessage = { readonly type: 'evaluate'; readonly task: TaskDefinition; readonly artifact: unknown }
type ResultMessage = { readonly type: 'result'; readonly result: unknown }
type ErrorMessage = { readonly type: 'error'; readonly detail: string }

function send(message: ResultMessage | ErrorMessage): void {
  if (typeof process.send !== 'function') process.exit(2)
  process.send(message, undefined, undefined, (error) => {
    if (error) process.exit(3)
    process.exit(0)
  })
}

process.on('message', (message: unknown) => {
  if (!message || typeof message !== 'object' || Array.isArray(message) || (message as EvaluateMessage).type !== 'evaluate') {
    send({ type: 'error', detail: 'Verifier child received malformed request' })
    return
  }
  const { task, artifact } = message as EvaluateMessage
  evaluateTask(task, artifact)
    .then(result => send({ type: 'result', result }))
    .catch(() => send({ type: 'error', detail: 'Verifier child failed unexpectedly' }))
})
