# WP2.7 / WP2.3 — Modelo real, herramienta aislada y RTX 2050

Fecha: 7 de noviembre de 2026, Costa Rica. Biblioteca evaluada: `e426aa9d4a`; extensión del smoke integrado en `e33d48a3c5` con hooks normales. Sin push. Dos intentos, ambos conservados; no se modifica la app ni el home del usuario.

## Resultado observado

En un perfil `dsh web` temporal autenticado, el `ModelDriver` registrado `alaira-llamacpp` cargó el Nemotron existente en la NVIDIA GeForce RTX 2050 de 4 GB. El segundo intento completó: solicitud del modelo → llamada nativa `run_isolated` → contenedor real → resultado de herramienta → respuesta del modelo → verifier. Hubo dos pasos de modelo, una ejecución CPU durable y seis registros correlacionados de auditoría de evaluación. Contenedor y modelo quedaron descargados, el host cerró con código cero, el rango de procesos terminó vacío y el home temporal se eliminó.

El primer intento devolvió el saludo correcto sin llamar a la herramienta. Su verifier de texto dio pass, pero la comprobación completa dio fail porque exigía observar la ejecución real. No se presenta como éxito de tool calling ni se borra ese resultado. En el segundo intento se pusieron las reglas de uso de herramientas en `system`; no se insertaron llamadas ni resultados ficticios.

| Observación | Intento 1: omitió herramienta | Intento 2: recorrido completo |
|---|---:|---:|
| Preparación hasta Load ready | 39.653 ms | 42.555 ms |
| Evaluación completa | 942 ms | 5.000 ms |
| Pasos de modelo / runs CPU | 1 / 0 | 2 / 1 |
| VRAM antes / cargado / después | 447 / 3.311 / 447 MiB | 234 / 3.099 / 234 MiB |
| Contexto aplicado con readback nativo | 16.384 | 16.384 |
| Límite de salida por solicitud | 1.024 | 1.024 |
| Resultado de herramienta requerido | fail | pass |
| Rango vacío al terminar | sí | sí |

Los tiempos de Load incluyen la preparación del backend; no aíslan cuánto corresponde al hash, lanzamiento o lectura de pesos. Los 5.000 ms incluyen ambas generaciones y el contenedor: no son TTFT ni tokens/s. La diferencia del consumo base entre intentos refleja otros usos gráficos; se compara cada carga con su propio antes/después. Ninguna de estas cifras corresponde a contexto 65.536 o salida 8.192.

## Identidad y condiciones

- Pesos existentes: `Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf`, 6.180.446.208 bytes; SHA-256 registrado `c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612`. Referenciados externamente, sin copiar ni descargar pesos.
- Runtime existente: `b11870-vulkan-05d5b451`; `llama-server.exe` SHA-256 `c93c5e7bd8359878c1aab17d042afdfd7b8be17ccca6aa99fb0e43790674d823`. Node v24.22.1. GPU fijada por nombre, sin fallback integrado silencioso; crecimiento dedicado de VRAM observado por `nvidia-smi`.
- Contexto 16.384, máximo de salida 1.024, temperatura cero y thinking desactivado en el perfil de prueba. Prompt y system exactos conservados en el recibo; no se cambian los ajustes del usuario.
- Runner Docker y misma imagen local fijada de la entrega anterior: sin host mounts, red, GPU ni credenciales. No se descargan imágenes ni se crean cuentas. El perfil conserva telemetría y envío de sesiones apagados.
- Se reservó el archivo de lock GPU propio y se ejecutó el perfil entero dentro de un rango OS administrado. Unload precedió al cierre del perfil en ambos intentos. No se presupone que otros programas ajenos respeten ese lock.

La [guía primaria de NVIDIA](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB/blob/main/README.md), consultada para el segundo intento, recomienda situar las reglas persistentes en system y usar el array nativo de herramientas. Esa recomendación orientó el prompt; no garantiza éxito de todos los modelos o tareas. La fuente del adaptador conserva `tools` y usa `--jinja`. El listener de observación añadido al contexto del probe no capturó nombres (`routedRequestToolNames: []`); no se usa ese listener como prueba del wire. La evidencia positiva es la llamada producida por el driver, su run nativo durable y su resultado verificado.

## Evidencias

- [Primer intento completo, fallido por omisión de tool](WP2.7-Nemotron-mediador-intento1-2026-11-07.json).
- [Segundo intento completo y cierre limpio](WP2.7-Nemotron-mediador-2026-11-07.json).
- [Reserva GPU después del primer Unload](WP2.3-lease-GPU-native-2026-11-07.json): SQLite observada en solo lectura, `state:free`, `epoch:1`, cero claims. Este recibo corresponde al primer home conservado, no al segundo home eliminado.

Los scripts locales del probe y su perfil están en `.runtime/native-evaluation-probe.mjs` y `.runtime/native-evaluation-profile.mjs`; el primer home fallido se conserva privado para diagnóstico. Son utilidades de esta evidencia, con rutas de este equipo; no una interfaz pública de evaluación. El smoke reusable del repositorio permite extender el mismo perfil temporal con patches/checks y un máximo global de cinco solicitudes. Sintaxis, tres límites inválidos y hooks normales aprobados. No se repitió la suite completa ni la compilación de producto porque este incremento solo cambia el helper de prueba; el bundle del mediador ya estaba compilado y se usó sin cambios.

## Qué acredita y qué sigue abierto

Acredita un caso real modelo+herramienta+auditoría y una descarga medible de la RTX 2050 con el lifecycle/ownership actual. La reserva SQLite observada acredita un solo owner participante, no cola GPU multiproceso, recuperación de crashes ni coordinación con otros motores/homes.

No es todavía una baseline agregada y reproducible de la suite ni una medida general de calidad. Hubo cambio de prompt entre intentos, sin repeticiones estadísticas del segundo; los recibos conservan `baseline:false`. `verification.evidenceKind:synthetic` describe el checker de datos existente y no niega que el modelo y el contenedor de la observación exterior fueron reales. No se certifican otros motores, tareas de archivos/Git, Agents/CLI o sesiones generales. Esos pendientes y UI permanecen en WP2.7/G2. RC aplazado, DeepSeek oficial excluido, G1 original y G2–G4 abiertas.

Reversión del helper: revertir únicamente `e33d48a3c5`; conservar los recibos. La ejecución no requiere revertir configuración del usuario. No borrar bases o liberar cuarentenas por interpretar este único caso como garantía global.
