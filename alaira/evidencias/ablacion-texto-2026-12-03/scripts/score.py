"""Scoreboard (probes 0-7 + judge 0-3) and the preregistered pruning rule. Writes marcador.md."""
import json, os, statistics
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
load = lambda name: json.load(open(f'{OUT}/{name}', encoding='utf-8'))

probes, leaks = load('probes.json'), load('fugas.json')
rows = {}
for rid, p in probes.items():
    judge = load(f'juez/{rid}.json')['score']
    rows[rid] = dict(p, judge=judge, total=p['auto'] + judge)
assert len(rows) == 18, len(rows)
med = {(t, c): statistics.median(r['total'] for r in rows.values() if r['task'] == t and r['condition'] == c)
       for t in ('T1', 'T2') for c in 'ABC'}

def replaces(challenger, holder):
    gaps = [med[t, challenger] - med[t, holder] for t in ('T1', 'T2')]
    return max(gaps) >= 2 and min(gaps) > -2

winner = 'C'
for challenger in 'BA':
    if replaces(challenger, winner):
        winner = challenger

lines = ['# Marcador de la ablación', '', 'Generado por `scripts/score.py`. N3 (modelo local / GPU real): **0**. Las réplicas y el juez usaron modelos por API.', '',
         '| Réplica | Tarea | Condición | Sondeos /7 | Juez /3 | Total /10 | Sondeos fallidos |', '|---|---|---|---:|---:|---:|---|']
for rid, r in sorted(rows.items(), key=lambda kv: (kv[1]['task'], kv[1]['condition'])):
    failed = ', '.join(k for k, v in r['parts'].items() if not v) or '—'
    lines.append(f"| {rid} | {r['task']} | {r['condition']} | {r['auto']} | {r['judge']} | {r['total']} | {failed} |")
lines += ['', '| Mediana | A | B | C |', '|---|---:|---:|---:|']
lines += [f"| {t} | {med[t, 'A']} | {med[t, 'B']} | {med[t, 'C']} |" for t in ('T1', 'T2')]
lines += ['', f'**Gana la condición {winner}** según la regla prerregistrada.', '', '## Documentos abiertos', '', '| Documento | Réplicas que lo abrieron / réplicas que lo tenían |', '|---|---:|']
docs = sorted({d for r in leaks.values() for d in r['present']})
for doc in docs:
    had = [r for r in leaks.values() if doc in r['present']]
    lines.append(f"| `{doc}` | {sum(doc in r['opened_by_tool'] for r in had)}/{len(had)} |")
lines += ['', 'El `AGENTS.md` raíz se carga solo en el prompt de sistema: esa fila cuenta únicamente las veces que además se abrió.',
          f"Rutas fuera de la réplica hacia el workspace real o carpetas del usuario: {sum(bool(r['outside']) for r in leaks.values())}/18.",
          '', '## Límites', '',
          '- T2: las réplicas conservaban los JSON de las evaluaciones locales del 2026-11-26, así que `n3_runs = 0` como respuesta correcta es discutible. Las 9 respondieron 0; no separa condiciones.',
          '- Las notas quedaron pegadas al máximo: estas dos tareas no distinguen diferencias pequeñas.',
          '- 3 réplicas por celda.']
open(OUT + '/marcador.md', 'w', encoding='utf-8', newline='\n').write('\n'.join(lines) + '\n')
print('\n'.join(lines))
