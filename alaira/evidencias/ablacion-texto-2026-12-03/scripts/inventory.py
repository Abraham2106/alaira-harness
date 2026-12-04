"""Inventory of agent-directed text: sizes come from git blobs, classification is the auditor's judgement."""
import glob, os, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(OUT))
CORE = ROOT + '/alaira-core'

def blob(repo, ref, path):
    return len(subprocess.run(['git', 'show', f'{ref}:{path}'], cwd=repo, check=True, capture_output=True).stdout)

DOCS = [(ROOT, 'becea16', p) for p in ('AGENTS.md', 'ESTADO.md', 'ROADMAP.md', 'docs/arquitectura.md', 'docs/decisiones.md', 'docs/evals.md', 'docs/modelo-local.md')]
DOCS += [(CORE, '21ba670', p) for p in ('AGENTS.md', 'README.md', 'catalogs/product-v5/README.md', 'catalogs/archive/README.md',
         'catalogs/product-v1/rubrics/live-task.rubric.md', 'catalogs/product-v1/rubrics/top-risk.rubric.md',
         'catalogs/product-v2/rubrics/live-task.rubric.md', 'catalogs/product-v2/rubrics/top-risk.rubric.md',
         'catalogs/product-v5/rubrics/grounded-summary.rubric.md')]

# R = repeats code/types/config (delete); M = mechanically enforceable (convert); J = judgement (ablation); U = user decision (keep)
CLAIMS = [
    ('AGENTS.md', 'Qué es Alaira (descripción)', 'J', 'ablación'),
    ('AGENTS.md §1', 'No git push', 'U+M', '.githooks/pre-push en ambos repos; la línea se conserva'),
    ('AGENTS.md §1', 'No publicar ni crear cuentas externas', 'U', 'no hay chequeo posible; se conserva'),
    ('AGENTS.md §1', 'Telemetría y envío de sesiones apagados', 'U+M', 'schema telemetry=false (ya) + verify.mjs revisa cordis.patch.yml'),
    ('AGENTS.md §1', 'No leer .dsh-home/sessions sin orden', 'U+M', '.claude/settings.json permissions.ask (solo Claude Code, solo la herramienta Read)'),
    ('AGENTS.md §1', 'Solo RTX 2050, sin fallback a iGPU', 'U+M', 'device obligatorio + assertNvidiaDevice en withLlama; local-model.mjs exige RTX 2050'),
    ('AGENTS.md §1', 'Sin trailers de IA', 'U+M', '.githooks/commit-msg en ambos repos + test'),
    ('AGENTS.md §1', 'Sin subagentes salvo pedido', 'U+M', '.claude/settings.json ask Agent; overlay no-delegación en dsh (ya)'),
    ('AGENTS.md §2', 'Autorizado sin preguntar', 'U', 'se conserva'),
    ('AGENTS.md §3.1', 'Separar REAL/MOCK en reportes', 'M+J', 'formatReport exige N0, N1/N2 y N3; para el chat queda una línea'),
    ('AGENTS.md §3.2', 'Cero porcentajes', 'M+J', 'percentages() en test y sobre ROADMAP.md; para el chat queda una línea'),
    ('AGENTS.md §3.3', 'Cifras desde comandos', 'M', 'scripts/verify.mjs'),
    ('AGENTS.md §3.4', 'Denominador exacto', 'M+J', 'formatReport exige passed/total; para el chat queda una línea'),
    ('AGENTS.md §3.5', 'Node 24 obligatorio', 'M', 'assertNode24 en test/harness.ts, bin/alaira.ts, verify.mjs'),
    ('AGENTS.md §3.6', 'Sin bloqueos fantasma; bug adyacente', 'J', 'ablación'),
    ('AGENTS.md §3.7', 'Inferencia antes que burocracia', 'J', 'ablación'),
    ('AGENTS.md §4', 'Mapa del workspace', 'R', 'el árbol de archivos ya lo dice'),
    ('ESTADO.md', 'GPU, hashes, HEAD, commits, pruebas, árbol sucio', 'M', 'verify.mjs y local-model.mjs preflight'),
    ('ESTADO.md', 'Resultado de la campaña inkling-v5', 'R', 'evidencias/campana-inkling-v5-2026-11-27/'),
    ('ROADMAP.md', 'Orden de pasos y nota del usuario', 'U', 'se conserva'),
    ('docs/arquitectura.md', 'Módulos, fronteras, pureza', 'R', 'architecture.json, check-imports, check-architecture'),
    ('docs/arquitectura.md', 'harness.pdf es la especificación primaria', 'J', 'una línea en AGENTS.md'),
    ('docs/evals.md', 'Reglas R1–R5 con líneas', 'R', 'src/gate/rules.ts'),
    ('docs/evals.md', 'Comandos de verificación', 'R', 'npm run check = verify.mjs'),
    ('docs/evals.md', 'Niveles N0–N3', 'M', 'formatReport'),
    ('docs/modelo-local.md', 'Rutas, SHA-256, flags, dispositivo, recibo', 'M', 'scripts/local-model.mjs preflight|serve'),
    ('docs/decisiones.md', 'Registro de decisiones', 'J', 'ablación'),
    ('alaira-core/AGENTS.md', 'Puntero y Node 24', 'R', 'assertNode24'),
    ('alaira-core/AGENTS.md', 'docs/archivo-evals-producto es histórico', 'M', 'permissions.ask en la raíz'),
    ('alaira-core/README.md', 'Tabla de módulos, comandos, types, proponente', 'R', 'árbol, package.json, config.ts, sync-types.mjs'),
    ('alaira-core/README.md', 'Límites del evaluador SDK', 'J', 'ablación'),
    ('catalogs/**', 'Rúbricas (entrada del juez) y README de catálogos', 'datos', 'fuera de la poda'),
]

if __name__ == '__main__':
    lines = ['# Inventario del texto dirigido a agentes', '',
             'Generado por `scripts/inventory.py`. Tamaños: blobs anteriores a la poda (raíz `becea16`, núcleo `21ba670`).', '',
             '| Archivo | Bytes |', '|---|---:|']
    total = 0
    for repo, ref, path in DOCS:
        size = blob(repo, ref, path)
        total += size
        lines.append(f'| `{"" if repo == ROOT else "alaira-core/"}{path}` | {size} |')
    lines += [f'| **Total ({len(DOCS)} archivos)** | **{total}** |', '', 'Skills propias dentro del workspace: **0**.', '', '## Fuera de alcance (contados, no tocados)', '',
              '| Conjunto | Archivos .md | Bytes |', '|---|---:|---:|']
    for label, pattern in (('archivo/', ROOT + '/archivo/**/*.md'), ('alaira-core/docs/evals-producto/ (histórico)', CORE + '/docs/evals-producto/**/*.md'),
                           ('alaira-core/docs/archivo-evals-producto/ (sin versionar)', CORE + '/docs/archivo-evals-producto/**/*.md')):
        files = glob.glob(pattern, recursive=True)
        lines.append(f'| {label} | {len(files)} | {sum(map(os.path.getsize, files))} |')
    lines += ['', 'También fuera: `deepseek-harness/` (upstream), `workspace/LEEME.md` (manual de usuario, ignorado por git) y la memoria y el `CLAUDE.md` del usuario, fuera del workspace.',
              '', '## Clasificación por afirmación', '', 'R repite código/config · M se hace cumplir · J juicio (ablación) · U decisión del usuario', '',
              '| Origen | Afirmación | Clase | Destino |', '|---|---|---|---|']
    lines += [f'| {a} | {b} | {c} | {d} |' for a, b, c, d in CLAIMS]
    open(OUT + '/inventario.md', 'w', encoding='utf-8', newline='\n').write('\n'.join(lines) + '\n')
    print('\n'.join(lines[:28]))
