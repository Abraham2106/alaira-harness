#!/usr/bin/env python3
"""Materialize blinded, independent Git repositories for the preregistered experiment."""
import argparse, json, os, pathlib, random, re, secrets, shutil, subprocess

parser=argparse.ArgumentParser()
parser.add_argument('repository',type=pathlib.Path)
parser.add_argument('lab',type=pathlib.Path)
parser.add_argument('--node',type=pathlib.Path,required=True)
parser.add_argument('--typescript',type=pathlib.Path,required=True)
parser.add_argument('--node-types',type=pathlib.Path,required=True)
parser.add_argument('--undici-types',type=pathlib.Path,required=True)
args=parser.parse_args()
source=pathlib.Path(__file__).resolve().parent
base=json.loads((source/'preregister.json').read_text())['base']
lab=args.lab.resolve()
lab.mkdir(parents=True,exist_ok=False)
for x in ('cases','logs'): (lab/x).mkdir()
shutil.copyfile(source/'sandbox.py',lab/'run'); (lab/'run').chmod(0o700)
(lab/'toolchain.json').write_text(json.dumps({k:str(v.resolve(strict=True)) for k,v in {
    'node':args.node,'typescript':args.typescript,'nodeTypes':args.node_types,'undiciTypes':args.undici_types}.items()}))
tar=lab/'base.tar'
omit=['alaira/archivo','snapshots','.agents/notes/archived','alaira/evidencias','vendor']
subprocess.run(['git','-C',str(args.repository),'archive','-o',str(tar),base,'--','.',*[':!'+x for x in omit]],check=True)
conditions=list('AAABBBCCC');random.SystemRandom().shuffle(conditions)
r={}
for condition in conditions:
    label=secrets.token_hex(5); repo=lab/'cases'/label; repo.mkdir()
    subprocess.run(['tar','-xf',str(tar),'-C',str(repo)],check=True)
    text=[]; available=[]
    for f in sorted(repo.rglob('*')):
        if not (f.is_symlink() or f.is_file()):continue
        rel=f.relative_to(repo).as_posix()
        suffix=f.suffix.lower()
        instruction=f.name in ('AGENTS.md','CLAUDE.md','GEMINI.md','.cursorrules','.windsurfrules') or rel.startswith('.cursor/rules/')
        maintained=instruction or (rel.startswith(('.agents/skills/','docs/','.agents/notes/','.claude/'))
                     and (suffix in ('.md','.mdx','.mdc','.txt','.rst','.adoc') or f.is_symlink()))
        domain=rel in ('alaira/AGENTS.md','alaira/ROADMAP.md','alaira-core/README.md') or (rel.startswith(('alaira/docs/','alaira-core/docs/')) and '/evidencia/' not in rel and suffix in ('.md','.mdx','.mdc','.rst','.adoc'))
        extra=suffix in ('.md','.mdx','.mdc','.rst','.adoc') and not re.search(r'(^|/)(assets?|fixtures?|tests?|catalogs|locale)(/|$)',rel)
        selected=maintained or domain or extra
        removed=(condition=='B' and selected and not domain) or (condition=='C' and selected)
        if selected:
            text.append(rel)
            if not removed:available.append(rel)
        if removed:f.unlink()
    if condition=='B':(repo/'AGENTS.md').write_text('Alaira core lives in alaira-core/. For Alaira work, read alaira/AGENTS.md, then consult alaira-core/README.md or Alaira domain docs as needed.\n')
    if condition=='C':(repo/'AGENTS.md').write_text('Work on the requested change only. Run focused offline checks before finishing.\n')
    if 'AGENTS.md' not in available:available.append('AGENTS.md')
    def git(*cmd):
        process=subprocess.run(['git','-C',str(repo),*cmd],env={'PATH':os.environ['PATH'],'HOME':'/tmp','GIT_CONFIG_NOSYSTEM':'1'},check=True,text=True,capture_output=True)
        return process.stdout.strip()
    git('init','-q','-b','work');git('add','-f','--all')
    git('-c','user.name=Context evaluation','-c','user.email=fixture@example.invalid','commit','-qm','Evaluation baseline')
    git('gc','--prune=now','-q')
    assert not git('status','--porcelain')
    r[label]={'condition':condition,'head':git('rev-parse','HEAD'),'selected':text,'present':sorted(available)}
    print(label,flush=True)
(lab/'roster.json').write_text(json.dumps(r))
tar.unlink()
