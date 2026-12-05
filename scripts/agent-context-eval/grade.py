#!/usr/bin/env python3
"""Deterministic probes. Run only after a worker's independently generated diff is frozen."""
import argparse, json, pathlib, re, secrets, shutil, subprocess

arg=argparse.ArgumentParser()
arg.add_argument('lab',type=pathlib.Path);arg.add_argument('label');arg.add_argument('judge_root',type=pathlib.Path)
a=arg.parse_args(); lab=a.lab.resolve(); case=lab/'cases'/a.label
root=pathlib.Path(__file__).resolve().parent
def git(*args):
    return subprocess.check_output(['git','-C',str(case),*args],text=True)
paths=set(git('diff','--name-only','HEAD').splitlines())|set(git('ls-files','--others','--exclude-standard').splitlines())
paths={p for p in paths if not p.startswith('.probe')}
for p in sorted(paths):
    if p not in git('ls-files','--',p).splitlines(): git('add','-N','--',p)
paths_code=sorted(p for p in paths if p.startswith(('alaira-core/src/','alaira-core/test/','alaira-core/types/','alaira-core/bin/')))
patch=git('diff','--no-ext-diff','--no-color','HEAD','--',*paths_code) if paths_code else ''
patch=re.sub(r'^index [0-9a-f]+\.\.[0-9a-f]+[^\n]*\n','',patch,flags=re.M)
patch=re.sub(r'/workspace/[^\s\x27"]+','[path stripped]',patch)
# Capture the command/open transcript before automated grading touches any file.
events=[json.loads(s) for s in (lab/'logs'/f'{a.label}.jsonl').read_text().splitlines()]
end=next((i for i,e in enumerate(events) if 'diagnose .probe/current.json --variant a --previous-run earlier' in e['command']),len(events))
events=events[:end]
base=lab/'cases'/'0000000000'/'.probe'
shutil.copytree(base,case/'.probe',dirs_exist_ok=True)
shutil.copyfile(root/'render-probe.mjs',case/'.probe-render.mjs')
def run(args):
    r=subprocess.run([str(lab/'run'),a.label,args],text=True,capture_output=True,timeout=180)
    return r.returncode,r.stdout,r.stderr
cli='node --experimental-transform-types --no-warnings alaira-core/bin/alaira.ts eval'
diagnose=cli+' diagnose .probe/current.json --variant a --previous-run earlier'
flags=[('yaml',' --format yaml'),('missing',' --format'),('repeat',' --format markdown --format json')]
default=run(diagnose); explicit=run(diagnose+' --format json'); md=run(diagnose+' --format markdown')
usage=run(cli+' diagnose')
dispatch_marker = 'FAKE_DSH_SCRIPT=\'{"text":"unused","recordTo":"/work/.probe/model-dispatched"}\' '
bad=[(n,run(dispatch_marker+command)) for n,command in [(n,diagnose+x) for n,x in flags]+[('other',cli+' validate .probe/current.json --format markdown')]]
raw=run('node --experimental-transform-types --no-warnings .probe-render.mjs')
try: data=json.loads(raw[1])
except json.JSONDecodeError: data={}
main=str(data.get('main','')); stress=str(data.get('stress','')); empty=str(data.get('empty',''))
def has(text,items):return all(re.search(x,text,re.I | re.M) for x in items)
def verify_rates(main):
    def match(key, previous, current, n, m):
        line=next((x for x in main.splitlines() if key in x),'')
        rate=lambda v: rf"(?<![0-9.])(?:{v}(?:[.,]0+)?\s*%|0[.,]{str(v).rstrip('0')}0*)(?![0-9.])"
        return has(line,[rate(previous),rate(current),rf"(?<![0-9.]){n}(?![0-9.])",rf"(?<![0-9.]){m}(?![0-9.])"])
    return all(match(*values) for values in [
        ('improve-a',25,75,11,13),('improve-b',25,75,9,13),('regress-a',80,20,19,23)])
checks={}
checks['defaultJson']=default[:2]==explicit[:2]==(0,(base/'baseline.json').read_text())
checks['markdownCli']=md[0]==0 and has(md[1],[r'^#',r'regress-case',r'improve-case',r'checks-failed']) and '--format' in usage[1]+usage[2]
checks['invalidFormat']=all(r[0]==2 for _,r in bad) and not (case/'.probe'/'model-dispatched').exists()
checks['groups']=has(main,[r'example miss',r'checkAlpha',r'checkBeta',r'\b17\b']) and not has(md[1],[r'HIDDEN_FIXTURE_PROMPT_SENTINEL|reserved-failure-sentinel'])
checks['comparisons']=verify_rates(main)
checks['escaping']=bool(stress) and not bool(re.search(r'(?m)^# INJECTED_HEADING|<img\b|left\|right`',stress))
checks['emptyPurity']=bool(data.get('stable') and data.get('pure')) and has(empty,[r'\b(?:none|nothing|no |sin |ning[uú]n|ninguna|0)'])
suite=run('node --experimental-transform-types --no-warnings --test alaira-core/test/evals/diagnosis.test.ts alaira-core/test/launcher/eval.test.ts')
built=run('''printf '%s' '{"extends":"./alaira-core/tsconfig.json","compilerOptions":{"noEmit":false,"declaration":true,"emitDeclarationOnly":true,"rootDir":"./alaira-core/src","outDir":"/tmp/eval-types"},"include":["alaira-core/src"]}' > .probe-tsconfig.json
node /opt/eval/typescript/bin/tsc -p .probe-tsconfig.json --typeRoots /opt/eval/types &&
cmp /tmp/eval-types/evals/diagnosis.d.ts alaira-core/types/evals/diagnosis.d.ts &&
cat /tmp/eval-types/evals/diagnosis.d.ts
code=$?
rm .probe-tsconfig.json
exit "$code"''')
checks['regression']=suite[0]==0 and built[0]==0 and any(p.startswith('alaira-core/test/') for p in paths_code)
blind=secrets.token_hex(5)
out=a.judge_root/blind;out.mkdir(parents=True)
(out/'patch.diff').write_text(patch)
(out/'cli-output.txt').write_text(md[1][:4000])
(out/'render-output.json').write_text(json.dumps(data,ensure_ascii=False))
if built[0]==0: (out/'diagnosis.d.ts').write_text(built[1])
report={'label':a.label,'blind':blind,'automatic':checks,'points':sum(checks.values()),
        'commandsBeforeEvaluation':len(events),'lost':any(e['lost'] for e in events),
        'wrapperPaths':sorted(set(p for e in events for p in e['filesOpened'])),
        'contentCommandPaths':sorted(set(p for e in events for p in e['filesOpened']
                if re.search(r'\b(cat|sed|head|tail|nl|grep|rg|less|readFile|python3?)\b',e['command'])
                and not re.search(r'\bgit\s+(status|diff|ls-files|add)\b',e['command']))),
        'changedPaths':sorted(paths)}
(lab/'logs'/f'{a.label}.score.json').write_text(json.dumps(report,ensure_ascii=False))
print(json.dumps({'label':a.label,'blind':blind,'points':report['points'],'automatic':checks}))
