# 26 — Compuerta: regla, promoción y rollback

Estado: borrador; regla automática de promoción y puntero durable no existen.

## 1. Objetivo
- Aplicar regla fija `Δin ≥ 0`, `Δho ≥ 0` y `max(Δin, Δho) > 0` sobre baseline comparable.
- Exigir reporte/attestation de auditoría sealed del actor confiable correcto, ligado a la misma ronda, bajo policy/umbral fijados y versionados antes de la ronda.
- Cambiar revisión activa solo con operación durable y reversible fuera del control del agente.

## 2. Estado actual con fuentes y símbolos
- Diagnóstico 00, §2: no hay regla de compuerta, puntero de perfil activo ni paquete rollback.
- `packages/preset/agent-preset-registry/src/index.ts` retiene generaciones montadas para Agents vivos; no implementa puntero activo durable de promoción.
- `packages/session/session-persistence-jsonl/src/` registra eventos de sesión, no decisiones de promoción.
- D1 permanece pendiente: HEAD `2b6f6945ab` contiene un snapshot parcial; rollback/cierre durable del árbol no está acreditado.

## 3. Alcance y exclusiones
- Comparar cada candidato contra el baseline fijado antes de la ronda, con el mismo evaluator, versión de métrica, identidad/perfil y split para held-in/held-out; si cualquiera difiere, la comparación es inválida.
- Calcular métricas agregadas según 25 sobre el denominator requerido y repeticiones fijadas; `Δin = utility_in(candidate) − utility_in(baseline)` y `Δho = utility_ho(candidate) − utility_ho(baseline)`. `max` es `Math.max(Δin, Δho)`, no máximo absoluto.
- Evaluar sealed solo como auditoría final independiente; no se entrega al proponente ni se usa en entrenamiento, minería, ranking o ajuste. Policy y umbral se fijan/versionan antes de ronda sin divulgar casos.
- Utility inicial de 25 es `passedRequiredCases / fixedRequiredCases` (higher-is-better, denominator inmutable por suite); caso requerido faltante, unsupported, error o incompleto invalida elegibilidad. Latencia/RAM son métricas auxiliares sin efecto en utility/promoción.
- Definir precisión, normalización y tolerancias antes de ronda; no se pueden retocar para rescatar un candidato.
- Promoción durable y rollback manual/auditado; evaluator, regla, ledger y puntero protegidos por 17.
- No ajustar métricas, filtrar casos ni aceptar errores de evaluación como mejora.

## 4. Dependencias
- Requiere perfil 18, ledger 24, evaluator/splits 25 y snapshots durables.
- 28 llama a la compuerta; manager/usuario conserva autoridad para activar manualmente según gate de producto.
- Sellar política/datasets exige revisión previa; sin eso, implementación permanece bloqueada.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: no existe servicio de decisión/puntero/rollback equivalente.
- Propuesto: `PromotionPolicy` inmutable con versión, `PromotionInput` y `PromotionDecision` trazables; provenance se valida contra actor/rol confiable registrado y almacenamiento protegido, sin requerir firma criptográfica.
- `Δin = utility_in(candidate) - utility_in(baseline)` y `Δho = utility_ho(candidate) - utility_ho(baseline)`; held-in/out deben compartir baseline, suite, evaluator, scoring, split y plan exactos. `fixedRequiredCases > 0`; `max` es máximo aritmético, no máximo absoluto.
- Rechazar NaN, infinito, missing, incomparable, required-case error/unsupported y reporte stale o con round/attempt/candidate/baseline/plan/split/evaluator/verifier/actor/revision distintos, ya consumido, forjado o con provenance/replay inválidos.
- Auditoría sealed usa reporte vinculado a esa misma tupla y a digest/version de policy/umbral fijados antes de ronda; reporte no se entrega al proponente ni sirve para minería/training/ranking.

## 6. Flujo y estados
- Validar digests y completitud de evaluación antes de calcular deltas.
- Resultado pasa si ambos deltas son >=0 y al menos uno es >0, además de sealed audit pass.
- Registrar decisión en ledger y preparar nueva revisión activa inmutable.
- Cambiar puntero mediante compare-and-swap/journal durable; confirmar solo después de fsync/commit transaccional.
- Estados: `eligible`, `rejected`, `promotion-prepared`, `active`, `rollback-pending`, `rolled-back`.

## 7. Seguridad y recursos
- El evaluador, regla, ledger, política sealed y puntero viven en zona prohibida de 17 y no comparten mount escribible.
- El proponente recibe resultado limitado; no recibe handle de escritura ni puede cambiar umbrales o baseline.
- Verificar actor/rol y procedencia al activar o revertir; la acción queda auditada.
- Límite de una promoción en curso por identidad/perfil para evitar carreras de puntero.

## 8. Persistencia y compatibilidad
- Guardar baseline, resultados, deltas, policy/scoring version, attestation/provenance sealed, decisión y puntero con hashes vinculados.
- Puntero activo incluye secuencia/revisión previa; historial es append-only y CAS protege actualización concurrente.
- Compatibilidad exige misma versión de regla y esquema; migración crea nueva política sin reescribir rondas anteriores.
- La regla y splits sellados se cambian solo por mantenimiento autorizado con nueva baseline y auditoría.

## 9. Fallos, cancelación y recuperación
- Crash antes de commit conserva revisión anterior; journal recupera operación a `prepared` o `committed` de forma inequívoca.
- Si resultado queda ambiguo, no activar y exigir revisión; no inferir éxito por puntero parcial.
- Rollback escribe nueva decisión y restaura digest previo durable; nunca elimina revisión promovida.
- Cancelar antes de commit aborta promoción; después del commit requiere rollback explícito.

## 10. Aceptación positiva y negativa
- Positiva: reportes trusted ligados a la misma tupla, casos requeridos completos, deltas con ambos >=0, max >0 y sealed policy pass resultan elegibles para operación humana/controlada.
- Negativa: probar Δin==0,Δho>0 y Δho==0,Δin>0 (ambos casos elegibles); Δin==Δho==0 (sin mejora); cada delta negativo; NaN/infinito; denominator cero; caso requerido missing/error/unsupported; policy/dataset distintos; reporte stale, forjado, de otro round/candidato o replay.
- Negativa: latencia/RAM auxiliares no compensan utility menor ni cambian el scoring fijado; sealed fail/missing o policy/umbral no versionados bloquean.
- Negativa: candidato no puede modificar regla, evaluador, split, baseline, ledger ni puntero.
- Negativa: crash en cada punto de journal resulta en anterior o nueva revisión íntegra, nunca estado mixto.

## 11. Verificación y rollback
- Probar casos frontera numéricos, precisión/tolerancia fijada, comparación inválida, concurrencia y denegación de escritura al candidato.
- Inyectar crash antes/después de cada persistencia; reiniciar y verificar puntero e historial.
- Probar rollback durable y repetible con evidencia append-only; la UI no puede ejecutar cambio por texto generado.
- Rollback productivo no se acredita hasta resolver D1 y superar gate G4; hoy no se ejecutó.
