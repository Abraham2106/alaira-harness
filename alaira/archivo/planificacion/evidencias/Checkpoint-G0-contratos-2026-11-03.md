# Checkpoint — contratos y fixtures de G0

Implementación directa del agente principal por instrucción vigente del usuario. Sin nuevos subagentes, Cursor ni Composer. Lanes anteriores preservados.

## Entregado

- `packages/alaira/kernel-contracts`: registro Cordis versionado, ModelDriver sobre LlmAdapter y AgentDriver sobre SubagentProvider. Reutiliza tools, eventos, señales y deadlines existentes; no modifica el loop ni el formato de sesiones.
- Limpieza idempotente; un fallo al liberar conserva la identidad reservada e inaccesible. Metadatos no conceden autoridad ni afirman disponibilidad nativa.
- `packages/test-support/driver-fake`: scripts acotados de éxito/error/abort; modelos/agentes aislados, contadores de recursos y composición YAML mediante Loader. No se incluye en perfiles de producto.
- Helpers de conformidad para stream, resultado/disposición y preservación del prefijo de auditoría. No implementan aún almacenamiento de auditoría ni adaptadores reales.
- Documentación bilingüe, mapa de paquetes, catálogo Cordis generado y declaraciones de workspace.

## Evidencia ejecutada

| Comprobación | Resultado |
| --- | --- |
| Vitest driver-fake, dos archivos | 15/15, 7,78 s |
| TypeScript de los dos paquetes | Pasó |
| build:artifacts | 7/7, 325,93 s |
| build:check tras corregir retorno de teardown | 2/2, 212,75 s |
| Generador Cordis | 127 artefactos calculados, 7 escritos |
| Pares de traducción acotados | 9/9 consistentes |
| Instalación offline de workspace | Sin descargas; solo enlaces locales |

Logs en `.runtime/wbs-g0-contracts-{artifacts,check}.log`, `wbs-driver-conformance-tests.log` y `wbs-kernel-cordis-docs.log`, excluidos del repositorio publicable. Catálogo generado revisado después del build:artifacts: añade descripciones de servicios/eventos; no cambia ejecutores.

La validación nativa independiente está en `G0-native-2026-11-03.json`: RTX2050, carga/respuesta/descarga y VRAM431→3267→431MiB. Corrección posterior: el campo contexto32768 provenía del perfil configurado por la fábrica, no de lectura de `/props`; no demuestra el contexto nativo efectivo. Los datos de VRAM, tiempos y Load/respuesta/Unload siguen siendo observaciones reales. Ver `Correccion-contexto-readback-2026-11-03.md`.

## Límites y continuación

G0 cerrada con commit acotado168ba8b1a9, hooks normales aprobados, árbol limpio en ese punto y tag localG0 comprobado contra el mismo commit. G1–G4 siguen abiertas. Próximo trabajo: extraer coordinación compartida del adapter llama.cpp y desacoplar ChatResidency de clases concretas, reutilizando Load/Unload y cancelación existentes. Después APIs, policy, auditoría y RC según dependencias. No afirmar compatibilidad nativa a partir de fixtures sintéticos.

Rollback: revertir únicamente el commit de contratos/fixtures y sus mapas/documentación; no borrar modelos, homes, sesiones ni lanes anteriores. Ningún remoto publicado, cuenta creada ni telemetría habilitada.
