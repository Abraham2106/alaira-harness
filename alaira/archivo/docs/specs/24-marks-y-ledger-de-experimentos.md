# 24 — Marks y ledger append-only de experimentos

Estado: borrador; no existe mark ni ledger de experimentos en el sistema actual.

## 1. Objetivo
- Registrar rondas, candidatos, evaluaciones, decisiones, hashes y procedencia en un ledger append-only.
- Emitir marks solo desde el verifier host determinista registrado en la task-suite 22 y a partir de resultados/evidencia comprobables.
- Evitar que texto generado por el modelo sea tratado como señal o autoridad.

## 2. Estado actual con fuentes y símbolos
- `packages/session/session-persistence-jsonl/src/` guarda eventos de sesión en JSONL; `packages/session-query/session-query-sqlite/src/` indexa datos de sesión.
- Esos paquetes son seams de sesión relacionados, pero no ledger experimental; no se encontró package de marks en `packages/`.
- El diagnóstico 00 identifica marks y ledger experimentos como FALTA; no hay concepto `Mark` ni verifier de resultado.
- `migration-verifier.ts` es migración de sesión; no debe confundirse con verifier de evaluación.

## 3. Alcance y exclusiones
- Especificar eventos de ronda, artefactos, métricas, marks, decision y hashes reproducibles.
- Asegurar escritura append-only por servicio de confianza, lectores proyectados por política.
- Excluir modificación o borrado por proponente, acceso sealed a panel/usuario y autoridad por respuesta textual.
- No duplicar ledger de sesión; los IDs enlazan origen sin copiar contenido privado innecesario.

## 4. Dependencias
- Requiere 08 (auditoría) y 22 (task-suite con verifiers deterministas host).
- 23 puede aportar opiniones auxiliares; no emite ni autoriza marks y no es dependencia de este ledger.
- 25–28 agregan evaluaciones, propuestas y decisiones con referencia a eventos.
- D1 sigue abierto: HEAD `2b6f6945ab` es un snapshot parcial; rollback y cierre durable del estado quedan pendientes.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: JSONL de sesión es patrón append-only; no ofrece esquema experimental ni escrituras autenticadas de marks.
- Propuesto: eventos `{sequence, type, roundId, candidateDigest, actor, timestamp, inputsDigest, evidenceRefs}`.
- `Mark` registra actor host confiable, versión de verifier, task/check IDs, veredicto, hashes y estado; lo emite el servicio host de 22. La procedencia se comprueba contra registro protegido de actores/roles, sin requerir firma criptográfica adicional.
- Mutaciones se expresan como eventos compensatorios; API de store no ofrece update/delete.

## 6. Flujo y estados
- Registrar inicio de ronda antes de ejecución; añadir artefactos y resultados conforme se producen.
- Verifier determinista host valida evidencia y agrega mark; ledger comprueba actor/rol registrado, versión, procedencia y unicidad del check.
- Promoción referencia marks y evento de decisión; proponente solo lee proyección permitida de su ronda.
- Estados derivados: `started`, `evaluated`, `proposed`, `validated`, `accepted|rejected`, `incomplete`.
- Un texto “pass” de modelo no es entrada a transición; la procedencia y el actor host autorizado se validan antes de aceptar el mark.

## 7. Seguridad y recursos
- Credenciales/capacidad de escritura del ledger permanecen en servicio host autorizado y nunca se exponen al modelo, subagente o worktree.
- Sealed guarda referencias/hash y evidencia aislada; proyección común devuelve solo estado permitido.
- Limitar evento/ledger por bytes, eventos, retención y consultas; prevenir duplicados y reordenamiento.
- Hash de contenido usa serialización canónica y algoritmo/version declarados.

## 8. Persistencia y compatibilidad
- Append durable con secuencia monotónica, checksum por evento y anclaje periódico del hash de cabeza.
- Versionar schema y migrar con lectores explícitos; no editar eventos antiguos.
- Conservar blob/evidencia por política de retención con integridad; no incluir secretos ni datos de sealed en exportaciones.
- Restauración valida continuidad y marcas; hueco/corrupción produce `ledger-untrusted` y bloquea promoción.

## 9. Fallos, cancelación y recuperación
- Escritura incompleta se detecta por framing/checksum; recuperación trunca solo cola incompleta con evento de reparación auditado.
- Si mark no se confirma durable, verifier puede reemitir idempotentemente con idempotency key; no asumir éxito.
- Cancelación añade evento terminal y mantiene artefactos incompletos; no borrar historial.
- Corrupción o emisor desconocido pone el ledger en cuarentena de solo lectura hasta reparación revisada.

## 10. Aceptación positiva y negativa
- Positiva: mark del verifier host de 22 valida actor/rol registrado, revisión, evidencia y hashes y añade evento monotónico.
- Negativa: candidato/proponente no puede emitir, cambiar, borrar ni sustituir mark ya confirmado.
- Negativa: opinión de 23, texto de respuesta, JSON con actor no registrado, hash divergente o mark reemitido para check ya cerrado no se acepta.
- Negativa: intento de consultar sealed fuera del rol autorizado falla y queda auditado sin divulgar datos.

## 11. Verificación y rollback
- Probar append, deduplicación idempotente, tamper, interrupción a mitad de registro, recuperación y permisos de lectura.
- Confirmar historial con hashes y serialización canónica reconstruible desde copia limpia.
- Rollback lógico agrega decisión/evento nuevo; nunca reescribe eventos previos ni elimina marks.
- Ledger todavía propuesto; no hay evidencia de ejecución o integridad implementada.
