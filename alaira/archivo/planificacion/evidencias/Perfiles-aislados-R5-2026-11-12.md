# Perfiles aislados, R5 y verificador compilado — 2026-11-12

Estado: implementación local verificada parcialmente; G1–G4 siguen abiertas. Sin commit, push, ejecución de modelos reales ni consumo de API en esta unidad. Los cambios locales anteriores se conservan.

## Cambios implementados

- Userland archiva los bytes verificados por digest y resuelve perfiles desde ese archivo inmutable. Cada evaluación recibe un snapshot independiente; los candidatos no modifican los archivos de autoría ni el perfil activo. La promoción comprueba que el digest materializado coincide con el realmente evaluado.
- El evaluador carga los prompts del perfil base o candidato como instrucciones efectivas. Los componentes que todavía no ejecuta (tools, skills y guards) se rechazan explícitamente. Su mera presencia en un perfil no acredita integración.
- Las tareas admiten instrucciones explícitas; las campañas rechazan catálogos que carezcan de ellas. Los ejemplos históricos se mantienen intactos: una campaña real necesita nuevas revisiones de tareas y un nuevo prerregistro.
- R5 deriva de ejecuciones observadas: requeridas, completadas, dentro de límites y errores/no soportadas. Una baseline incompleta impide abrir rondas. Los errores conservan su lugar en el denominador de calidad.
- El verificador espera el cierre nativo del proceso. Una respuesta seguida de salida no exitosa, bloqueo o cancelación no se acepta como válida. El bundle incluye el worker y sus módulos; el código compilado se ejecuta con Node normal y el hijo fuente usa TSX ESM explícito.

## Evidencia de verificación

- Antes de la corrección, una candidata con 3/4 ejecuciones podía promoverse: la regresión reprodujo ese fallo. También se reprodujeron respuestas `pass` aceptadas antes de una salida no exitosa o un bloqueo del hijo. Los casos corregidos pasan.
- Conjunto ampliado: **9 archivos, 98 pruebas aprobadas y 2 omitidas**. Los casos usan modelos fixture; no acreditan calidad de un modelo real ni aislamiento del sistema operativo.
- Tras la última corrección de tipos/lint del parser IPC: `tsc -b packages/alaira/self-improving` terminó con código 0; las cuatro pruebas de aislamiento del verificador pasaron nuevamente.
- Bundles de userland, gate, self-improving y task-suite generados. Último task-suite: tres módulos, incluidos `lib/verifier-child.js` y su dependencia compartida.
- `compiled-evaluator-smoke.mjs`: evaluador público compilado con Node normal, resultado `pass`, un paso. El probe detectó previamente que faltaba el worker compilado y pasó después de incorporarlo.
- `compiled-host-smoke.mjs`: servicio Cordis compilado con modelo fixture; resultado `promoted`, marca presente y perfil de autoría conservado. Es composición mediante `ctx.plugin`, todavía no la ruta Loader de la aplicación.
- `npm pack --dry-run`: incluye el worker y los tres módulos de ejecución; no se publicó ningún paquete.
- Seis pares bilingües consistentes; guía de migración conforme; doce documentos revisados sin enlaces inválidos.
- Lint de trece archivos principales aprobado. Lint adicional de los tres archivos del verificador/model-evaluation aprobado con código 0; recibo en `.runtime/goal-verifier-lint-2026-11-12.log`.

## Límites y siguiente trabajo

El build agregado previo conserva client PASS y host FAIL por referencias/tipos pendientes; no se afirma build global limpio. Quedan comparabilidad real de plan/modelo/evaluador, unidades y contabilidad de costos incluyendo al proposer, composición Loader, superficies no basadas en prompts, aislamiento nativo, sealed independiente, recuperación/rollback y validación de UI/ledger. El estudio completo exige C0–C7, semillas independientes, familias local/API distintas, tareas representativas, potencia, presupuestos y análisis pareado. Un resultado negativo sigue siendo válido.

La migración de perfiles y contratos está documentada en `deepseek-harness/docs/upgrade-guide/v0.2.1-rc.3/self-improving-profiles/guide.md`. Los almacenes antiguos sin bytes archivados fallan explícitamente; no recurren silenciosamente a archivos de autoría mutables.
