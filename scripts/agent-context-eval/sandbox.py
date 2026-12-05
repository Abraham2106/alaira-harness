#!/usr/bin/python3
import ctypes, json, os, pathlib, re, select, struct, subprocess, sys
lab=pathlib.Path(__file__).resolve().parent
tag, command = sys.argv[1:]
if re.fullmatch(r'[0-9a-f]{10}', tag) is None: raise SystemExit('unknown case')
root=lab/'cases'/tag
if not (root/'.git/HEAD').is_file(): raise SystemExit('unknown case')
out=lab/'logs'/f'{tag}.jsonl'
libc=ctypes.CDLL(None, use_errno=True)
fd=libc.inotify_init1(os.O_NONBLOCK | os.O_CLOEXEC)
if fd<0: raise OSError(ctypes.get_errno(),'inotify_init1')
watch={}
for directory, dirs, files in os.walk(root):
    dirs[:] = [d for d in dirs if d!='.git']
    wd=libc.inotify_add_watch(fd,os.fsencode(directory),0x20)
    if wd<0: raise OSError(ctypes.get_errno(),'inotify_add_watch')
    watch[wd]=pathlib.Path(directory).relative_to(root)
opened=set(); lost=False
toolchain=json.loads((lab/'toolchain.json').read_text())
base=['/usr/bin/unshare','--user','--map-root-user','--net','--','/usr/bin/bwrap',
      '--ro-bind','/usr','/usr','--symlink','usr/bin','/bin','--symlink','usr/lib','/lib',
      '--symlink','usr/lib64','/lib64','--dev','/dev','--proc','/proc','--tmpfs','/tmp',
      '--ro-bind',toolchain['node'],'/opt/eval/bin/node',
      '--ro-bind',toolchain['typescript'],'/opt/eval/typescript',
      '--ro-bind',toolchain['nodeTypes'],'/opt/eval/types/node',
      '--ro-bind',toolchain['undiciTypes'],'/opt/eval/node_modules/undici-types',
      '--bind',str(root),'/work','--chdir','/work','--setenv','HOME','/tmp',
      '--setenv','PATH','/opt/eval/bin:/usr/bin:/bin','--setenv','GIT_CONFIG_NOSYSTEM','1',
      '/bin/bash','--noprofile','--norc','-c',command]
proc=subprocess.Popen(base, env={'PATH':'/usr/bin:/bin'})
while True:
    ready,_,_=select.select([fd],[],[],0.05)
    if ready:
        while True:
            try: b=os.read(fd,65536)
            except BlockingIOError: break
            index=0
            while index<len(b):
                wd,mask,cookie,n=struct.unpack_from('iIII',b,index);index+=16
                name=os.fsdecode(b[index:index+n].split(b'\0',1)[0]);index+=n
                if mask & 0x4000: lost=True
                if not name or wd not in watch or mask & 0x40000000: continue
                if re.search(r'\.(md|mdx|mdc|rst|adoc|txt)$',name,re.I) or name in ('.cursorrules','.windsurfrules'):
                    opened.add(str(watch[wd]/name))
    if proc.poll() is not None and not ready: break
with out.open('a') as f:
    f.write(json.dumps({'command':command,'exit':proc.returncode,'filesOpened':sorted(opened),'lost':lost},ensure_ascii=False)+'\n')
sys.exit(proc.returncode)
