/** One bounded queue for independent evaluator processes. Lower priority number runs first. */
export function createSlots(limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 3) throw new Error('Expected one to three isolated SDK slots')
  const pending = []
  let running = 0
  let peak = 0
  let sequence = 0
  const pump = () => {
    while (running < limit && pending.length) {
      const job = pending.shift()
      running++
      peak = Math.max(peak, running)
      void Promise.resolve().then(job.thunk).then(job.resolve,job.reject).finally(() => {
        running--
        pump()
      })
    }
  }
  return {
    run(thunk, priority = 0) {
      return new Promise((resolve,reject)=>{
        pending.push({thunk,priority,sequence:sequence++,resolve,reject})
        pending.sort((a,b)=>a.priority-b.priority||a.sequence-b.sequence)
        pump()
      })
    },
    peak: () => peak,
  }
}
