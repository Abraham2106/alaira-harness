# 01 — Base congelada y smoke

Estado: borrador de preparación. No acredita G0.

## 1. Objetivo

Fijar un snapshot revisable del fork y describir una comprobación reproducible de la base Alaira.
El procedimiento protege trabajo preexistente y conserva atribución, licencia y privacidad.
El smoke cubre el perfil `web`, configuración efectiva, catálogo de motores y una ruta llama.cpp real.

## 2. Estado actual con archivos/símbolos verificados

- `deepseek-harness/UPSTREAM.md` identifica upstream `deepseek-ai/deepseek-harness`.
- Inspección actual 2026-11-03: `deepseek-harness/` en `alaira/main`, HEAD `2b6f6945ab` fechado 2026-11-03; `git status` muestra tracked y untracked pendientes de snapshot.
- `planificacion/TASK-PLAN.md` registra que WP-0.1 sigue `in_progress`; el estado parcial se volvió a comprobar en el árbol, no se infiere del diagnóstico 00.
- No se observó commit posterior que cerrara WP-0.1; G0/G1 no están acreditadas.
- `planificacion/evidencias/Native-timing-2026-11-02.json` registra carga previa de llama.cpp en RTX 2050.
- `packages/host/local-models/src/llama-engine.ts`: `LlamaCppLifecycle`; `llama-adapter.ts`: endpoint loopback autenticado.
- `apps/cli` acepta perfiles; `--dump-config` permite inspeccionar configuración compuesta.
- `Alaira Harness/.dsh-home/cordis.patch.yml` desactiva plugins de telemetría en ese home; no demuestra desactivación universal.

## 3. Alcance y exclusiones

Incluye inventario de archivos rastreados, no rastreados, ignorados relevantes y cambios antes de snapshot.
Excluye cambiar historial ajeno, limpiar árbol, subir remoto, tocar homes/sesiones o incluir pesos/logs.
No usar `git add -A`: preparar áreas revisadas y confirmar licencias/atribuciones antes de cada inclusión.
El smoke se limita a binarios y modelo ya disponibles; no instala, descarga ni actualiza motores o pesos.

## 4. Dependencias

Depende del árbol exacto y de revisión técnica del manager por área: diff, fuentes/licencias y privacidad para WP-0.1.
Smoke necesita perfil `web`, runtime instalado y GGUF pequeño existente compatible con llama.cpp.
La ruta crítica requiere exclusión mutua de GPU. El alcance local/reversible ya está autorizado; no se requiere confirmación humana rutinaria para commits locales de snapshot en rama de tarea.
Si falta el GGUF, GPU, perfil construido o disponibilidad del puerto, registrar el paso no ejecutable.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: perfil `web`, composición Cordis, opciones `--dump-config` y listado del plugin `local-models`.
Existente: `LlamaCppLifecycle` expone ciclo nativo y `ChatResidency` coordina residencia específica actual.
Propuesta: script smoke aislado que acepte rutas explícitas a home y GGUF sin persistir datos privados.
Propuesta: salida estructurada por paso (config, motores, PID/puerto propios, respuesta y estado tras descarga).
No se presupone una API común `LocalEngineDriver` ya suficiente ni telemetría apagada por defecto del producto.

## 6. Flujo y estados

1. Guardar `git status --short --branch`, HEAD, diff y lista de ignorados candidatos; inspeccionar licencias.
2. Construir commits por área explícita; volver a leer status y comparar inventario sin modificar lo ajeno.
3. Crear home temporal vacío para smoke, con telemetría y envío de sesiones deshabilitados explícitamente.
4. Arrancar el perfil web con puerto local dedicado; guardar dump efectivo y confirmar cada plugin de telemetría apagado.
5. Enumerar motores sin iniciar ninguno; verificar que los procesos/puertos observados pertenecen a esta ejecución.
6. Con lock GPU adquirido, cargar un GGUF ya existente, enviar prompt breve, comprobar respuesta y descargar.
7. Verificar lectura nativa de estado descargado, liberar lock y cerrar solo procesos propios; eliminar solo home temporal creado.

Checks identificables: `S01-1` inventario pre/post snapshot y diff staged por área; `S01-2` ausencia de homes/pesos/logs/secretos; `S01-3` dump-config con telemetría OFF; `S01-4` listado de motores sin PID/puerto nuevo; `S01-5` llama.cpp real con GGUF existente carga/responde/unloads bajo lock; `S01-6` teardown deja solo recursos previos.

## 7. Seguridad y recursos

Snapshot excluye `.dsh-home*`, sesiones, credenciales, tokens, logs privados, pesos, caches y artefactos de build.
Usar allowlist por rutas y `git diff --cached`; prohibido añadir por patrón global o incluir secretos al corregir status.
Home aislado; telemetría y cargas de sesión apagadas en config efectiva, no solo por variable heredada.
GPU usa `C:\\ah\\gpu.lock` con lane/PID/hora; puerto libre asignado y bind loopback concreto.
No reportar tokens, prompts personales, rutas privadas o contenido GGUF en evidencia pública.
No publicar ni empujar remotos ni realizar acciones destructivas; controles de sandbox y auto-review del entorno siguen vigentes y no se eluden por autorización de alcance.

## 8. Persistencia y compatibilidad

Commits por área preservan el upstream como base y permiten revisión/rollback por diff propio.
La inspección debe respetar `.gitignore`, avisos de licencia y procedencia; no reescribir sesiones existentes.
El smoke no migra formatos ni cambia perfiles globales. El home temporal puede descartarse al terminar.
No declarar compatible una actualización upstream hasta repetir revisión y smoke en un snapshot limpio.

## 9. Fallos, cancelación y recuperación

Ante diff inesperado, secreto, licencia dudosa o archivo no atribuible, detener staging de esa área y reportar ruta.
Ante timeout/error al arrancar, cancelar el proceso iniciado por el smoke y comprobar solo su PID/puerto.
Ante cancelación de inferencia, esperar cierre nativo o registrar proceso residual sin matar procesos ajenos.
Si falla descarga/Unload, mantener evidencia local privada, conservar lock hasta estado seguro y no certificar G0.
Rollback solo de los commits propios y revisados; nunca reset, clean ni restauración general del árbol.

## 10. Aceptación positiva y negativa

Positiva: `S01-1..2` pasan en el snapshot revisado y commits por área; `S01-3..6` pasan en smoke aislado y evidencia sanitizada.
Negativa: cualquier fallo/no ejecución de `S01-1..6` deja WP-0.1 o WP-0.2 abierto según el check; no hay exención basada en fake.
Negativa: `git add -A`, secreto/peso, proceso ajeno terminado, telemetría inferida del home habitual o resultado GPU sin lock.
G0 solo puede cerrarse con WP-0.1, WP-0.2, WP-0.3 y WP-0.4 aceptados; esta spec resuelve únicamente los checks de WP-0.1/0.2.

## 11. Verificación y rollback

Verificar `S01-1..2` con status/diff y `S01-3..6` con dump, lista y estado de procesos propios.
El implementador LUNA ejecuta el smoke en su worktree aislado y entrega evidencia; el manager revisa técnicamente e integra, sin ejecutarlo en el árbol fuente principal.
WP-0.1/0.2 no pasan por conformance fake; G0 permanece abierta hasta aceptar secuencialmente WP-0.1–0.4 con evidencia.
Rollback: revertir los commits propios por área tras revisar dependientes; conservar todos los datos y cambios ajenos.
