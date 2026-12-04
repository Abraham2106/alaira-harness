# Plan de acción revisado — WP-03 motores locales

Fecha: 2026-10-31. Revisión de plan. No ejecuta pruebas, no modifica paquetes del producto, `TASK-PLAN.md` ni `RELEVO-AGENTES.md`.

Los bloques 3.1, 3.2 y 3.3 de `planificacion/TASK-PLAN.md` siguen en `status: draft`, con `candidate_files`, `commands_planned`, `commands_run` y artefactos vacíos. Ese estado no describe el código actual de `deepseek-harness/packages/host/local-models` ni el panel de `deepseek-harness/packages/client/ui-settings-models`. Esta revisión no cambia esos status.

`idea.md` describe una inversión de dependencias que no está implementada. No es trabajo de este paquete. Solo se nombra como dependencia explícita donde el código actual obliga a pasar por ella.

## Gobierno de esta revisión

- `mode`: revisión de plan, `NO-FICTION`, sin implementación.
- `no_fiction_policy`: una compilación, un Vitest, un instalador o un JSON de inferencia nativa no se reescriben como certificación de otro criterio.
- `scope_out`: descargas de pesos grandes, instalador NSIS, telemetría, envío de sesiones, inversión de dependencias, extraer la cola de `LlamaCppAdapter`.
- `done_policy`: el paquete 3 no se declara completo con este documento.

## Hechos que esta revisión no contradice

- llama.cpp es el camino medido: Nemotron en la NVIDIA GeForce RTX 2050 de 4 GB, excluyendo la gráfica integrada. `planificacion/evidencias/Factory-2026-10-25.md`: Load 36.312 ms, respuesta real 25.644 ms, VRAM 140 → 2958 → 140 MiB tras Unload. Perfil aplicado 65536 / 8192. La misma evidencia dice que esa prueba no llena el contexto ni genera 8192 tokens de salida.
- `AH-CHAT-LOAD-002-P3` conserva el techo 65536 / 8192 tras una entrada efectiva de 38514 tokens. 8192 es techo configurado, no una salida completa probada. No hay una ejecución completa de entrada y salida en esos extremos.
- Ollama v0.40.11 tuvo inferencia nativa en esa GPU. `planificacion/evidencias/Ollama-real-2026-10-25.json`: modelo `alaira-nemotron-e4b-q4`, respuesta «Hola», `context_length` 16384, `size_vram` 2245043158 bytes, `httpStatus` 200. `planificacion/evidencias/Compatibilidad-motores-2026-10-25.md` dice que eso no certifica el recorrido de chat de Harness ni el Load/Unload persistente.
- Los controles persistentes de Ollama y QVAC dentro de Harness están compilados. `planificacion/evidencias/Entrega-local3-2026-10-25.md`: no se ejecutaron suites nuevas; compilar no certifica esas integraciones. El usuario pidió no ejecutar más tests en esa entrega.
- QVAC y Ollama usan 16384 por defecto en la entrega. Está en `deepseek-harness/packages/bundle/web-app/cordis.patch.yml` (`qvacContextWindow`, `ollamaContextWindow`) y en el README del paquete. La frase del README que atribuye a QVAC un contexto de 4096 no es el valor de esa entrega.
- QVAC está fijado a CPU: `qvacDevice: cpu` en ese mismo patch. Su integración no garantiza elegir la RTX y excluir la integrada. No se planifica como acelerado por GPU.
- Telemetría y envío de sesiones permanecen apagados. Este plan no propone descargas de pesos grandes ni un instalador.

## 1. Criterios cubiertos y abiertos

### 3.1 Adaptador y gestión de Ollama

Criterio de `TASK-PLAN.md`: detectar instalación o servicio, instalar la versión oficial verificada cuando se solicite, iniciar y detener solo la instancia gestionada, diagnóstico, listar modelos, endpoint de loopback, versión visible, catálogo y estado reales, no detener un servicio que Alaira no creó, y desactivar funciones cloud de la instancia gestionada si la versión lo admite. La verificación pedida incluye máquina sin Ollama, instalación existente, puerto ocupado, versión incompatible, streaming, cancelación y una tool call real.

| Criterio | Situación | Fuente |
| --- | --- | --- |
| Inferencia nativa en la RTX 2050 con Nemotron Q4_K_M ya importado | Cubierto para esa llamada nativa, no para Harness | `Ollama-real-2026-10-25.json`, fila Ollama de `Compatibilidad-motores-2026-10-25.md` |
| Versión 0.40.11 observada en esa llamada | Cubierto en el JSON nativo. No hay evidencia de que el panel la mostrara en un recorrido certificado | Mismo JSON |
| Contexto usado en esa llamada: 16384 | Cubierto para esa llamada. No acredita 65536 ni 8192 | Mismo JSON, `context` y `resident.models[0].context_length` |
| Código que distingue proceso propio y ajeno, y que `stop()` lanza si el proceso no es hijo de `OllamaLifecycle` | Implementado, no certificado de punta a punta | `deepseek-harness/packages/host/local-models/src/engines.ts` |
| `start()` reutiliza un servidor que ya responde en `11434` y no lo mata | Implementado, no certificado | `engines.ts`, método `start` |
| Endpoint fijo `http://127.0.0.1:11434`; otro valor rechaza el arranque del plugin | Implementado en código. No hay prueba registrada de puerto ocupado ni de versión incompatible | `src/index.ts` |
| `OLLAMA_NO_CLOUD=1` solo en el proceso que este plugin engendra. El catálogo filtra nombres con `cloud` y `load` rechaza modelo remoto | Implementado para el hijo propio. No hay evidencia de que las funciones cloud quedaran apagadas en un servidor real | `engines.ts`, `src/index.ts` (`ollamaState`), `src/ollama-chat-runtime.ts` |
| Load persistente con `/api/ps` y `keep_alive`, Unload con `keep_alive: 0`, y rechazo si la GPU fijada no está en un proceso propio | Implementado. `Compatibilidad-motores-2026-10-25.md` lo deja fuera de lo certificado. `Entrega-local3-2026-10-25.md` impide usar la compilación como certificación | `ollama-chat-runtime.ts`, `Entrega-local3-2026-10-25.md` |
| Streaming, cancelación y tool call real dentro de Harness | Abierto. El arreglo `capabilities` del JSON nativo incluye `tools`; eso es el anuncio del modelo, no una herramienta ejecutada por Harness | `Ollama-real-2026-10-25.json` |
| Windows sin Ollama, instalación existente antes de instalar, puerto ocupado, versión incompatible, instalación cancelable sin duplicar | Abierto. No hay evidencia de esas ramas en los documentos leídos | Criterio 3.1; `commands_run: []` en el bloque draft |

### 3.2 Adaptador y gestión de QVAC

Criterio: ejecución real con versión fijada; streaming, cancelación y herramientas comprobadas por separado; limitación explícita si el motor o el modelo no admite herramientas; no fingir compatibilidad por tener un endpoint. La verificación pedida incluye instalación limpia, actualización, prueba CPU/GPU, carga y descarga de memoria, fallo de addon nativo y modelo no soportado.

| Criterio | Situación | Fuente |
| --- | --- | --- |
| Sonda nativa y estado Available en el perfil web, con plazo de 60000 ms | Cubierto para la sonda y el estado. Importar el módulo no marca listo | `planificacion/evidencias/QVAC-readiness-2026-10-24.md` |
| Inferencia nativa del TinyStories de 1,2 MB: 12 deltas de texto y fin por `max-tokens` | Cubierto solo para ese modelo y ese texto. No certifica modelos instruct ni herramientas | Misma evidencia y fila QVAC de `Compatibilidad-motores-2026-10-25.md` |
| Vitest del adaptador 6/6 y `tsc --noEmit` de ese día | Cubierto como prueba de adaptador del 2026-10-24. No sustituye la inferencia ni certifica los controles posteriores de local.3 | `QVAC-readiness-2026-10-24.md`, `Entrega-local3-2026-10-25.md` |
| SDK 0.22.0 dentro del instalador local.3 | El instalador lo incorpora. No es una instalación limpia ni una certificación funcional | `Entrega-local3-2026-10-25.md` |
| Dispositivo de la entrega: CPU | Cubierto como configuración. No hay medición que lo presente en GPU, y no debe haberla en este plan | `cordis.patch.yml`, `idea.md`, `Entrega-local3-2026-10-25.md` |
| Load/Unload persistente por chat, `getLoadedModelInfo`, cancelación de una generación | Código presente en `src/qvac-adapter.ts`. Abierto: la evidencia del 2026-10-24 dice que no certifica Load/Unload persistente. No hay cancelación registrada | `qvac-adapter.ts`, `QVAC-readiness-2026-10-24.md` |
| Herramientas comprobadas, o limitación explícita cuando no existen | Abierto. El adaptador traduce `toolCall` si el SDK lo emite. No hay una tool call real ni una negativa comprobada | Criterio 3.2 |
| Instalación limpia, actualización, fallo de addon, modelo no soportado, prueba GPU | Abierto. GPU queda fuera de alcance. La instalación de QVAC es del entorno: `POST /engine/install` rechaza QVAC | `src/index.ts` |
| `POST /engine/stop` responde que QVAC descarga después de cada petición | Texto de ruta vigente y en tensión con los handles persistentes de `qvac-adapter.ts` y con la entrega local.3. Ninguno de los dos comportamientos está certificado de punta a punta | `src/index.ts`, `qvac-adapter.ts`, `Entrega-local3-2026-10-25.md` |

### 3.3 Panel unificado de motores

Criterio: tarjetas de estado, instalar/detectar/configurar, versión, endpoint y diagnóstico; contrato común con capacidades por motor; un estado no disponible no aparenta instalación exitosa; instalación cancelable; salud real; selección de motor asociada al modelo y persistente. La verificación pedida es instalar, reiniciar, recuperar estado, varios motores, error de instalación y reintento sin duplicados. El MVP del bloque admite cerrar la tarea con solo 3.1 si QVAC queda marcado pendiente.

| Criterio | Situación | Fuente |
| --- | --- | --- |
| Vista de motores dentro de Ajustes, con estado, versión, dispositivo, progreso de instalación y cancelación para Ollama y llama.cpp | Implementada. No hay recorrido certificado después de local.3 | `src/client/LocalEnginePanel.tsx`, `src/client/LocalModelsSection.tsx` |
| Parar solo si `ownedProcess` es verdadero. QVAC no tiene botón de instalación ni de parada de proceso | Implementado en la UI y en las rutas. No certificado | `LocalEnginePanel.tsx`, `src/index.ts` |
| Salud real de llama.cpp en la RTX 2050, con Load y liberación de VRAM | Cubierta para ese motor y Nemotron. No cierra el panel de varios motores | `Factory-2026-10-25.md`, `Carga-GPU-2026-10-24.md` |
| QVAC Available en el perfil del 2026-10-24 | Cubierto para la sonda de ese día. No acredita el panel posterior a los controles persistentes | `QVAC-readiness-2026-10-24.md` |
| Endpoint visible, reinicio de la app, persistencia de la selección motor+modelo, instalación fallida que no parece éxito, reintento sin duplicados | Abierto. El panel muestra versión, dispositivo y error; en el código leído no muestra el endpoint. Las capturas 01–06 no acreditan aceptación visual | Criterio 3.3, `TASK-PLAN.md` sección de corrección visual del 2026-10-24 |
| Contrato común de capacidades | Abierto. Cada motor arma un objeto distinto en `src/index.ts`. La inversión de `idea.md` no está hecha y no se convierte en tarea de este paquete | `idea.md`, `src/index.ts` |

### 3.4 llama.cpp — el plan original no lo numera

El WBS de WP-03 nombra 3.1 Ollama, 3.2 QVAC y 3.3 panel. llama.cpp ya es el motor medido y el camino de chat por defecto del README. Se registra aquí como 3.4 para no dejarlo fuera del paquete ni tratarlo como trabajo nuevo.

| Criterio observado | Situación | Fuente |
| --- | --- | --- |
| Load, respuesta de chat y VRAM 140 → 2958 → 140 MiB en la RTX 2050, integrada excluida | Cubierto para Nemotron Q4_K_M, llama.cpp b11870, Vulkan | `Factory-2026-10-25.md` |
| Carga, suspensión, reactivación y Unload; stories260K solo como recuperación a caché F16 | Cubierto en el alcance de `Compatibilidad-motores-2026-10-25.md`. stories260K no certifica uso como asistente | Misma tabla y `Carga-GPU-2026-10-24.md` |
| Techo 65536 / 8192 ejecutado de punta a punta en esos extremos | Abierto. P3 midió una entrada de 38514 tokens y mensajes cortos. Factory lo dice con esas palabras | `TASK-PLAN.md` P3, `Factory-2026-10-25.md` |
| Herramientas | Abierto. `src/model-factory.ts` fija `toolCalling: 'unverified'`. Factory no infiere herramientas desde el nombre del archivo | `Factory-2026-10-25.md` |
| Cola compartida como contrato estable | No lo es. Vive en `LlamaCppAdapter` (`src/llama-adapter.ts`). Ollama y QVAC entran por `control` y `controlStream`. `idea.md` pide extraerla; este paquete no lo hace | `idea.md`, `src/index.ts` |

## 2. Plan de acción

Orden: 3.1, después 3.2, después 3.3, y 3.4 sin cambio de producto. Cada tarea tiene una sola acción siguiente. La verificación de la columna «demostraría» no se ha ejecutado en esta revisión. La instrucción de la entrega local.3 de no correr más tests sigue vigente hasta que se autorice expresamente; este plan no la levanta.

### 3.1 — Observar propiedad del proceso y no actuar sobre un Ollama ajeno

Acción siguiente: en el perfil ya abierto, leer el snapshot `GET /api/alaira/local-models` y registrar `ownedProcess`, `processId`, versión y si `11434` responde. No llamar a `POST /engine/stop`, no lanzar `winget` y no instalar.

Rama única según ese dato:

- Si `ownedProcess` es falso y el puerto responde, un Load del modelo ya importado `alaira-nemotron-e4b-q4` solo para capturar el error de `ollama-chat-runtime.ts` («Ollama is running outside Alaira…»). El PID ajeno debe seguir vivo. No obedecer el texto del error deteniendo ese servidor.
- Si `ownedProcess` es verdadero, el mismo Load desde Harness, una respuesta en streaming por el chat de Harness, y Unload hasta ausencia en `/api/ps`, con VRAM antes, durante y después.

Archivos probables, solo si una rama obliga a un defecto ya visto: `deepseek-harness/packages/host/local-models/src/engines.ts`, `src/ollama-chat-runtime.ts`, `src/index.ts`. Esta acción de observación no los edita.

Verificación que sí demostraría el criterio: proceso propio frente a ajeno con PID, error visible sin matar al ajeno, o Load/Unload de Harness con `/api/ps` y VRAM. Streaming y cancelación quedan para una pasada posterior; una tool call real solo cuenta si Harness ejecuta la herramienta y se observa el resultado.

No usar como sustituto: `Ollama-real-2026-10-25.json`, el arreglo `capabilities` con `tools`, `size_vram` aislado, Vitest de transporte, `tsc`, la compilación de local.3, ni el instalador de 581.010.712 bytes.

### 3.2 — Load persistente y cancelación en CPU, con el TinyStories ya presente

Acción siguiente: con `qvacDevice` dejado en `cpu`, cargar por el recorrido de chat de Harness el TinyStories de 1,2 MB que ya usó `QVAC-readiness-2026-10-24.md`, confirmar residencia con `getLoadedModelInfo` si el runtime la expone, y cancelar una generación. Si el runtime no expone `getLoadedModelInfo`, el resultado de esta acción es el error explícito «persistent chat loading is unavailable», no un cambio de dispositivo.

Archivos probables: `src/qvac-adapter.ts`, `src/index.ts`, `deepseek-harness/packages/bundle/web-app/cordis.patch.yml`. No cambiar `qvacDevice`.

Ese Load pasa por `llama.control` y, en `POST /activate` de QVAC, el código actual llama a `llamaRuntime.stop()` y a `ollamaChat.unload()` sin argumentos. `unload()` sin modelo solo recorre modelos que este controlador haya cargado en memoria. Aun así, la parada de llama.cpp es un efecto del código actual, no una prueba de GPU de QVAC. Registrar la VRAM aparte y no atribuir una lectura plana de la RTX a QVAC.

Verificación que sí demostraría el criterio: handle o error de introspección, motivo de cancelación, y `device` efectivo `cpu`. Herramientas siguen abiertas hasta una tool call real o una negativa explícita comprobada en esa combinación.

No usar como sustituto: sonda Available, 6/6 de Vitest, 12 deltas sin cancelación, presencia del SDK 0.22.0 en el instalador, `/fit` orientativo, ni una lectura de `nvidia-smi`.

### 3.3 — Contrastar el snapshot vivo con las reglas del panel, sin instalar

Acción siguiente: con el mismo `GET /api/alaira/local-models`, comparar cada motor con `engineStatus()` de `LocalEnginePanel.tsx`: `available`, `installed`, `pending`, `residency`, `ownedProcess`, `version`, `deviceName`, `error`. Comprobar que QVAC no se etiqueta como GPU y que un motor no disponible no usa el estado de instalación exitosa. No pulsar instalar, no reiniciar el instalador y no dar por cerrada la selección persistente.

Archivos probables: `deepseek-harness/packages/client/ui-settings-models/src/client/LocalEnginePanel.tsx`, `LocalModelsSection.tsx`, y el `GET` armado en `src/index.ts`.

Verificación que sí demostraría el criterio, y que esta acción todavía no es: reiniciar la aplicación, recuperar la selección motor+modelo del chat, provocar un fallo de instalación y reintentar sin un segundo proceso de instalación. Hace falta el recorrido real de la vista. Las capturas 01–06 no sirven.

No usar como sustituto: compilación de Vite, lanzador C#, typecheck, ni el hecho de que la tarjeta de llama.cpp ya tenga evidencia de VRAM.

El cierre de «varios motores» espera la evidencia de 3.1 y 3.2. El MVP del bloque permite marcar QVAC pendiente y seguir solo con Ollama; con el código actual la tarjeta de llama.cpp ya existe y no se esconde. Marcar QVAC pendiente no autoriza mostrarlo como listo ni como GPU.

### 3.4 — No repetir la medición ya hecha

Acción siguiente: ninguna sobre el producto. Conservar `Factory-2026-10-25.md` como evidencia del Load, la respuesta y la VRAM de Nemotron. No lanzar una generación de 65536 de entrada y 8192 de salida para «completar» Ollama, QVAC o el panel. No cambiar `toolCalling` de `unverified` sin una tool call real. No mover la cola fuera de `LlamaCppAdapter`.

Verificación que ya demostró su tramo: Load 36.312 ms, respuesta 25.644 ms, VRAM 140 → 2958 → 140 MiB, dispositivo fijado por nombre a la RTX 2050.

No usar como sustituto de 3.1–3.3, ni de los extremos del techo: las 89 pruebas anteriores a local.3, la compilación 7/7, ni los mensajes cortos de P3.

## 3. Dependencias

```text
3.4 llama.cpp (medido: Load, respuesta, VRAM)
        │  la cola vive aquí; no es contrato
        ▼
3.1 Ollama ──observa propiedad──► no detiene un servidor ajeno
        │
        │  Load de Harness exige proceso propio si la GPU está fijada
        ▼
3.2 QVAC CPU ──el activate actual para llama.cpp y descarga Ollama
        │         por la cola de LlamaCppAdapter
        ▼
3.3 panel ──puede leer las tres tarjetas ya
            └── no cierra «varios motores» sin la evidencia de 3.1 y 3.2
```

- 3.3 lee los tres motores en un solo `GET`. Puede mostrar la tarjeta de llama.cpp sin esperar a certificar Ollama o QVAC. No puede declararse completo en «salud real de varios motores» con solo esa tarjeta.
- El bloque canónico dice que 3.3 depende de 3.1 y 3.2, y que el MVP admite 3.1 con QVAC pendiente. Se mantiene. 3.4 no bloquea ese MVP y tampoco lo sustituye.
- Ollama y QVAC no se llaman entre sí. Se coordinan dentro de `llama.control` / `llama.controlStream` en `src/index.ts`. `ChatResidency` importa `LlamaCppAdapter` y `LlamaCppPool` (`src/chat-residency.ts`). Eso es dependencia de implementación. Certificar Load de Ollama o QVAC puede hacerse por ese camino. No hace falta la inversión de `idea.md` para observar `ownedProcess`, cancelar en CPU o contrastar el panel.
- `OllamaChatRuntime` toma `pinnedGpuName` de `config.llamaDevice` y el idle de `config.llamaIdleSeconds`. Cambiar el dispositivo de llama.cpp cambia el anclaje de Ollama. Una prueba de 3.1 no debe modificar ese valor.
- `POST /engine/install` y `POST /engine/stop` aceptan `ollama` y `llamacpp`. QVAC queda fuera de esas rutas. El panel solo muestra parar cuando `ownedProcess` es verdadero.
- La factory de perfiles (`src/model-factory.ts`) apunta a llama.cpp. No certifica perfiles Ollama ni QVAC. No se extiende en la acción siguiente.
- GGUF multipartes sigue pendiente en `Compatibilidad-motores-2026-10-25.md`. No es la acción siguiente de este paquete y exigiría trabajo de descarga que este plan excluye.

## 4. Riesgos

- No detener un Ollama ajeno. `stop()` ya lanza si no hay hijo propio, y `dispose()` solo mata `this.owned`. El riesgo está en el operador: el error de Load pide detener el servidor externo. El turno que ejecute 3.1 no lo hace. `unload(modelo)` con nombre explícito sí envía `keep_alive: 0` a quien responda en `11434`; la acción siguiente no usa esa forma contra un modelo que este proceso no haya cargado.
- No presentar QVAC como GPU. El tipo admite `'gpu'`, el patch de entrega está en `cpu`, y la integración no garantiza la RTX frente a la integrada. Una VRAM plana durante una prueba QVAC no es aceleración.
- No fingir herramientas no comprobadas. No valen el campo `capabilities` de Ollama, un endpoint que acepte `tools`, la traducción de `toolCall` en `qvac-adapter.ts`, ni `toolCalling: 'unverified'` presentado como soporte.
- No tratar la cola de llama.cpp como contrato estable. Sigue siendo un detalle de `LlamaCppAdapter`. Orden, cancelación y el hecho de que un activate de otro motor pare llama.cpp son comportamiento actual, no API congelada. Extraerla es la idea de `idea.md`, fuera de este paquete.
- No tomar el draft de 3.1–3.3 como inventario del código, ni la compilación local.3 como cierre.
- No prometer el techo 65536 / 8192 como recorrido completo de entrada y salida.
- Colisión de puerto: si `11434` está ocupado por un Ollama ajeno, `start()` no engendra otro proceso. Forzar una segunda instancia quedaría fuera de esta acción.
- `OLLAMA_NO_CLOUD=1` no se aplica a un servidor que Alaira no engendró. No afirmar que ese servidor tiene la nube apagada.
- La cancelación de un instalador de Ollama no deshace un instalador que ya confirmó cambios (`engines.ts`). Este plan no llega a esa instalación.
- Reiniciar o activar QVAC por la ruta actual descarga el proceso de llama.cpp. No reutilizar después la VRAM de Factory como si Unload no hubiera ocurrido.

## 5. Qué no hacer en el siguiente turno

- No implementar código y no editar paquetes del producto.
- No editar `planificacion/TASK-PLAN.md` ni `RELEVO-AGENTES.md`. No pasar 3.1–3.3 de `draft` a `ready`, `approved` o `done` con esta revisión.
- No ejecutar las verificaciones de la sección 2 mientras siga vigente la instrucción de no correr más tests. Este documento no la levanta.
- No empezar la inversión de dependencias de `idea.md` ni extraer la cola de `src/llama-adapter.ts`.
- No descargar pesos grandes, no invocar `winget`, no construir ni lanzar el instalador NSIS.
- No activar telemetría ni envío de sesiones.
- No llamar a `POST /engine/stop` sobre un Ollama cuyo PID no sea el hijo de `OllamaLifecycle`. No matar un servidor ajeno aunque el error de Load lo sugiera.
- No poner `qvacDevice` en `gpu` ni describir QVAC como acelerado por la RTX 2050.
- No marcar herramientas, streaming o cancelación como comprobados a partir del JSON nativo de Ollama, de los 12 deltas de TinyStories, de Vitest o de la compilación.
- No repetir la carga medida de Nemotron en llama.cpp ni una corrida completa 65536 / 8192 como sustituto de 3.1, 3.2 o 3.3.
- No usar las capturas 01–06 ni el EXE `dist/Alaira-Harness-0.2.1-rc.3-local.3-Setup.exe` como aceptación del panel.

## Orden recomendado y huecos que bloquean el paquete

Orden: 3.1 (propiedad del proceso, sin detener un Ollama ajeno), 3.2 (Load y cancelación de QVAC en CPU con el TinyStories ya presente), 3.3 (snapshot vivo contra el panel, sin instalar). 3.4 no tiene acción de producto.

Tres huecos que impiden declarar el paquete 3 completo:

1. El recorrido de Ollama dentro de Harness. Sigue abierto el criterio de instancia propia frente a ajena, el Load/Unload persistente, el streaming, la cancelación y una tool call real. La inferencia nativa de `planificacion/evidencias/Ollama-real-2026-10-25.json` no los cubre, como ya dice `planificacion/evidencias/Compatibilidad-motores-2026-10-25.md`.
2. Las capacidades de QVAC que el criterio 3.2 pide comprobar una a una. Solo hay texto del TinyStories en CPU, sonda y Available en `planificacion/evidencias/QVAC-readiness-2026-10-24.md`. Faltan cancelación, herramientas o su negativa explícita, y Load/Unload persistente. El dispositivo de entrega es `cpu` en `deepseek-harness/packages/bundle/web-app/cordis.patch.yml`.
3. La salud real del panel para más de un motor. `LocalEnginePanel.tsx` existe, pero no hay evidencia de reinicio, selección persistente, instalación cancelada sin duplicados, ni de que un motor no disponible deje de parecer instalado. `POST /engine/stop` de QVAC además contradice, en el texto, los handles persistentes, y esa contradicción no está resuelta con una ejecución. La compilación descrita en `planificacion/evidencias/Entrega-local3-2026-10-25.md` no cierra este hueco.
