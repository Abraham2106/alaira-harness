# Idea: inversión de dependencias para los motores de Alaira Harness

Fecha: 25 de octubre de 2026, Costa Rica.
Estado: propuesta documentada; esta refactorización todavía no está implementada.

## Intención del usuario

Permitir actualizar QVAC y llama.cpp —incluidas nuevas capacidades, extensiones o addons— sin que sus cambios internos se propaguen por todo Harness ni rompan sus módulos asociados.

El pedido es acotado: completar la inversión de dependencias de la integración existente. Conservar la UI, los comportamientos y la biblioteca actuales. No construir un framework general de plugins, reescribir los motores o prometer compatibilidad automática con cualquier versión futura. La solicitud actual es guardar la idea y su contexto; no iniciar su implementación.

## Contexto del producto

Alaira Harness deriva de DeepSeek Harness, con atribución y licencia MIT conservadas. Mantiene las bases de UX/UI de Harness y aplica la identidad y paleta Alaira. Ofrece uso local sin cuenta externa para los modelos públicos y sin clave API de DeepSeek.

La instalación está destinada a Windows. En el equipo actual, llama.cpp y Ollama deben utilizar la NVIDIA GeForce RTX 2050 de 4 GB, excluyendo la AMD integrada. La selección debe hacerse por identidad del dispositivo, no suponiendo que su índice permanezca constante. QVAC está configurado explícitamente en CPU; no se debe presentar como acelerado por la RTX ni permitir una selección implícita de la integrada.

El usuario autorizó acceso local completo de las herramientas, pero mantuvo desactivados la telemetría y el envío de sesiones. Esas decisiones deben conservarse en cualquier actualización o refactorización. Una vez descargados los pesos y preparado el motor, la inferencia debe funcionar sin conexión.

Repositorio de la aplicación: `deepseek-harness/`. La integración de motores vive principalmente en `packages/host/local-models/`; la UI local está en `packages/client/ui-settings-models/`.

## Estado actual que debe preservarse

- Marketplace online, biblioteca local, selección de carpeta de modelos, descargas con pausa/reanudación y comprobación de tamaño y SHA-256.
- GGUF multipartes tratados como un conjunto: todos sus miembros se verifican antes de publicar un modelo seleccionable. Registro de biblioteca V2 con conservación del registro V1 anterior.
- Motor llama.cpp gestionado por Alaira, con instalación verificada, proceso autenticado en loopback, selección de GPU por nombre, caché de verificación y ajuste nativo de capas a la memoria disponible.
- Factory de perfiles GGUF: lectura local de metadatos con el parser oficial de Hugging Face, límites de contexto/salida, elección de caché Q8/F16 y registro de validación por modelo, checksum, motor y hardware.
- Load/Unload explícito por chat, selección de modelo persistente, envío bloqueado hasta disponer de modelo cargado y consultas de estado al motor real.
- Carga automática al abrir chat desactivada por defecto. Un modelo residente global por defecto; el ajuste de dos residentes se aplica actualmente al pool de llama.cpp.
- Serialización de generaciones y cambios de modelo, cancelación de preparaciones superadas, reutilización de modelos residentes y suspensión por inactividad en llama.cpp.
- Controles persistentes implementados para Ollama mediante `/api/ps` y `keep_alive`, y para QVAC mediante handles e introspección nativa `getLoadedModelInfo`.
- Acción Usar desde biblioteca y descargas, selección/carga en un chat concreto mediante `/chat/use` y autocarga opcional tras descarga con destino guardado en el servidor.
- Importación de todos los blobs de un conjunto GGUF en Ollama, sin borrar los archivos fuente.

El techo configurado de llama.cpp es 65.536 tokens de contexto y 8.192 de salida, sujeto al perfil del modelo y al ajuste de memoria. QVAC y Ollama usan 16.384 por defecto en la entrega actual. Un límite configurado no demuestra que se haya medido su utilización completa.

## Entrega y evidencia disponibles

Se generó `dist/Alaira-Harness-0.2.1-rc.3-local.3-Setup.exe`, de 581.010.712 bytes, con Node 24.22.1, QVAC SDK 0.22.0 y llama.cpp b11870 Vulkan. No incluye pesos de modelos ni firma comercial. SHA-256: `6f565885a40b2ca1cdee84a522a185a48c34a1039ab9c43e1963d7477c1a5bc2`.

Posteriormente se cerraron la aplicación y sus motores a petición del usuario para permitir instalar la actualización. No se confirmó desde este chat que el usuario haya instalado o abierto esa versión. El estado de procesos y puertos debe consultarse de nuevo cuando haga falta; una URL histórica no acredita que el servidor siga activo.

La factory con Nemotron y llama.cpp sí tiene evidencia real: Load completo de 36,312 s, respuesta desde Harness de 25,644 s y VRAM de 140 → 2.958 → 140 MiB tras Unload, usando la RTX 2050. Antes de las últimas integraciones pasaron 89 pruebas del paquete.

El usuario pidió después terminar la implementación sin ejecutar más tests. Se compilaron los paquetes modificados, sus bundles, Vite y el lanzador C#. Las nuevas integraciones Ollama/QVAC/multipartes no deben presentarse como certificadas por las pruebas anteriores. Una comprobación agregada previa encontró una firma obsoleta en un fixture; se corrigió, pero no se repitió el chequeo agregado completo ni una instalación limpia.

Fuentes de estado: `planificacion/TASK-PLAN.md`, `RELEVO-AGENTES.md`, `planificacion/evidencias/Entrega-local3-2026-10-25.md`, `Factory-2026-10-25.md`, `EXE-local3-2026-10-25.json` y `Compatibilidad-motores-2026-10-25.md`. Este documento describe una idea y no sustituye el registro canónico de ejecución.

## Problema de arquitectura

La integración ya está dividida en archivos y utiliza el contrato `LlmAdapter` de Harness. Los detalles del SDK QVAC y del proceso de llama.cpp no están mezclados con la ejecución de herramientas o el historial de conversaciones.

Sin embargo, la separación en módulos todavía no equivale a inversión completa de dependencias:

1. `ChatResidency` depende directamente de `LlamaCppAdapter` y `LlamaCppPool`.
2. La cola compartida pertenece a `LlamaCppAdapter`. Ollama y QVAC se coordinan a través de `control` y `controlStream` de ese adaptador.
3. `index.ts` instancia las implementaciones, registra rutas y contiene ramas por nombre de proveedor, además de decisiones de selección, descarga y coordinación entre motores.
4. La factory de perfiles y `ProfiledLlamaRuntime` están especializados en llama.cpp. Esa especialización es válida dentro del adaptador; la política general no debería depender de ella.
5. Cada motor expone operaciones y estados con formas distintas, que se traducen en el punto de integración.

Actualizar un binario conservando su interfaz puede quedar contenido en su módulo. Sustituir la API del SDK o ampliar responsabilidades puede exigir cambios también en la coordinación. El objetivo es reducir ese radio de impacto.

## Antes

```mermaid
flowchart TD
    UI["Chat / Biblioteca"] --> API["Coordinación local en index.ts"]
    API --> CR["ChatResidency"]
    CR --> LA["LlamaCppAdapter"]
    CR --> LP["LlamaCppPool"]
    LA --> COLA["Cola propiedad de LlamaCppAdapter"]
    O["Transporte Ollama"] --> COLA
    Q["QvacAdapter"] --> COLA
    LA --> L["Proceso llama.cpp"]
    Q --> SDK["SDK QVAC"]
    F["Factory GGUF / ProfiledLlamaRuntime"] --> LP
```

Las flechas muestran dependencias y coordinación, no todo el recorrido de datos. La política de memoria de varios motores depende de una implementación concreta: llama.cpp.

## Idea propuesta

Definir un contrato pequeño, propiedad de Alaira, que represente lo que la coordinación necesita de un motor. Cada implementación adapta su SDK o binario a ese contrato. El coordinador depende del contrato y un registro de motores, sin importar clases concretas ni interpretar parámetros nativos.

El principio es: las políticas del producto —memoria, selección por chat, cola y cancelación— y los detalles de cada proveedor dependen de una abstracción compartida. Los detalles se traducen en el borde del sistema.

## Después

```mermaid
flowchart TD
    UI["Chat / Biblioteca existentes"] --> API["API local estable"]
    API --> CM["Coordinador independiente de motores"]
    CM --> C["Contrato LocalEngine + registro"]
    LA["Adaptador llama.cpp"] -. "implementa" .-> C
    QA["Adaptador QVAC"] -. "implementa" .-> C
    OA["Adaptador Ollama"] -. "implementa" .-> C
    LA --> L["llama.cpp + capacidades disponibles"]
    QA --> Q["SDK QVAC + capacidades disponibles"]
    OA --> O["Servidor Ollama"]
    LA --> F["Factory y pool especializados"]
    CM --> COLA["Cola y política de memoria comunes"]
```

El archivo de composición seguirá eligiendo e instanciando adaptadores: eso es necesario y correcto. Lo que se elimina de la política compartida son los condicionales repetidos y las dependencias directas de las clases específicas.

## Responsabilidades y contratos

### Coordinador de modelos

Responsable de la cola común, admisión de mensajes, cambio de chat, cancelación de cargas superadas y capacidad residente. Consulta estados reales mediante el contrato. No conoce flags de llama.cpp, RPC del SDK QVAC ni endpoints internos de Ollama.

Antes de cargar un reemplazo, solicita descargar el anterior y espera la confirmación del adaptador. Si falla la carga nueva, deja un estado coherente y permite reintentar o volver al modelo previo, sin fingir que sigue cargado.

### Contrato LocalEngine

Nombre orientativo, pendiente de concretar al implementar. Incluir sólo operaciones necesarias: identidad y versión, capacidades, preparación/carga, descarga, consulta de estado y acceso a la generación mediante el contrato existente de Harness. Propagar cancelación y errores de manera consistente.

No es obligatorio duplicar `LlmAdapter` ni traducir dos veces los mensajes. Se puede conservar la generación detrás de `LlmAdapter` y usar `LocalEngine` para ciclo de vida y capacidades, siempre que ambos recorridos respeten el mismo coordinador. La decisión debe seguir el flujo real del código, no imponer una clase universal.

Un estado común puede expresar descargado de memoria, cargando, listo, suspendido, descargando de memoria y error. Debe distinguir descarga de pesos desde internet de Unload de memoria. El adaptador consulta la fuente nativa y comunica lo que puede comprobar; ausencia de introspección no significa listo.

### Adaptadores de motor

Cada adaptador encapsula su API, errores, cancelación, dispositivos y versión compatible:

- llama.cpp conserva el proceso gestionado, el pool, parámetros Vulkan, instalación y factory GGUF especializados.
- QVAC conserva traducción de mensajes, handles y RPC del SDK; las novedades del SDK se resuelven aquí.
- Ollama conserva su transporte, inventario `/api/ps`, importación y política de permanencia.

Actualizar uno de estos componentes puede requerir cambios dentro de su adaptador. Mientras cumpla el contrato, no debería exigir modificar chats, biblioteca ni herramientas de Harness.

### Capacidades opcionales y addons

El adaptador publica capacidades efectivamente disponibles para la combinación de motor, versión y modelo. Ejemplos: visión, embeddings, herramientas, suspensión o aceleración concreta. La UI y el coordinador consultan capacidades, en lugar de asumirlas por nombre del motor.

Una capacidad desconocida no debe romper la lectura del resto ni habilitarse de forma implícita. Las operaciones no soportadas responden con un error explícito o se muestran no disponibles. No se cargará código arbitrario de repositorios de modelos para descubrir addons.

Un addon exclusivamente interno del motor puede requerir sólo actualizar su adaptador. Una función nueva visible en el producto puede necesitar ampliar el contrato y agregar UI o consumidores: la inversión de dependencias no vuelve automáticas esas funciones.

### Factory de perfiles

Conservar la factory GGUF actual dentro de la integración especializada. El coordinador solicita preparación de un modelo y recibe un perfil normalizado o capacidades, sin interpretar sus metadatos GGUF. No imponer al SDK QVAC los parámetros de llama.cpp ni asumir que los tres motores admiten el mismo contexto o caché.

## Ejemplos del impacto esperado

| Cambio futuro | Lugar esperado del ajuste | Impacto fuera del adaptador |
| --- | --- | --- |
| llama.cpp cambia un flag de arranque | Proceso/adaptador llama.cpp | Ninguno si se conserva el contrato |
| QVAC cambia la firma de un RPC | Adaptador QVAC | Ninguno si se conserva la semántica |
| Un motor añade aceleración o un addon interno | Adaptador y configuración de ese motor | Sólo si cambia una opción que el usuario debe elegir |
| Se añade visión o embeddings al producto | Capacidades y operación opcional; consumidor correspondiente | Puede requerir ampliar UI y contrato de esa función |
| Se cambia la política de memoria | Coordinador común | Los adaptadores mantienen las operaciones nativas |
| Se incorpora otro motor | Nuevo adaptador y registro | Sin nuevas ramas por nombre en cada flujo |

## Alcance mínimo de implementación futura

1. Extraer la cola común de `LlamaCppAdapter` hacia un coordinador independiente, conservando orden, cancelación y streaming.
2. Definir el contrato de ciclo de vida y capacidades con los casos que ya existen; evitar abstracciones especulativas.
3. Registrar llama.cpp, QVAC y Ollama como implementaciones del contrato.
4. Hacer que `ChatResidency` y los endpoints dependan del coordinador y del registro, sin importar el pool/adaptador llama.cpp directamente.
5. Mantener los perfiles GGUF, instalación y políticas nativas dentro del adaptador correspondiente.
6. Preservar los endpoints y formas consumidas por la UI, la selección por chat y los datos persistidos, evitando una migración innecesaria de sesiones o biblioteca.
7. Separar errores de incompatibilidad del motor de errores generales de Harness, para que un motor no disponible se comunique de forma localizada. La inversión por sí sola no garantiza aislamiento frente a cualquier fallo del proceso Host.
8. Empaquetar una entrega identificable conservando el instalador previo y los pesos. Definir versiones soportadas y procedimiento de retorno sin sobrescribir sesiones ni biblioteca.

No es requisito crear un paquete npm por motor desde el primer cambio. Primero deben quedar claras las dependencias y sus contratos; separar paquetes sólo si aporta aislamiento de instalación o mantenimiento real.

## Pros y contras

| Ventajas | Costes y límites |
| --- | --- |
| Actualizaciones habituales contenidas en su adaptador | Hay que mantener la traducción por motor |
| QVAC y Ollama dejan de depender de la cola de llama.cpp | La extracción inicial requiere cuidado con carreras y cancelación |
| Capacidades nuevas pueden incorporarse gradualmente | Una función nueva del producto puede ampliar contratos y UI |
| Coordinación de memoria consistente | Cada motor conserva diferencias que no deben ocultarse |
| Menor radio de impacto sobre chats y herramientas | La compatibilidad de cada versión debe establecerse; no es automática |
| Permite conservar una versión conocida para volver atrás | El versionado y almacenamiento de runtimes tienen coste adicional |

## Cómo reconocer que la idea quedó bien aplicada

- `ChatResidency` no importa `LlamaCppAdapter` ni `LlamaCppPool`.
- La cola compartida no pertenece a ningún proveedor concreto.
- Las decisiones de ciclo de vida se realizan a través del registro y el contrato común.
- Los nombres concretos de motores aparecen donde corresponde: composición, configuración y sus propios adaptadores; no se ramifican por todos los recorridos del producto.
- Una actualización de SDK que conserve el contrato requiere modificar su adaptador y configuración de versión, sin cambiar el núcleo de Harness o las sesiones.
- Capacidades ausentes o incompatibles se comunican explícitamente; la UI no las inventa.
- Se mantienen Load/Unload, memoria observada, GPU fijada, ejecución offline, biblioteca y privacidad.

Estos son criterios de diseño de la propuesta, no afirmaciones de que ya se hayan cumplido. Para una futura ejecución, respetar la instrucción vigente del usuario sobre no lanzar tests adicionales sin un cambio de indicación; no presentar compilación como prueba de compatibilidad funcional universal.

## Lo que esta idea no promete

No garantiza que cualquier versión futura de llama.cpp o QVAC funcione sin adaptación. No garantiza que todo addon sea seguro, que un GGUF funcione en todos los motores ni que un modelo quepa o rinda bien por tener un formato compatible. No implica actualizar automáticamente binarios al arrancar, ejecutar código externo, cambiar la UI actual ni reactivar envíos de datos.

La meta concreta es que, cuando una actualización requiera adaptación, el trabajo quede concentrado en el adaptador correspondiente y conserve estable el contrato que usa Alaira Harness.
