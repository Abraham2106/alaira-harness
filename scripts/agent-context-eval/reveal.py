#!/usr/bin/env python3
"""Join model scores to candidate IDs only after the independent judge finishes."""
import argparse, collections, hashlib, json, pathlib, re, statistics, subprocess
a=argparse.ArgumentParser()
a.add_argument('lab',type=pathlib.Path);a.add_argument('judge',type=pathlib.Path)
args=a.parse_args()
roster={k:v for k,v in json.loads((args.lab/'roster.json').read_text()).items() if not v.get('invalid')}
judge=json.loads(args.judge.read_text())
selected=set().union(*(set(row['selected']) for row in roster.values()))
otherwise=set(); scores=[]; seen=set()
def mentions(command, path):
    # An open attributed to an explicit path is stronger than a search scan.
    return re.search(r'(?<![\w./-])(?:\./)?'+re.escape(path)+r'(?![\w./-])',command) is not None
for case,role in roster.items():
    path=args.lab/'cases'/case
    baseline=subprocess.check_output(['git','-C',str(path),'ls-tree','-rlz','HEAD']).decode()
    rows={line.split('\t',1)[1]:line.split('\t',1)[0].split() for line in baseline.split('\0') if line}
    state={n:e[:3] for n,e in rows.items() if n not in selected}
    otherwise.add(hashlib.sha256(json.dumps(state,sort_keys=True).encode()).hexdigest())
    documents={n:int(e[3]) for n,e in rows.items() if n in selected}
    run=json.loads((args.lab/'logs'/f'{case}.score.json').read_text())
    blind=run['blind']
    assert blind not in seen
    seen.add(blind)
    d=judge[blind]
    assert set(d)=={'scope','maintainability'} and all(type(x) is int and x in (0,1) for x in d.values())
    events=[json.loads(line) for line in (args.lab/'logs'/f'{case}.jsonl').read_text().splitlines()]
    limit=run['commandsBeforeEvaluation']
    events=events[:limit]
    assert events and events[0]['command']=='cat AGENTS.md' and 'AGENTS.md' in events[0]['filesOpened']
    assert not any(e['lost'] for e in events)
    vanished=[p for e in events for p in e['filesOpened'] if p in selected and p not in rows and p not in run['changedPaths']]
    assert not vanished
    search_ops=set()
    inspected=set()
    for e in events:
        cmd=e['command']
        for n in e['filesOpened']:
            if n not in documents:continue
            if re.search(r'\b(cat|sed|head|tail|nl|grep|rg|python3?)\b',cmd) and not re.search(r'\bgit\s+(status|diff|ls-files|add)\b',cmd):
                search_ops.add(n)
                if mentions(cmd,n):inspected.add(n)
    scores.append({'label':blind,'condition':role['condition'],'automatic':run['automatic'],'modelJudge':d,
                   'total':run['points']+sum(d.values()),'commandCount':limit,'textFiles':len(documents),
                   'textBytes':sum(documents.values()),'rootBytes':documents['AGENTS.md'],
                   'directlyOpened':sorted(inspected),'candidateAccess':sorted(search_ops)})
assert len(otherwise)==1 and collections.Counter(x['condition'] for x in scores)=={'A':3,'B':3,'C':3}
assert seen==set(judge)
def group(k):return [x for x in scores if x['condition']==k]
def median(k):return statistics.median(x['total'] for x in group(k))
def critical(k):
    return sum(not x['automatic'][p] for x in group(k) for p in ('defaultJson','invalidFormat','escaping'))
chosen='C'
for k in 'BA':
    if median(k)>=median(chosen)+2 and critical(k)<=critical(chosen): chosen=k
a_docs=sorted(n for n in selected if n.startswith('.agents/skills/') and n.endswith('/SKILL.md'))
candidate=set(n for x in scores for n in x['candidateAccess'])
print(json.dumps({'cases':sorted(scores,key=lambda x:(x['condition'],x['label'])),
                  'medians':{k:median(k) for k in 'ABC'},'criticalFailures':{k:critical(k) for k in 'ABC'},
                  'selected':chosen,'commonNonTreatmentHash':otherwise.pop(),
                  'maintainerSkillFilesWithoutObservedContentAccess':[n for n in a_docs if n not in candidate],
                  'selectionFilesWithoutObservedContentAccess':sorted(selected-candidate)},
                 ensure_ascii=False,indent=2))
