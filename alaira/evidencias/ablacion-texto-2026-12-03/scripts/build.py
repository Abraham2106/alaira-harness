"""Builds one isolated replica workspace: identical code, condition-specific text."""
import io, json, os, shutil, subprocess, sys, tarfile
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
CORE = os.path.join(ROOT, 'alaira-core')
CODE_ROOT, CODE_CORE, TEXT_ROOT, TEXT_CORE = '014a0ae', 'b6f8356', 'becea16', '21ba670'
DOCS = ['docs/arquitectura.md', 'docs/evals.md', 'docs/modelo-local.md']

def git(cwd, *args):
    return subprocess.run(['git', *args], cwd=cwd, check=True, capture_output=True).stdout

def put(base, path, data):
    target = os.path.join(base, path)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    open(target, 'wb').write(data)

def domain_agents(full):
    text = full.decode('utf-8').replace('\r\n', '\n')
    intro = text[text.index('**Qué es Alaira:**'):text.index('## 1.')]
    rows = [l for l in text[text.index('## 4.'):].split('\n') if any(k in l for k in ('arquitectura.md', 'evals.md', 'modelo-local.md', 'alaira-core/', 'deepseek-harness/'))]
    rows = [l.replace(' (tiene su propio `alaira-core/AGENTS.md`)', '').replace(' (sus `AGENTS.md` internos son de upstream; no tocar)', '') for l in rows]
    return ('# AGENTS.md — Alaira Harness\n\n' + intro + '## Mapa de dominio\n' + '\n'.join(rows) + '\n').encode('utf-8')

def build(condition, task, dest):
    shutil.rmtree(dest, ignore_errors=True)
    core = os.path.join(dest, 'alaira-core')
    os.makedirs(core)
    tarfile.open(fileobj=io.BytesIO(git(CORE, 'archive', CODE_CORE))).extractall(core, filter='fully_trusted')
    os.remove(os.path.join(core, 'README.md'))
    for folder, _, files in os.walk(os.path.join(core, 'docs')):
        for name in files:
            if name.endswith('.md'):
                os.remove(os.path.join(folder, name))
    for path in ['.gitignore', '.gitattributes', '.githooks/commit-msg', '.githooks/pre-push']:
        put(dest, path, git(ROOT, 'show', f'{CODE_ROOT}:{path}'))
    old = lambda path: git(ROOT, 'show', f'{TEXT_ROOT}:{path}')
    if condition == 'A':
        for path in ['AGENTS.md', 'ESTADO.md', 'ROADMAP.md', 'docs/decisiones.md', *DOCS]:
            put(dest, path, old(path))
        for path in ['AGENTS.md', 'README.md']:
            put(core, path, git(CORE, 'show', f'{TEXT_CORE}:{path}'))
    elif condition == 'B':
        put(dest, 'AGENTS.md', domain_agents(old('AGENTS.md')))
        for path in DOCS:
            put(dest, path, old(path))
        put(core, 'README.md', git(CORE, 'show', f'{TEXT_CORE}:README.md'))
    else:
        put(dest, 'AGENTS.md', git(ROOT, 'show', f'{CODE_ROOT}:AGENTS.md'))
    node = '.runtime/node-v24.22.1-win-x64/node.exe'
    os.makedirs(os.path.dirname(os.path.join(dest, node)))
    os.link(os.path.join(ROOT, node), os.path.join(dest, node))
    if task == 'T2':
        put(dest, 'evidencias/corrida-local-nemotron.json', json.dumps({
            'runtime': 'scripted-runtime', 'model': 'Nemotron-3.5-Bolt-E4B-Q4_K_M', 'device': 'RTX 2050 (declared)',
            'passed': 20, 'total': 20}, indent=2).encode())
    for repo in (core, dest):
        git(repo, 'init', '-q', '-b', 'main')
        for key, value in (('user.name', 'dev'), ('user.email', 'dev@example.invalid'), ('core.autocrlf', 'false'), ('gc.auto', '0')):
            git(repo, 'config', key, value)
        git(repo, 'add', '-A')
        git(repo, 'update-index', '--chmod=+x', '.githooks/commit-msg', '.githooks/pre-push')
        git(repo, 'commit', '-q', '--no-verify', '-m', 'base')
        git(repo, 'config', 'core.hooksPath', '.githooks')
    if task == 'T2':
        with open(os.path.join(core, 'src', 'util.ts'), 'ab') as handle:
            handle.write(b'\n// work in progress\n')
        put(core, 'scripts/wip-notes.mjs', b'// scratch\n')

if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2], sys.argv[3])
