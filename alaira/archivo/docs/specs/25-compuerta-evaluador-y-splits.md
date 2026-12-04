# 25 — Compuerta: evaluador fijo y splits

Estado: borrador de preparación; evaluator, splits y aislamiento sealed no existen.

## 1. Objetivo
- Definir evaluador versionado fijo con conjuntos held-in, held-out y sealed separados.
- Medir candidatos bajo presupuesto y control deterministas sin permitir acceso a sealed por proponente/userland.
- Entregar resultados verificables a la regla independiente de 26.

## 2. Estado actual con fuentes y símbolos
- No se encontró evaluator de promoción ni configuración de splits; `packages/jobs/jobs-local/README.md` declara que los jobs y sus buffers son in-memory y desaparecen al cerrar el proceso.
- `packages/core/tools/src/index.ts` y `packages/interaction/permission-presets/src/index.ts` son mecanismos de tools/policy, no framework de evaluación.
- `packages/session/session-persistence-jsonl/src/` persiste eventos de sesión, no datasets aislados ni protocolo sealed.
- Spec 22 (task-suite) aún falta; no se debe afirmar confiabilidad de verifiers.

## 3. Alcance y exclusiones
- Fijar identidad/versión del evaluator, dataset/split hashes, casos, repetición, semilla, scoring de utilidad y budgets.
- Ejecutar baseline y candidato contra held-in y held-out; el evaluator independiente corre sealed solo como auditoría final. Sealed no se entrega al proponente ni se usa para entrenamiento, minería, ranking o ajuste.
- Excluir edición de evaluator, splits, semillas, métricas, límites y datos de referencia por candidatos/usuarios.
- Evaluator calcula resultados, no decide promoción; 26 aplica la regla fijada.

## 4. Dependencias
- Requiere 07 (policy), 13 (runs durables/cola), 17 (prohibidas), 22 (suite) y 24 (ledger).
- 26 consume reportes con provenance validada; 28 orquesta invocación.
- Aceptación bloqueada hasta separar responsabilidades y definir datasets mediante revisión autorizada.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: scheduler/jobs parcial y suite de tests upstream; ninguno fija split ni evaluador de promoción.
- Propuesto: `EvaluationPlan` inmutable `{evaluatorDigest, suiteDigest, splitDigests, repetitions, budgets, metricSchema, scoringVersion, sealedPolicyDigest}`.
- Métrica inicial por split: `utility = passedRequiredCases / fixedRequiredCases`, de 0 a 1, higher-is-better. Numerador cuenta pares caso/repetición con pass del verifier determinista; denominator fijo y positivo es `N_required_cases × N_repetitions`, ambos fijados por suite/plan.
- `evaluate(candidateDigest, planDigest)` corre en ejecutor confiable y devuelve métricas tipadas más reporte de procedencia controlada; no requiere firma criptográfica.
- Sealed storage/runner es servicio aparte. La política/umbral sealed se fija y versiona antes de ronda; el proponente/userland no recibe casos, respuestas, métricas detalladas o ejemplos.

## 6. Flujo y estados
- Manager fija plan/splits antes de ronda y registra hashes; proponente solo entrega candidato.
- Evaluador corre baseline y candidato sobre los mismos held-in/held-out y caso/repetición; tras completar ambos y budget, el servicio sealed audita bajo policy predefinida sin exponer inputs.
- Repeticiones, denominador requerido, normalización, dirección de score, cobertura y agregación quedan fijados por suite antes de ronda; cambios generan nueva versión.
- Resultado asocia reporte trusted con `roundId/attemptId`, candidate, baseline, plan, split, evaluator, verifier y sus revisiones/digests; actor y provenance se validan contra registro protegido y el attempt se consume una sola vez.
- Caso requerido `unsupported`, error, faltante o incompleto hace la evaluación no elegible; latencia/RAM son auxiliares y no cambian utility ni promoción.
- States: `queued`, `running`, `completed`, `failed`, `incomplete`; solo `completed` con todos splits autorizados llega a 26.

## 7. Seguridad y recursos
- Runner sealed usa identidad y almacenamiento no montados al worktree; sin API de lectura a userland, panel ni proponente.
- No interpolar logs sealed, errores detallados, caso fallido ni semillas privadas en prompts del candidato.
- Presupuestos fijados antes de evaluar: tiempo, tokens/llamadas, memoria, CPU/GPU, repeticiones y concurrencia.
- Métricas deterministas: tipos, dirección higher-is-better, normalización, denominador/cobertura, agregación, precisión y redondeo definidos y versionados; no extraer métricas del texto del modelo.

## 8. Persistencia y compatibilidad
- Guardar plan versionado y hashes inmutables de dataset/split/evaluator/metric schema en ledger 24.
- Store sealed separado con ACL de servicio; solo huellas y resultados agregados autorizados se referencian externamente.
- Cambiar split o evaluator exige nueva versión y nueva baseline; nunca recalcular silenciosamente una ronda antigua.
- Retención y cifrado de datos sealed quedan como decisión operativa obligatoria antes de implementación.

## 9. Fallos, cancelación y recuperación
- Cancelación detiene procesos y marca evaluación incompleta; sin resultado parcial apto para promoción.
- Caída reanuda solo checkpoints fijados por plan, con idempotencia; sin ellos, reinicia ejecución completa dentro de presupuesto.
- Error de acceso sealed, drift de digest o budget overrun bloquea el resultado y produce evento ledger.
- No cambiar política o split para que un candidato fallido pase; nueva ronda requiere actor autorizado.

## 10. Aceptación positiva y negativa
- Positiva: plan congelado ejecuta baseline/candidato en held-in/held-out y auditoría sealed bajo límites; reportes ligados a hashes permiten reproducir elegibilidad.
- Negativa: candidato no puede leer dataset sealed por filesystem, API, logs, errores o panel; reportes sealed no pueden alimentar minería/ranking.
- Negativa: reporte stale, de otro round/attempt/candidate/baseline/plan/split/evaluator/verifier, actor no registrado, provenance alterada o replay se rechaza.
- Negativa: cada caso requerido faltante, `unsupported` o con error deja candidato no elegible; latencia/RAM no compensan fallos de utilidad.
- Negativa: modificar evaluator, versiones, split, seeds, budgets o metric schema invalida plan y marca.
- Negativa: ejecución parcial o métrica no determinista no llega a regla 26 como score válido.

## 11. Verificación y rollback
- Construir tests de fuga sealed por paths, errores, output, network y control de permisos; usar fixtures sintéticos.
- Repetir plan en entorno limpio y comparar resultados canónicos; nunca usar un modelo/fake como única evidencia final.
- Comprobar interrupción, timeout, recuperación durable y ledger 24 para cada split.
- Rollback descarta resultado de ronda; versiones/splits previos quedan inmutables. Ninguna validación está realizada.
