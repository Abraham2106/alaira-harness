/** Real native cases opt in explicitly; absent Docker never counts as an isolation pass. */
import { expect, it } from '../harness.ts'
import { DockerEvaluationRunner } from '../../src/tasks/isolation.ts'

const executable=process.env.ALAIRA_EVAL_DOCKER
const image=process.env.ALAIRA_EVAL_IMAGE
const native=it.skipIf(!executable||!image)
const runner=()=>new DockerEvaluationRunner({ executable:executable!,image:image! })

it('rejects mutable tags, relative executables and oversized candidate input before execution',async()=>{
  expect(()=>new DockerEvaluationRunner({ executable:'docker',image:'alpine:latest' })).toThrow('immutable')
  const path=process.platform==='win32'?'C:/missing/docker.exe':'/missing/docker'
  const host=new DockerEvaluationRunner({ executable:path,image:'sha256:'+'0'.repeat(64) })
  await expect(host.run('x'.repeat(65537))).rejects.toThrow('limits')
  await expect(host.run('',undefined,Infinity)).rejects.toThrow('limits')
  expect((await host.run('exit 0')).status).toBe('unsupported')
})

native('observes real file, network, privilege and process isolation and cleans descendants',async()=>{
  const result=await runner().run(`set -eu
test "$(id -u)" = 65534
test ! -e /var/run/docker.sock
test ! -e /mnt/c/Users
test ! -e /dev/nvidia0
test ! -e /dev/dxg
test "$(awk '/CapEff/{print $2}' /proc/self/status)" = 0000000000000000
grep -Eq 'NoNewPrivs:[[:space:]]+1' /proc/self/status
test "$(cat /sys/fs/cgroup/pids.max)" = 64
test "$(cat /sys/fs/cgroup/memory.max)" = 268435456
test "$(tail -n +2 /proc/net/route | wc -l)" = 0
if touch /outside 2>/dev/null; then exit 21; fi
if wget -T 1 -q -O /tmp/network http://192.0.2.1/ 2>/dev/null; then exit 22; fi
printf isolated > /work/ok
test "$(cat /work/ok)" = isolated
ln -s /mnt/c/Users /work/escape
if ls /work/escape/ 2>/dev/null; then exit 23; fi
if ln /etc/hosts /work/hardlink 2>/dev/null; then exit 24; fi
sleep 60 &
printf ISOLATION_OK
`)
  expect(result).toMatchObject({ status:'completed',stdout:'ISOLATION_OK',exitCode:0,cleanupConfirmed:true })
  expect(result.container).toMatch(/^[a-f0-9]{64}$/)
},30000)

native('deadline kills the owned container range before returning',async()=>{
  const result=await runner().run('sleep 60\n',undefined,150)
  expect(result.status).toBe('failed')
  expect(result.interruption).toBe('deadline')
  expect(result.cleanupConfirmed).toBe(true)
  expect(result.container).toMatch(/^[a-f0-9]{64}$/)
},30000)

native('cancellation confirms cleanup rather than just terminating the Docker client',async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>{controller.abort()},3000)
  try{
    const result=await runner().run('sleep 60\n',controller.signal)
    expect(result).toMatchObject({ status:'cancelled',cleanupConfirmed:true })
    expect(result.container).toMatch(/^[a-f0-9]{64}$/)
  }finally{clearTimeout(timer)}
},30000)

native.each(['x','漢字'])('bounds output even when the candidate floods stdout with %s',async(text)=>{
  const result=await runner().run(`yes '${text}' | head -c 2000000\n`)
  expect(result.status).not.toBe('completed')
  expect(result.interruption).toBe('output-limit')
  expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(1048576)
  expect(result.cleanupConfirmed).toBe(true)
},30000)
