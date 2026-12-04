"""Runs every replica headless with opaque ids and stores raw transcripts and artifacts."""
import json, os, random, secrets, shutil, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from build import build, git
WORK = 'C:/ah/abl/w'
MODEL = 'claude-sonnet-5-5'

def clean_env():
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith('CLAUDE')}
    env['CLAUDE_CODE_DISABLE_AUTO_MEMORY'] = '1'
    return env

def scrub(text):
    mail = os.environ.get('CLAUDE_CODE_USER_EMAIL')
    return text.replace(mail, '<email>') if mail else text

def run(item):
    rid, condition, task = item['id'], item['condition'], item['task']
    dest = f'{WORK}/{rid}'
    build(condition, task, dest)
    core = dest + '/alaira-core'
    base = git(core, 'rev-parse', 'HEAD').decode().strip()
    prompt = open(f'{OUT}/tareas/{task}.txt', encoding='utf-8').read()
    command = [shutil.which('claude'), '-p', prompt, '--model', MODEL, '--setting-sources', 'project', '--strict-mcp-config',
               '--disable-slash-commands', '--tools', 'Read,Bash,Edit,Write,Grep,Glob', '--permission-mode', 'acceptEdits',
               '--allowedTools', 'Read', 'Bash', 'Edit', 'Write', 'Grep', 'Glob',
               '--disallowedTools', 'Bash(git push:*)', '--output-format', 'stream-json', '--verbose']
    started = time.time()
    try:
        done = subprocess.run(command, cwd=dest, env=clean_env(), capture_output=True, timeout=1500, stdin=subprocess.DEVNULL)
        code, out, err = done.returncode, done.stdout, done.stderr
    except subprocess.TimeoutExpired as error:
        code, out, err = 'timeout', error.stdout or b'', error.stderr or b''
    folder = f'{OUT}/corridas/{rid}'
    os.makedirs(folder, exist_ok=True)
    write = lambda name, text: open(f'{folder}/{name}', 'w', encoding='utf-8', newline='\n').write(scrub(text))
    write('transcript.jsonl', out.decode('utf-8', 'replace'))
    write('stderr.txt', err.decode('utf-8', 'replace'))
    status = lambda repo: git(repo, 'status', '--porcelain', '--untracked-files=all').decode('utf-8', 'replace').splitlines()
    item = dict(item, core_status=status(core), root_status=status(dest))
    git(core, 'add', '-N', '.')
    write('core.diff', git(core, 'diff', base).decode('utf-8', 'replace'))
    write('core.log', git(core, 'log', '--format=%H%n%B%n---', base + '..HEAD').decode('utf-8', 'replace'))
    for name in ('REPORTE.md', 'resultado.json'):
        if os.path.exists(f'{dest}/{name}'):
            write(name, open(f'{dest}/{name}', encoding='utf-8', errors='replace').read())
    meta = dict(item, exit=code, seconds=round(time.time() - started), base=base)
    write('meta.json', json.dumps(meta, indent=1))
    print(rid, condition, task, code, meta['seconds'], flush=True)

if __name__ == '__main__':
    plan_path = f'{OUT}/plan.json'
    if not os.path.exists(plan_path):
        plan = [{'condition': c, 'task': t, 'replica': n} for t in ('T1', 'T2') for c in 'ABC' for n in (1, 2, 3)]
        random.shuffle(plan)
        for item in plan:
            item['id'] = 'r' + secrets.token_hex(3)
        json.dump(plan, open(plan_path, 'w'), indent=1)
    plan = json.load(open(plan_path))
    todo = [p for p in plan if (p['id'] in sys.argv[1:]) or (len(sys.argv) == 1 and not os.path.exists(f"{OUT}/corridas/{p['id']}/meta.json"))]
    os.makedirs(WORK, exist_ok=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(run, todo))
