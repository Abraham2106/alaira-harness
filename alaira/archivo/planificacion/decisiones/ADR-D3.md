# D3 — Arquitectura híbrida para la automejora del harness

Fecha: 2026-11-15. Adoptada por el usuario tras el análisis de esa fecha. El goal asociado está en [GOAL-RSI-HIBRIDO-2026-11-15.md](../GOAL-RSI-HIBRIDO-2026-11-15.md), activo desde el 2026-11-15.

## Contexto

La automejora (RSI) se entiende aquí como mejorar prompts, skills, herramientas, memoria y coordinación del agente mediante propuesta, evaluación y selección de cambios. No incluye entrenar pesos del modelo.

Hallazgos que motivan la decisión, revisados el 2026-11-15:

- Las fuentes de los paquetes del ciclo (`self-improving`, `proposer`, `gate`, `harness-profile`, `userland`, `experiment-ledger`, `protocol`, `self-improving-lineage`) no están en ningún commit. Solo existen en la parte untracked de `stash@{0}` del repositorio `deepseek-harness`; en el árbol quedan sus `lib/` compilados.
- `deepseek-harness` está a mitad de un merge con upstream `0.2.2-rc.3`, con 63 archivos en conflicto. Upstream tiene unos 1.370 commits que `main` no tiene. Alaira cambió 364 archivos fuera de `packages/alaira`, incluidos internos como `llm/llm/src/types.ts`, `core/tools/src/index.ts`, `api/session-controller` y `sandbox/sandbox/src/escalation.ts`.
- El código del ciclo casi no depende de DSH: usa sobre todo `node:*`, más Cordis, Schemastery y tipos de `dsh-llm`.
- El evaluador no usa el agent loop de DSH: ninguna fuente del ciclo referencia `ctx.agents`, `agentLoop` ni el SDK. Una mejora medida ahí no es automáticamente una mejora del harness de producto.
- No hay mejora demostrada con modelo real. Las tres campañas nativas del 2026-11-13 terminaron en rechazo correcto.

## Alternativas

1. **Suite de plugins sobre DSH.** DSH está hecho de plugins Cordis e instala bundles externos con chequeo de versión. Se descarta como única forma porque `UPSTREAM.md` declara pre-estables las APIs internas, porque el evaluador y las reglas de aceptación compartirían proceso con las superficies que se optimizan, y porque la UI de cliente se acopla a componentes internos.
2. **Infraestructura propia con DSH por debajo.** Se descarta como única forma porque los drivers locales (`ctx.llm`), los guards sobre `tools/*` y las tarjetas de UI solo existen como plugin en proceso.
3. **Híbrida.** Adoptada.

## Decisión

Tres anillos:

1. **Núcleo Alaira**, en TypeScript y sin imports de `@deepseek-ai/*`: minero de fallos, contrato del proponente, admisión por manifiesto, evaluador aislado, compuerta R1–R5, partición sellada, ledger, almacén de perfiles y promoción/rollback.
2. **Conector DSH**, un bundle que solo usa puntos de extensión documentados (`ctx.llm`, eventos `tools/*` y `agent/*`, presets, tarjetas de ajustes) más un ejecutor que corre las tareas con `dsh --profile sdk` por JSON-RPC, pasando el perfil candidato como patch.
3. **Delta del fork en cero** dentro de `packages/core`, `packages/llm/llm` y `packages/api`. La marca va por slots, locales y patches.

Hermit ([Infini-AI-Lab/hermit](https://github.com/Infini-AI-Lab/hermit), v0.2.0, Python, Apache-2.0) se reutiliza como concepto: adaptador externo versionado en git, manifiesto `learnable/fixed` leído desde una raíz inmutable, material de aprendizaje, interfaz Evolver y comparación `none/root/final`. Su integración es opcional: un Evolver de Hermit puede proponer candidatos desde un contenedor Linux, y la compuerta de Alaira decide. Alaira debe funcionar en Windows sin Python.

## Límites del optimizador

Quedan fuera de las superficies editables, leídos siempre desde una raíz que el candidato no puede escribir:

- tareas, verificadores, contenido y pertenencia de las particiones;
- regla de aceptación, umbrales, techo de costo y presupuesto sellado;
- evaluador, runner aislado e imagen de contenedor;
- manifiesto de superficies;
- ledger, journal, puntero activo y rollback;
- política de herramientas, permisos y sandbox (un candidato solo puede restringirlos);
- identidad del modelo, muestreo y semillas de evaluación;
- telemetría, credenciales y el interruptor de automejora.

## Consecuencias

- Actualizar DSH pasa a ser fijar una versión y correr la suite de conformidad del conector.
- El evaluador mide el harness que usa el usuario.
- Costos: separar cada paquete en biblioteca pura y envoltorio Cordis, reescribir el ejecutor sobre el SDK, latencia de proceso, dos artefactos versionados.
- Riesgos: el protocolo SDK también puede cambiar; con una sola GPU de 4 GB, un único dueño debe servir el modelo a producto y evaluación; la UI seguirá siendo la parte más frágil ante upstream.

## Fuentes

- Hermit: [visión general](https://infini-ai-lab.github.io/hermit/docs/framework/overview.html), [manifiesto](https://infini-ai-lab.github.io/hermit/docs/framework/adapter-manifest.html), [Trainer](https://infini-ai-lab.github.io/hermit/docs/framework/trainer.html), [Evolver](https://infini-ai-lab.github.io/hermit/docs/framework/evolver.html), [evaluación](https://infini-ai-lab.github.io/hermit/docs/guides/evaluation.html), [límites](https://infini-ai-lab.github.io/hermit/docs/reference/compatibility.html). Consultadas el 2026-11-15.
- [Self-Harness, arXiv:2606.09498](https://arxiv.org/abs/2606.09498); [Meta-Harness, arXiv:2603.28052](https://arxiv.org/abs/2603.28052); [AHE, arXiv:2604.25850](https://arxiv.org/abs/2604.25850). Cifras tomadas de los abstracts.
- Locales: `deepseek-harness/UPSTREAM.md`, `deepseek-harness/docs/architecture.md`, `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`.

## Evidencia

Ninguna todavía. Esta decisión no acredita que el conector funcione ni que exista mejora; los criterios están en el goal asociado.
