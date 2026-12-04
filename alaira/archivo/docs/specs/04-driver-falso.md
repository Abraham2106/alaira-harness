# 04 — Driver falso

Estado: implementado en `packages/test-support/driver-fake`, pendiente del cierre deG0. Es infraestructura de pruebas, nunca evidencia de un backend nativo.

## 1. Objetivo

Proveer drivers deterministas de modelo y agente registrables solo en tests/smoke aislado.
Ejercitar el contrato 03 con guiones de éxito, error, cancelación y timeout, incluido cleanup observable.
Mantener resultados reproducibles sin GPU, red, cuenta externa ni sustitución de un backend nativo.

## 2. Estado actual con archivos/símbolos verificados

Implementación actual: servicio Cordis ScriptedDrivers, ScriptedModelDriver y ScriptedAgentDriver con scripts acotados y contadores de operaciones/listeners/disposiciones. Registro y teardown quedan ligados al fiber; ningún profile shipped lo monta. La suite actual pasó15casos en dos archivos, incluyendo carga real de cordis.yml mediante Loader, errores, cancelación, timeout, consumidor pausado, hermanos independientes, errores de resultado+cleanup preservados y controles negativos de auditoría. Son datos sintéticos explícitos, no capturas de API. El smoke nativo independiente está en G0-native-2026-11-03.json. Las referencias al borrador L0 que siguen conservan el punto de partida.

- `packages/test-support/llm-mock-server` aporta servidor HTTP/SSE simulado con fallos.
- `packages/test-support/llm-replay` reproduce capturas existentes de proveedor.
- L0 `kernel-contracts/src/conformance.ts` expone `exerciseModelDriverContract` y `exerciseAgentDriverContract`.
- `tests/kernel-contracts.spec.ts` contiene cuatro pruebas estructurales/happy-path con fakes inline.
- Inspección de base actual 2026-11-03: HEAD `2b6f6945ab`; WP-0.1 sigue parcial con tracked/untracked pendientes. Lane L0 aún no está integrada en esta base.
- El diagnóstico `00-estado-actual.md` clasifica driver falso registrable como parcial, no existente.
- No se verificó en esta tarea integración de un fake nativo al registry de Alaira.

## 3. Alcance y exclusiones

Incluye paquete de test-support propio, guiones deterministas, métricas de llamadas y suite negativa.
Excluye registrar el fake en perfiles de producto, declararlo como motor real o hacer pasar smoke por native.
No contiene datos de usuario, credenciales, tráfico grabado sin procedencia ni fixtures de sesiones privadas.
El fake no puede certificar GPU, latencia, compatibilidad con API ni seguridad de red real.

## 4. Dependencias

Depende del contrato acordado de 03; si cambia en integración, detener y actualizar el fake junto a la suite.
05, 06, 10, 15, 22 y 25 pueden consumir guiones compatibles tras G0.
G0 sigue dependiendo también de 01 y smoke; suite verde del fake no cierra por sí sola la puerta.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: fake model de test actual devuelve listado fijo y un chunk con eco model/prompt.
Existente: fake agent actual devuelve `success` y evento stdout con instrucción.
Propuesta: `ScriptedModelDriver` y `ScriptedAgentDriver` implementan contratos aceptados con cola de pasos.
Propuesta: cada paso declara delay lógico, chunks/eventos, error tipado, espera de abort o bloqueo hasta deadline.
Propuesta: contador de invocaciones/cierres para comprobar que no quedan streams, listeners ni temporizadores.
El reloj puede inyectarse en tests; evitar sleeps de larga duración y carreras no deterministas.

## 6. Flujo y estados

Fixture crea un driver desde script inmutable, valida paso esperado y falla ante llamada adicional.
`success` emite secuencia y termina; `error` falla en punto seleccionado sin perder causa tipada.
`cancel` espera señal y demuestra cese de chunks más invocación de cleanup.
`timeout` supera deadline controlado y retorna código timeout distinto de cancelación manual.
`dispose` cierra cada script una sola vez; doble llamada se prueba idempotente.
Tras cada caso el runner comprueba contadores en cero y descarta registro temporal.

## 7. Seguridad y recursos

El fake no abre puertos, procesos, GPU ni red; mocks de protocolo no se llaman “conexión validada”.
Los guiones se crean en memoria o fixtures sintéticos revisados; nunca contienen token/cookie/cabecera real.
Ejecutar solo con registry de test y construir paquetes de producción sin exportar registro global del fake.
Aplicar límites de chunks, eventos y demoras para que un guion mal formado no consuma memoria indefinida.

## 8. Persistencia y compatibilidad

Los guiones no son datos de sesión persistibles ni se escriben al ledger.
Fixtures sintéticos declaran fuente y versión de esquema; captures externas deben marcar proveedor/licencia/procedencia.
Los tests de conformidad se mantienen compatibles con versión del contrato fijada por el paquete.
Ningún resultado fake cambia estado de motor, modelo instalado o selección durable del usuario.

## 9. Fallos, cancelación y recuperación

Error inesperado del guion falla el test; no debe ser transformado en éxito vacío.
Al cancelar, abortar timers/iterators en finally y confirmar listener removido.
Al timeout, limpiar recursos aunque no haya llegado el chunk esperado; timeout es terminal para esa operación.
Script agotado o forma inválida produce error de test claro y no usa fallback a backend local/remoto.
Fallos de cleanup quedan visibles como segundo fallo y no ocultan la causa primaria.

## 10. Aceptación positiva y negativa

Positiva `F04-1`: ModelDriver éxito devuelve lista/chunks esperados; AgentDriver éxito devuelve eventos esperados.
Positiva `F04-2`: guion de error preserva code tipado y termina stream; asserts confirman disposer y cero timer/listener.
Positiva `F04-3`: cancelación con AbortSignal corta emisión y confirma cleanup en finally; timeout usa señal compuesta y código distinto.
Positiva `F04-4`: suite detecta llamada fuera de guion, registro duplicado, disposal doble y cleanup faltante.
Positiva `F04-5`: aislamiento comprobado por imports/manifest; ninguna red/GPU/cuenta/proceso y fixtures solo sintéticos.
Negativa: no declarar G0 con `F04-1..5` solamente; G0 exige además WP-0.1/0.2 y contrato 03 aceptado.
Negativa: fake no devuelve éxito al cancelar, confunde timeout con error genérico, deja timer activo ni se registra en producto.

## 11. Verificación y rollback

Después de integrar 03, owner ejecuta checks `F04-1..5` y conformidad sobre ambos drivers.
Revisar imports y manifest para comprobar aislamiento de test-support; una suite fake nunca sustituye el smoke real de 01.
Ninguna prueba fue ejecutada al revisar esta spec; G0 y existencia de fake integrado siguen pendientes.
Rollback: retirar solo paquete/fixtures nuevos de test; no limpiar cachés, sesiones ni outputs ajenos.
