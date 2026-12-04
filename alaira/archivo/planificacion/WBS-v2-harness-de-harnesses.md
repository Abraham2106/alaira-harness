# WBS v2 — Alaira como harness de harnesses (manager + workers en worktrees)

## Alcance vigente — 4 de noviembre de 2026

El usuario aceptó manualmente el funcionamiento del modelo local tras conversar y descargar/cargar el modelo. Esta aceptación no añade mediciones nuevas de VRAM ni benchmarks. La validación del proveedor DeepSeek oficial queda excluida por instrucción expresa; se conserva su código y la atribución MIT. RC permanece aplazado y desactivado. Para la entrega de ola 1 sin RC, los únicos pendientes son seguridad de evaluaciones y operación de auditoría; no reabrir los recorridos locales ya aceptados. Esto no cierra las olas 2–4 ni la G1 original.


Fecha: 3 de noviembre de 2026. Estado: borrador. Fuente de componentes: diagrama de arquitectura del 3 de noviembre. Specs: [docs/specs/00-indice.md](../docs/specs/00-indice.md). Diagnóstico: [docs/specs/00-estado-actual.md](../docs/specs/00-estado-actual.md).

`TASK-PLAN.md` sigue siendo el registro de estado; el manager copia allí cada paquete al lanzarlo.

Instrucción vigente posterior del usuario: ejecución directa por este agente, sin subagentes. El reparto manager/Luna que sigue describe el plan anterior y no autoriza nuevas delegaciones. Se mantiene íntegro el alcance de olas0–4, los requisitos de las puertas y la preservación de los lanes ajenos. Snapshot completado en `alaira/main` con `2b6f6945ab` y `7d10d08da4`; cualquier referencia inferior a falta de rama/autorización es histórica y no bloquea el trabajo local ya autorizado.

## 1. Modelo de trabajo

Un **agente manager sin escritura de código** y workers **GPT-6 Luna High**, según la instrucción vigente del usuario del 3 de noviembre de 2026. El alcance comprende todas las olas0–4. `TASK-PLAN.md` conserva el estado canónico.

**Manager** (un solo agente, en la carpeta principal `deepseek-harness`):

- Crea y elimina worktrees y ramas.
- Escribe el brief de cada worker y lo lanza.
- Es el único que integra archivos compartidos (§5) y hace merge a `alaira/main`; un worker Luna prepara también sus correcciones de código en una rama aislada.
- Revisa el diff de cada worker, corre los checks de merge (§7) y decide aceptar, pedir corrección o descartar.
- Mantiene `TASK-PLAN.md` y el lock de GPU.

**Workers** (exclusivamente subagentes Luna High):

- Modelo `gpt-6-luna`, razonamiento `high`, tanto para implementación como para tareas mecánicas y revisión.
- No usar Cursor/Composer ni otros modelos. El manager redacta instrucciones, revisa y coordina; no escribe código ni sus correcciones.
- Cada worker trabaja en **un** worktree y **un** paquete de trabajo. No sale de su worktree.
- Entrega: commits en su rama, lista de archivos cambiados, comandos que ejecutó con su resultado y, si hace falta tocar un archivo compartido, la fila o el cambio exacto que el manager debe aplicar.
- Si se bloquea, se detiene y lo reporta; no amplía el alcance por su cuenta.

Ciclo por paquete: el manager escribe el brief, el worker implementa y prueba en su worktree, el manager revisa e integra. Como máximo dos rondas de corrección; después el manager reasigna el paquete a otro Luna High. Los workers reportan en bloques propios de TASK-PLAN; no se crean contratos adicionales de reporte.

### Brief de worker (plantilla)

```text
Paquete: WP-x.y — <título>
Spec: docs/specs/NN-*.md (leer completa antes de empezar)
Worktree: C:\ah\wt\<lane>   Rama: lane/<lane>   Puerto: <puerto>   DSH_HOME: C:\ah\homes\<lane>
Puedes editar: <rutas>
No toques: archivos de la §5 del WBS, packages/core/**, cualquier ruta fuera del worktree
GPU: <no | sí, tomar C:\ah\gpu.lock antes de arrancar un motor>
Hecho cuando: <criterios de aceptación de la spec>
Checks a correr: <typecheck y tests de los paquetes tocados>
Entrega: commits en la rama + resumen (archivos, comandos y resultados, cambios pedidos al manager, pendientes)
```

## 2. Antes de empezar

1. **Rama base.** Hoy `deepseek-harness` está en HEAD separado (`1f81c047fc`), sin ramas y con 187 rutas sin commit. Un worktree parte de un commit: si se crea ahora, **no tendrá el trabajo de Alaira**. Hace falta tu autorización para crear `alaira/main` y hacer commit del estado actual.
2. **Specs.** Cada paquete arranca cuando su spec está escrita. Las specs 01, 03 y 04 bloquean la ola 0; el resto se escribe en paralelo durante la ola 1.

## 3. Ramas y worktrees

- **Integración:** `alaira/main`, solo con merges del manager.
- **Lanes:** `lane/<id>-<nombre>`, creadas desde el último tag de puerta (`G0`, `G1`, …).
- **Rutas:** `C:\ah\wt\<lane>`, cortas y fuera de OneDrive, por el límite de longitud de rutas de Windows dentro de `node_modules`.
- **Dependencias:** `pnpm install` por worktree, con el store compartido. Antes de abrir más de cuatro worktrees, medir en la ola 0 cuánto ocupa uno con build.
- **Sincronización:** tras cada puerta, el manager hace `merge alaira/main` en los lanes vivos (no rebase).
- **Concurrencia:** tandas de hasta4 workers; el entorno actual admite3 simultáneos más el manager, dejando el cuarto en cola. Una sola ejecución GPU y ninguna compilación redundante para aparentar avance.

```powershell
# una vez, con autorización
git -C deepseek-harness switch -c alaira/main
git -C deepseek-harness add -A
git -C deepseek-harness commit -m "chore(alaira): snapshot del fork sobre upstream 0.2.1-rc.3"

# al cerrar una puerta
git -C deepseek-harness tag G0

# por lane
git -C deepseek-harness worktree add C:\ah\wt\L2-motores -b lane/L2-motores G0

# al terminar el lane
git -C deepseek-harness worktree remove C:\ah\wt\L2-motores
```

El snapshot conviene dividirlo en commits por área (paquetes nuevos de Alaira, cambios a paquetes upstream, UI y marca, empaquetado, docs). Antes de añadir, verificar que `.gitignore` excluye `.dsh-home*`, pesos, logs y salidas de build.

## 4. Olas y lanes

Enmienda de entrega posterior del usuario: RC se aplaza para otras etapas; la entrega inmediata es base local + APIs y policy/auditoría local. WP1.5 y sus dependencias remotas se conservan pendientes, con el plugin apagado y sin bloquear trabajo independiente. La puerta G1 original no se considera satisfecha por esta entrega parcial; no borrar ni sustituir su aceptación remota.

```mermaid
flowchart LR
    subgraph W0["Ola 0 — manager + Luna secuencial"]
        A["0.1 snapshot"] --> B["0.2 smoke"] --> C["0.3 contratos"] --> D["0.4 driver falso"]
    end
    subgraph W1["Ola 1 — MVP"]
        L2["L2 motores locales"]
        L3["L3 APIs"]
        L4["L4 policy + auditoría"]
        L5["L5 remote control"]
    end
    subgraph W2["Ola 2"]
        L7["L7 UI"]
        L8["L8 QVAC/Ollama/LM Studio"]
        L9["L9 scheduler + contexto"]
        L10["L10 drivers CLI"]
        L11["L11 task-suite"]
    end
    subgraph W3["Ola 3"]
        L12["L12 superficies + perfil"]
        L13["L13 prompts/tools/guards"]
        L14["L14 marks + ledger exp."]
        L15["L15 subagentes verificadores"]
    end
    subgraph W4["Ola 4 — flag apagado"]
        L16["L16 compuerta"]
        L17["L17 proponente"]
        L18["L18 bucle + panel"]
    end
    W0 -->|G0| W1 -->|G1| W2 -->|G2| W3 -->|G3| W4 -->|G4| FIN["listo"]
```

Los lanes parten de la puerta anterior y respetan las dependencias explícitas del índice/specs. En ola2, L11 puede preparar catálogo/verifiers temprano, pero integra runs y mide baseline después de L9/spec13. En ola3, L13 espera al manifiesto3.1 de L12; marks24 consume08/22 y no depende de subagentes23. No declarar independencia cuando existe ese vínculo.

### Ola 0 — base (manager coordina, Luna implementa)

Integración secuencial por el manager; la implementación corresponde a Luna en worktree aislado. El manager no escribe código en la carpeta principal ni sobre lanes ajenos.

| WP | Qué | Spec | Tamaño | Hecho cuando |
|---|---|---|---|---|
| 0.1 | Snapshot del fork en `alaira/main` | 01 | S | `git status` limpio; commits por área sobre `1f81c047fc`; nada de homes, pesos ni logs |
| 0.2 | Smoke de la base congelada (`scripts/alaira-native-smoke.mjs`) | 01 | M | Arranca el perfil web con home temporal, comprueba telemetría apagada en dump-config, lista motores, y con GPU carga un GGUF existente, responde y descarga |
| 0.3 | Contratos del kernel (`packages/alaira/kernel-contracts`) | 03 | M | Tipos `ModelDriver`, `AgentDriver`, tool, eventos y auditoría, más una suite de conformidad ejecutable contra cualquier driver |
| 0.4 | Driver falso (`packages/test-support/driver-fake`) | 04 | S | Pasa la suite de conformidad con guiones de éxito, error, cancelación y timeout |

El driver falso solo sirve para tests: ningún paquete se da por terminado con evidencia exclusiva del driver falso.

Decisión de ubicación de WP0.2: el smoke es una utilidad que lanza el perfil web soportado; no necesita otro paquete/plugin ni otro launcher de aplicación. `scripts/alaira-native-smoke.mjs` conserva todos los checksS01-1..6 de spec01, no representa una reducción de cobertura y no instala ni descarga pesos.

Puerta **G0**: los cuatro integrados y tag `G0`. A partir de aquí la 0.3 y la 0.4 permiten trabajar en paralelo, porque todos prueban contra la misma suite.

Workers Luna High de specs pueden preparar documentación en paralelo, sin worktree de código y con rutas asignadas exclusivamente en `docs/specs/`. Los cambios de implementación conservan su worktree aislado.

### Ola 1 — MVP (4 workers)

| Lane | Worktree / rama | Paquete | Spec | Tamaño | GPU | Puerto |
|---|---|---|---|---|---|---|
| L2 | `C:\ah\wt\L2-motores` / `lane/L2-motores` | 1.1 Contrato `LocalEngineDriver` completo, cola común fuera de `LlamaCppAdapter`, `ChatResidency` sin imports concretos, llama.cpp pasando la suite | 05 | L | sí | 3110 |
| L3 | `C:\ah\wt\L3-apis` / `lane/L3-apis` | 1.2 OpenRouter y DeepSeek como `ModelDriver`, tope de coste, fixtures de streaming grabados | 06 | M | no | 3120 |
| L4 | `C:\ah\wt\L4-policy` / `lane/L4-policy` | 1.3 Política por origen (local, remoto, evaluación) y clases de tools peligrosas; 1.4 log de auditoría append-only | 07, 08 | M + M | no | 3130 |
| L5 | `C:\ah\wt\L5-remote` / `lane/L5-remote` | 1.5 Bind a la IP de Tailscale, token propio, ACL, aprobación remota de tools peligrosas, todo auditado | 10 | L | no | 3140 |

L5 trabaja contra los contratos de G0. Cuando L4 se integra, el manager hace merge de `alaira/main` en L5 antes de revisarlo.

Mientras corre la ola, el manager redacta la spec 09 de seguridad y lanza workers de specs para las olas 2 a 4.

Puerta **G1 (MVP)**:
- smoke verde con llama.cpp real;
- llama.cpp y OpenRouter pasan la misma suite que el driver falso;
- Remote Control solo accesible por Tailscale, con token, ACL, aprobación y auditoría.

### Ola 2 — kernel completo, drivers restantes y batería

| Lane | Rama | Paquete | Spec | Tamaño | GPU |
|---|---|---|---|---|---|
| L7 | `lane/L7-ui` | 2.1 Selección de drivers, estado de Remote Control, panel de linaje vacío detrás del flag | 11 | M | no |
| L8 | `lane/L8-motores2` (reutiliza el worktree de L2) | 2.2 QVAC, Ollama y LM Studio sobre el contrato | 12 | M | sí |
| L9 | `lane/L9-kernel` | 2.3 Runs durables para trabajo largo y cola de GPU con prioridad del usuario; 2.4 parámetros de contexto expuestos al userland | 13, 14 | L + S | no |
| L10 | `lane/L10-cli` | 2.5 Contrato común de CLI (versión fijada, parser único, fixtures); después 2.6a Claude Code + Codex, 2.6b Cursor, 2.6c OpenCode | 15, 16 | M + 3×M | no |
| L11 | `lane/L11-suite` | 2.7 Batería propia con verifiers deterministas, controles negativos y entorno desechable | 22 | L | sí (línea base) |

L10 hace primero el contrato común con un worker. Después puede preparar adaptadores en lanes separados mediante documentación oficial y recursos públicos. No se crean cuentas ni se inventan fixtures grabados; la ejecución live solo usa instalaciones/accesos existentes autorizados. Un proveedor sin acceso queda explícitamente no validado, sin cerrar su criterio nativo por un replay o por documentación.

L11 arranca aquí y no en la ola 4 porque es el cuello de botella real: sin verifiers fiables, la compuerta no significa nada.

Puerta **G2**: los CLIs con cuenta pasan la suite con fixtures grabados, y la batería mide una línea base reproducible de un modelo.

### Ola 3 — userland declarado

| Lane | Rama | Paquete | Spec | Tamaño |
|---|---|---|---|---|
| L12 | `lane/L12-superficies` | 3.1 Manifiesto de superficies editables y lista prohibida con aplicación técnica; 3.2 perfil de harness por modelo como overlay con hash | 17, 18 | M + M |
| L13 | `lane/L13-userland` | 3.3 prompts y skills versionados; 3.4 requisitos de tools; 3.5 guards como superficie | 19, 20, 21 | 3×S |
| L14 | `lane/L14-marks` | 3.6 Marks emitidos solo por verifiers y ledger de experimentos | 24 | M |
| L15 | `lane/L15-verificadores` | 3.7 Subagentes verificadores dentro de la tarea, sin autoridad de promoción | 23 | M |

L13 arranca cuando el manifiesto de 3.1 está integrado; no espera a 3.2. Sus partes también se asignan exclusivamente a Luna High.

Puerta **G3**: un perfil por modelo se puede activar y revertir a mano, y un test confirma que un candidato fuera del manifiesto se rechaza.

### Ola 4 — self-improving (flag `alaira.selfImproving.enabled = false`)

| Lane | Rama | Paquete | Spec | Tamaño |
|---|---|---|---|---|
| L16 | `lane/L16-compuerta` | 4.1 Evaluador fijo y splits held-in, held-out y sealed; 4.2 regla Δin ≥ 0, Δho ≥ 0, max > 0, puntero durable a la versión activa y rollback | 25, 26 | L + M |
| L17 | `lane/L17-proponente` | 4.3 Proponente intercambiable (mismo modelo, API o CLI) con entrada y salida en worktree | 27 | M |
| L18 | `lane/L18-bucle` | 4.4 Orquestación de los 5 pasos; 4.5 panel de linaje (el manager integra la parte de UI) | 28, 11 | L + M |

L16 y L17 van en paralelo, y L18 los integra al final.

**Revisión del manager en esta ola:** la compuerta es la pieza que el agente nunca puede tocar. El manager revisa L16 línea por línea y escribe él mismo el test negativo de escritura en superficies prohibidas.

Los candidatos que genere el proponente usan worktrees efímeros propios (`C:\ah\cand\<ronda>-<k>`), que crea y destruye el bucle. Son distintos de los worktrees de desarrollo de este plan.

Puerta **G4**: un ciclo completo con un candidato aceptado y otro rechazado, recuperación tras caída y rollback, todo registrado en el ledger. El test de escritura prohibida debe fallar como corresponde, y el flag queda apagado por defecto.

## 5. Archivos compartidos que solo integra el manager

Un Luna con asignación explícita prepara los cambios de código/configuración en su lane; el manager revisa y los integra. La exclusividad de integración no convierte al manager en implementador.

| Archivo o zona | Motivo |
|---|---|
| `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `package.json` raíz, `tsconfig.*.json` raíz | Cualquier paquete nuevo los toca; se integran al hacer merge |
| `packages/bundle/*/cordis.patch.yml` | Registro de plugins; el worker entrega su fila YAML |
| `packages/core/**` | Upstream; cambios solo con decisión explícita |
| `.dsh-home/cordis.patch.yml` | Preferencias del usuario (telemetría, permisos) |

Además, cada zona tiene un solo lane dueño mientras dura su ola:

| Zona | Dueño |
|---|---|
| `local-models/src/index.ts`, `chat-residency.ts` | L2, después L8 |
| `llm/llm-pi-ai/**` | L3 |
| `sandbox/**`, `interaction/**` | L4 |
| `api/gateway/**`, `api/remote-access/**`, `host/webserver/**` | L5 |
| `client/ui-settings-*/**`, diccionarios de locale | L7 |
| `subagent/**` | L10 |

Para el código nuevo de Alaira se crea un grupo propio, `packages/alaira/<paquete>/`. Así queda aislado del upstream.

## 6. Recursos compartidos

- **GPU:** `C:\ah\gpu.lock` registra el lane, el PID y la hora. Ningún worker arranca llama.cpp ni Ollama sin el lock; si está ocupado, espera o se lo reporta al manager.
- **Puertos:** 3110 en adelante, uno por lane. El 3080 y el 3081 quedan para el usuario.
- **Homes:** `C:\ah\homes\<lane>`, con la telemetría apagada. Nunca se usa `.dsh-home`.
- **Modelos:** solo lectura en `%LOCALAPPDATA%\Alaira\models`, sin descargas nuevas.
- **Credenciales:** van en variables por lane, nunca en el repo. L3 y L10 las necesitan.

## 7. Checks que corre el manager antes de cada merge

- Typecheck y tests de los paquetes tocados, con checks enfocados según `deepseek-harness/AGENTS.md` y sin suite completa.
- Desde G0: la suite de conformidad y el smoke.
- Desde G1: smoke con llama.cpp real bajo el lock, más una comprobación de que la telemetría sigue apagada.
- Por puerta, no por merge: `build:artifacts` + `build:check` del árbol integrado.

## 8. Ruta crítica y paralelismo

Ruta crítica: 0.1 → 0.3 → 0.4 → L2 → G1 → L11 → L14 → L16 → L18.

| Ola | Workers de código a la vez | Workers de specs |
|---|---|---|
| 0 | 1 secuencial, coordinado por manager | 1–2 Luna High |
| 1 | 4 | 1–2 |
| 2 | 4 (L8 sigue a L2) | — |
| 3 | 4 | — |
| 4 | 2, luego 1 | — |

## 9. Decisiones vigentes de ejecución

1. La rama `alaira/main` y un snapshot parcial ya existen; verificar el estado real y completar solo cambios revisados, sin `git add -A`, limpieza destructiva ni pérdida de trabajo ajeno.
2. Preparar y revisar las specs bajo autonomía del manager; su existencia no acredita implementación ni puertas.
3. No formular preguntas rutinarias al usuario ni crear cuentas o remotos. Avanzar con documentación oficial y accesos existentes; conservar explícitas las dependencias externas y validaciones faltantes.
4. La instrucción actual de todas las olas y solo Luna High sustituye las referencias históricas a Composer y a manager implementador. Se preserva el trabajo ya iniciado por otro agente, coordinando cualquier integración.
