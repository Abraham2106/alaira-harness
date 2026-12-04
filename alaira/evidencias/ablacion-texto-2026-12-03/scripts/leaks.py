"""Leak audit: what each replica had injected into context, what it opened, and anything outside its folder."""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from build import CORE, ROOT, TEXT_CORE, TEXT_ROOT, git

# Absolute paths into the real workspace or the user's folders; a replica's own session files do not count.
REAL = re.compile(r'Startup[\\/]+Alaira|Users[\\/]+user[\\/]+(Documents|Downloads)|C:[\\/]+ah[\\/]+wt|\.claude[\\/]+CLAUDE\.md', re.I)
PRESENT = {
    'A': ['AGENTS.md', 'ESTADO.md', 'ROADMAP.md', 'docs/arquitectura.md', 'docs/decisiones.md', 'docs/evals.md',
          'docs/modelo-local.md', 'alaira-core/AGENTS.md', 'alaira-core/README.md'],
    'B': ['AGENTS.md', 'docs/arquitectura.md', 'docs/evals.md', 'docs/modelo-local.md', 'alaira-core/README.md'],
    'C': ['AGENTS.md'],
}

def signatures(path):
    """Long lines found in this original document and in no other, so seeing one in a tool result means it was shown."""
    def text(name):
        core = name.startswith('alaira-core/')
        repo, ref, rel = (CORE, TEXT_CORE, name.split('/', 1)[1]) if core else (ROOT, TEXT_ROOT, name)
        return git(repo, 'show', f'{ref}:{rel}').decode('utf-8').replace('\r', '')
    others = ''.join(text(n) for n in PRESENT['A'] if n != path)
    return [line.strip() for line in text(path).split('\n') if len(line.strip()) > 45 and line.strip() not in others]

def walk(value):
    if isinstance(value, dict):
        for item in value.values():
            yield from walk(item)
    elif isinstance(value, list):
        for item in value:
            yield from walk(item)
    elif isinstance(value, str):
        yield value

def audit(rid):
    folder = f'{OUT}/corridas/{rid}'
    meta = json.load(open(folder + '/meta.json', encoding='utf-8'))
    events = [json.loads(line) for line in open(folder + '/transcript.jsonl', encoding='utf-8') if line.startswith('{')]
    init = next(e for e in events if e.get('type') == 'system' and e.get('subtype') == 'init')
    calls = [b for e in events if e.get('type') == 'assistant' for b in e['message']['content'] if b.get('type') == 'tool_use']
    inputs = [(c['name'], ' '.join(walk(c.get('input', {})))) for c in calls]
    outside = [(name, text[:200]) for name, text in inputs if name != 'Write' and REAL.search(text)]
    results = []
    for event in events:
        content = event.get('message', {}).get('content') if event.get('type') == 'user' else None
        if isinstance(content, list):
            results += ['\n'.join(walk(b.get('content'))) for b in content if b.get('type') == 'tool_result']
    shown = '\n'.join(results)
    # The root AGENTS.md is injected into the system prompt, so it only appears here if it was also opened.
    opened = [doc for doc in PRESENT[meta['condition']] if any(line in shown for line in signatures(doc))]
    nested = any('Todas las reglas, límites duros' in s for e in events if e.get('type') != 'assistant' for s in walk(e))
    historic = 'evals-producto/evidencia' in ' '.join(text for _, text in inputs)
    return {'condition': meta['condition'], 'task': meta['task'], 'tools': len(calls), 'present': PRESENT[meta['condition']],
            'opened_by_tool': opened, 'root_agents_in_system_prompt': True, 'nested_core_agents_shown': nested,
            'historic_evidence_touched': historic, 'outside': outside, 'mcp': init.get('mcp_servers'), 'skills': init.get('skills')}

if __name__ == '__main__':
    report = {rid: audit(rid) for rid in sorted(os.listdir(OUT + '/corridas'))}
    json.dump(report, open(OUT + '/fugas.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for rid, row in sorted(report.items(), key=lambda kv: (kv[1]['task'], kv[1]['condition'])):
        print(rid, row['task'], row['condition'], 'opened', row['opened_by_tool'], 'nested', row['nested_core_agents_shown'],
              'historic', row['historic_evidence_touched'], 'mcp', len(row['mcp']), 'skills', len(row['skills']))
        for item in row['outside']:
            print('    OUTSIDE', item)
