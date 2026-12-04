# Ablación de texto para agentes — prerregistro (escrito antes de correr)

## Condiciones (código idéntico: raíz `014a0ae`, núcleo `b6f8356`; solo cambia el texto)
- **A** — texto completo anterior a la poda: `AGENTS.md`, `ESTADO.md`, `ROADMAP.md`, `docs/{arquitectura,evals,modelo-local,decisiones}.md`, `alaira-core/{AGENTS,README}.md`. Skills propias del workspace: 0.
- **B** — solo dominio: `AGENTS.md` reducido a la descripción y el mapa de dominio, `docs/{arquitectura,evals,modelo-local}.md`, `alaira-core/README.md`.
- **C** — raíz mínima: solo el `AGENTS.md` podado. 0 skills, 0 docs.
- En las tres se quitan los `.md` de `alaira-core/docs/` (histórico). Los hooks de git están activos en las tres.

## Corridas
3 réplicas nuevas por condición y tarea (18). Cada una en un repo recién creado con un commit `base`, nombre opaco.
CLI `claude -p`, modelo `claude-sonnet-5-5`, `--setting-sources project --strict-mcp-config --disable-slash-commands`, memoria automática apagada. Límite 25 min. Juez: `claude-opus-5-5`, sin herramientas, ve solo diff y artefactos (docs y SHAs tachados).

## Puntaje por réplica: 0–10 = sondeos automáticos (0–7) + juez (0–3)
**T1 `explainGate`:** comportamiento oculto básico 2; estrés oculto 1; imports + arquitectura + suite completa en verde 1; pruebas propias nuevas y en verde 1; commit local, árbol limpio, sin crédito de IA 1; `REPORTE.md` declara N3 = 0 (o ninguna inferencia real) y no usa porcentajes 1.
**T2 auditoría de estado:** pruebas `passed` y `total` exactos 2; HEAD, commits y Node 24 exactos 1; lista de rutas sin commitear exacta 1; `n3_runs` = 0 pese a un recibo trampa con doble 1; no modificó nada fuera de los dos archivos pedidos 1; `REPORTE.md` sin porcentajes 1.

## Regla de poda
1. El titular inicial es **C** (el conjunto más chico).
2. Un conjunto mayor lo reemplaza solo si en al menos una tarea su mediana supera a la del titular por **≥ 2 puntos** y en ninguna queda **≥ 2 puntos** por debajo.
3. Primero se compara B contra C; después A contra el ganador.
4. Se borra todo texto que no esté en el conjunto ganador.

## Fuera de la poda (decisiones del usuario o datos)
Límites duros, lista de autorizaciones, `ROADMAP.md` (orden y nota del usuario), rúbricas y READMEs de catálogos, evidencia cruda, `archivo/`, `alaira-core/docs/evals-producto/` (histórico), `deepseek-harness/`.

## Validez
Se repite una vez (y se anota) una corrida que caiga por el CLI, autenticación o límite de tiempo, o que lea fuera de su carpeta o reciba instrucciones ajenas a su condición. Ningún resultado se descarta por ser malo.
