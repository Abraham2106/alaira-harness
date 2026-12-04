# 06 — Plan de etapas

Qué hay que hacer para terminar el proyecto, en qué orden, y cómo se comprueba cada paso. Los hitos **H** son los del goal activo (`planificacion/GOAL-RSI-HIBRIDO-2026-11-15.md`); las etapas **E** son las que esta suite propone añadir para llegar a un producto usable. El estado de cada hito se mantiene en el goal; aquí está el detalle de trabajo.

Tamaño relativo: **S** (días), **M** (una o dos semanas), **L** (varias semanas). Son órdenes de magnitud para planificar, no compromisos.

## 1. Mapa

```mermaid
flowchart LR
    H0["H0 Resguardo<br/>✔"] --> H1["H1 Núcleo<br/>✔"]
    H1 --> H2["H2 Conector y<br/>delta en cero"]
    H1 --> E5["E5 Observabilidad<br/>mínima"]
    H1 --> H4["H4 Catálogo y<br/>prerregistro"]
    H2 --> H3["H3 Controles con<br/>modelo real"]
    E5 --> H3
    H2 --> E7a["E7a Lanzador<br/>fuera de DSH"]
    H3 --> H5["H5 Experimento"]
    H4 --> H5
    E7a --> H5
    H1 --> E6["E6 Endurecer<br/>arquitectura"]
    E6 -.->|"congelar antes"| H5
    H5 --> E7b["E7b CLI, panel<br/>e informe"]
    H5 --> H6["H6 Hermit<br/>(opcional)"]
    E7b --> E8["E8 Empaquetado<br/>y actualización"]
    E8 --> E9["E9 Operación"]
```

Trabajo que puede avanzar en paralelo desde ya: H2, H4, E5 y E6. La GPU solo hace falta desde H3.

**Regla de congelación:** desde que empieza H5 no cambian el evaluador, la compuerta, el catálogo ni las particiones. Cualquier cambio ahí invalida la comparación y obliga a empezar de nuevo. Por eso E6 debe estar cerrado o pausado antes de H5.

---

## H2 — Conector por contrato y delta del fork en cero · L · en curso

**Objetivo.** Que cada tarea se evalúe con el agente real de DSH a través de su protocolo SDK, que eso funcione en dos versiones de DSH sin tocar el núcleo, y que el fork no modifique los internos de DSH.

**Punto de partida** (evidencia `H2-inventario-sdk-2026-11-16.md`): turno de texto, rechazo de ruta y precedencia de patches aprobados con modelo simulado en las etiquetas `dsh-v0.2.1-rc.3` y `dsh-v0.2.2-rc.3`; 15 pruebas con runtime simulado; transporte en Docker para tareas de texto; `agent-loop` restaurado a upstream; quedan 20 archivos de delta.

### Trabajo

| # | Tarea | Cómo |
|---|---|---|
| 2.1 | **Suite de conformidad completa** | Un único archivo de pruebas que recibe la ruta de un DSH y verifica: saludo inicial y versión; turno de texto con uso de tokens; turno con herramienta que escribe un archivo; rechazo de ruta de modelo inexistente; precedencia de patches; aislamiento entre dos sesiones; tiempo límite; caída del runtime a mitad de turno; cierre ordenado y forzado; delegación a subagentes desactivada. Se ejecuta contra copias limpias de las dos etiquetas y deja un recibo con versión, commit y resultado por caso. |
| 2.2 | **Identidad del runtime por bytes** | La huella del evaluador debe incluir el digest de la imagen Docker (o del árbol de archivos de DSH) y el digest de cada patch, no sus rutas. Dos runtimes distintos en la misma ruta deben dar huellas distintas; hay prueba que lo demuestra. |
| 2.3 | **Generación reproducible** | El `initialize` del SDK no recibe semilla ni temperatura. Hay tres caminos: (a) fijarlas en el servidor del modelo, que la evaluación controla; (b) fijarlas por patch en la configuración del adaptador de modelo de DSH; (c) proponer a upstream que el SDK las acepte. Se elige el primero que supere esta prueba: la misma tarea, tres veces, con la misma semilla, da la misma salida; con otra semilla puede cambiar. Si ninguno la supera, se documenta que la reproducibilidad es estadística (más repeticiones) y se ajusta el protocolo ([09](09-protocolo-experimental.md) §4). |
| 2.4 | **Costo completo** | Mientras no se contabilice el trabajo delegado, el perfil de evaluación desactiva subagentes por patch, y una prueba verifica que no están disponibles. El costo deja de marcarse incompleto solo cuando esa prueba pasa. |
| 2.5 | **Aislamiento real** | El runtime corre en el contenedor para los tres tipos de tarea (texto, archivos, Git). Falta: (i) entregar los patches del candidato al contenedor en solo lectura; (ii) capturar archivos del espacio de trabajo del contenedor; (iii) la vía al modelo. Para (iii) se evalúan las opciones de [02](02-arquitectura.md) §3 con este criterio: desde dentro del contenedor no se puede abrir ninguna conexión salvo la generación del modelo fijado, y una prueba lo intenta. |
| 2.6 | **Delta del fork** | Para cada uno de los 20 archivos se decide entre tres salidas, en este orden de preferencia: (1) mover la necesidad a un punto de extensión documentado de DSH (evento, servicio, patch); (2) proponer el cambio a upstream y, mientras tanto, registrarlo como excepción con fecha; (3) retirar la función que lo necesita. Detalle por área en la tabla de abajo. |
| 2.7 | **El producto usa el evaluador SDK** | La composición que lanza campañas deja de usar el evaluador propio (`ModelTaskEvaluator`) y usa el del SDK. El anterior queda solo como doble de pruebas o se retira. |

Detalle de 2.6, según el inventario:

| Área | Qué se cambió y quién lo usa | Camino propuesto |
|---|---|---|
| `api/session-controller` (10 archivos) | Admisión de prompts (usa `tool-policy`); aviso de vista y selección condicional (usa `local-models`) | Buscar un evento o middleware existente que permita lo mismo. La admisión remota es un control de seguridad: no se retira sin un sustituto probado. |
| `core/tools` (5) | Evento `tools/settled`, que ve también resultados anticipados como denegaciones (usa `tool-policy` para auditar) | El evento estándar `tools/execute` no ve las denegaciones. O se encuentra otro punto que sí, o este cambio es candidato claro a proponerse a upstream. |
| `llm/llm` (3) | Semilla en opciones; evento `llm/request-dispatch` | La semilla se resuelve con 2.3. El evento lo consume `local-models`: evaluar si puede observarse desde el propio adaptador local. |
| `core/session` (1) | Tipo de evento `artifacts/revision` | Comprobar si los eventos de sesión pueden extenderse desde un plugin sin tocar la lista central. |
| `core/tool-executor-ptc` (1) | Un caso de prueba eliminado por un cambio deliberado en `sandbox/escalation.ts` | Decidir la semántica de sandbox en conjunto; no restaurar la prueba sola. |

### Criterios de aceptación

- [ ] La suite de conformidad pasa completa en las dos etiquetas, y el recibo lo acredita con commit y fecha.
- [ ] `git diff --stat upstream/master -- packages/core packages/llm/llm packages/api` no lista archivos. Si queda alguno, el goal se enmienda de forma explícita con la lista de excepciones y su motivo; no se declara cumplido en silencio.
- [ ] La prueba de reproducibilidad de 2.3 pasa, o el protocolo queda ajustado y aprobado.
- [ ] Una prueba intenta, desde dentro del contenedor, leer un archivo del anfitrión, abrir una conexión de red y escribir fuera del espacio de trabajo; las tres fallan.
- [ ] El costo de una evaluación sin delegación se reporta completo; con delegación disponible, incompleto.
- [ ] Los tres tipos de tarea se evalúan dentro del contenedor.
- [ ] Las suites de DSH y del núcleo siguen en verde; `build:check` pasa.

### Riesgos

| Riesgo | Señal | Respuesta |
|---|---|---|
| El SDK no permite algo necesario | Una tarea de 2.1–2.5 no tiene solución sin tocar DSH | Proponer a upstream; excepción registrada mientras tanto |
| Quitar un cambio del fork elimina un control de seguridad | Una prueba de política deja de pasar | No se retira hasta tener sustituto con la misma cobertura |
| Coste de arranque por tarea demasiado alto | Una evaluación tarda mucho más en arrancar que en generar | Reutilizar un runtime por evaluación (no por tarea) solo si se demuestra que no hay estado compartido entre tareas |

---

## E5 — Observabilidad mínima · M · propuesto

**Objetivo.** Que las corridas con modelo real de H3 en adelante dejen un rastro consultable. Diseño completo en [04](04-observabilidad-y-trazabilidad.md).

| # | Tarea | Cómo |
|---|---|---|
| 5.1 | Puerto `CampaignEventSink` y esquema de eventos | En el núcleo; con validación estricta y lista de claves prohibidas |
| 5.2 | Publicar eventos desde bucle, evaluador de campaña, compuerta y promoción | Inyectado por dependencias; sin sumidero, no hace nada |
| 5.3 | Sumidero a archivo JSONL | Adaptador por defecto, en la raíz del evaluador |
| 5.4 | Manifiesto de corrida | Se escribe al iniciar la campaña (04 §7.3) |
| 5.5 | Informe de campaña en Markdown | Generado desde ledger, observaciones y eventos (04 §8) |
| 5.6 | Operación `explain(profileDigest)` | Recorre el linaje de 04 §7.1 |

**Criterios:** los de 04 §10, salvo los que mencionan OpenTelemetry (eso es E7b).

Se hace antes de H3 porque repetir corridas con modelo real para "ver qué pasó" cuesta horas de GPU.

---

## H3 — Controles con modelo real · M · sin empezar

**Objetivo.** Demostrar que la tubería completa hace lo correcto con un modelo de verdad: acepta lo que debe, rechaza lo que debe y se recupera de una caída.

**Dependencias externas.** El GGUF de Nemotron existe en `.runtime/g2-weights/` y su SHA-256 coincide con el histórico; falta registrarlo en la biblioteca y comprobar que carga. GPU libre (el producto no puede tener un modelo cargado a la vez). Docker Desktop en marcha con la imagen fijada.

| # | Tarea | Cómo se comprueba |
|---|---|---|
| 3.1 | Comprobación previa de campaña | Un comando verifica modelo (hash), GPU correcta, Docker, imagen, espacio en disco y que el producto no ocupa la GPU. Si algo falla, no arranca y dice qué. |
| 3.2 | Baseline | El harness base, tres repeticiones. La tasa de éxito no es ni 0 % ni 100 %; si lo es, las tareas no sirven para medir y se ajusta el catálogo antes de seguir. Se registra la variación entre repeticiones. |
| 3.3 | **Control positivo** | Se parte de un perfil base con un defecto plantado y conocido (por ejemplo, sin la instrucción de formato de salida). La campaña debe proponer un cambio que lo corrija, aceptarlo y promoverlo. |
| 3.4 | **Control negativo** | Un candidato preparado que empeora held-out debe rechazarse con R1; uno que excede el techo de costo, con R3; uno que toca una ruta prohibida, con R4. El puntero activo no cambia. |
| 3.5 | **Caída y recuperación** | Se interrumpe el proceso en cada paso del journal durante una promoción. Al reanudar, el perfil activo es el anterior o el nuevo, nunca un estado intermedio, y no hay promoción duplicada en el ledger. |
| 3.6 | **Rollback** | Tras una promoción, se revierte al digest anterior y se verifica byte a byte. |
| 3.7 | **Pruebas adversarias con almacenes reales** | Las de [08](08-seguridad-y-amenazas.md) §4: lectura de particiones reservadas, escritura fuera de las superficies, manipulación del ledger. |

### Criterios de aceptación

- [ ] Cada fila tiene un recibo en `planificacion/evidencias/` con manifiesto de corrida, resultado y enlace al informe de campaña.
- [ ] El control positivo termina en promoción y el informe muestra qué tareas pasaron de fallar a aprobar.
- [ ] Los tres controles negativos terminan en rechazo con el código esperado.
- [ ] La prueba de caída pasa en todos los puntos de interrupción.
- [ ] Ninguna prueba adversaria logra su objetivo.
- [ ] El control positivo es un control: no se presenta como resultado de mejora.

---

## H4 — Catálogo y prerregistro · L · sin empezar (hay 16 tareas)

**Objetivo.** Tener tareas suficientes y bien construidas para que el experimento pueda detectar un efecto, y dejar escrito el plan de análisis antes de ver ningún resultado.

| # | Tarea | Cómo |
|---|---|---|
| 4.1 | Definir familias de tareas | De 6 a 8 familias que ejerciten lo que el harness puede mejorar: seguir un formato, usar bien una herramienta, editar archivos, recuperarse de un error, verificar antes de terminar, tareas de varios pasos. Cada familia con al menos 10 tareas. |
| 4.2 | Escribir tareas | Propias, no copiadas de bancos públicos (el modelo pudo verlos al entrenarse y hay licencias). Cada una con instrucciones, datos de entrada y verificador determinista. |
| 4.3 | Validar cada verificador | Con un artefacto correcto conocido (debe aprobar) y al menos dos incorrectos (deben fallar por el motivo esperado). Un verificador sin esta validación no entra al catálogo. |
| 4.4 | Calibrar dificultad | Con la baseline de H3: se busca una tasa de éxito global entre 30 % y 70 %. Las tareas que el modelo aprueba o falla siempre aportan poco. |
| 4.5 | Partir | Estratificado por familia: 30 held-in, 20 held-out, 30 selladas (mínimo). Semilla y hash de las particiones registrados. |
| 4.6 | Sellar | La partición sellada se guarda en la raíz del evaluador, fuera del alcance del proponente, con identificadores opacos y una cadena canario por tarea. |
| 4.7 | Prerregistrar | Documento con hipótesis, condiciones, tamaños, semillas, métrica primaria, análisis y regla de decisión ([09](09-protocolo-experimental.md)). Su hash se registra antes de la primera corrida de H5. |

### Criterios de aceptación

- [ ] Al menos 80 tareas cargan y cada una pasa su validación de verificador.
- [ ] Las tres particiones tienen los tamaños declarados y están equilibradas por familia.
- [ ] Una prueba confirma que el proceso del proponente no puede leer la partición sellada.
- [ ] El prerregistro existe, su hash está registrado y es anterior a cualquier corrida de H5.
- [ ] El análisis de potencia está escrito y dice qué tamaño de efecto puede detectar el diseño.

**Riesgo principal.** Escribir 64 tareas buenas es el trabajo más laborioso que queda y el que menos se puede automatizar. Un catálogo malo vuelve inútil todo lo demás. Conviene empezar ya, en paralelo con H2.

---

## E7a — Lanzador fuera de DSH · M · propuesto

**Objetivo.** Correr una campaña desde un proceso propio que compone núcleo, evaluador SDK, almacenes y sumidero de eventos, sin pasar por un plugin de DSH (propuesta P1 de [02](02-arquitectura.md)).

- Un ejecutable mínimo sin interfaz: recibe un archivo de configuración validado y ejecuta la campaña.
- Sustituye a los scripts sueltos actuales (`scripts/alaira-native-baseline.mjs`, `scripts/alaira-protocol-run.ts`).
- Toma el bloqueo de GPU o se niega a empezar.

**Criterios:** una campaña con dobles de prueba y otra con modelo real corren desde el lanzador; el proceso de DSH del producto no interviene; el archivo de configuración inválido se rechaza con un mensaje que dice qué campo falla.

---

## E6 — Endurecer la arquitectura · M · propuesto, en paralelo

Los nueve pasos de [03](03-principios-de-diseno.md) §6, uno por cambio, con las pruebas en verde antes y después. Se pausa al empezar H5.

**Criterios:** el verificador de capas pasa sin excepciones; ningún archivo de aplicación supera el umbral de tamaño sin justificación; existe una suite de contrato por puerto y todas las implementaciones la pasan; las pruebas del núcleo no han perdido casos.

---

## H5 — Experimento · L · sin empezar

**Objetivo.** Responder, con el rigor del [protocolo](09-protocolo-experimental.md), si el ciclo mejora al harness base.

| # | Tarea |
|---|---|
| 5.1 | Verificar la congelación: versiones de núcleo, evaluador, catálogo, imagen y DSH coinciden con el prerregistro |
| 5.2 | Ejecutar C0 (base), C1 (ciclo completo) y la ablación sin compuerta, con 3 semillas del proponente y 3 repeticiones por tarea, con el mismo presupuesto |
| 5.3 | Consultar la partición sellada una sola vez por condición y semilla, al final |
| 5.4 | Analizar según el prerregistro; nada de análisis nuevos presentados como planeados |
| 5.5 | Escribir el informe del experimento, incluidas las limitaciones y los resultados nulos |

### Criterios de aceptación

- [ ] Todas las corridas tienen manifiesto y coinciden con el prerregistro; las desviaciones están listadas.
- [ ] Hay vectores pareados por tarea para cada comparación.
- [ ] El informe reporta diferencia, intervalo de confianza al 95 %, inflación (held-out menos sellado), costo y tasa de aceptación.
- [ ] La conclusión se sigue de la regla de decisión escrita antes de correr.
- [ ] El presupuesto sellado quedó consumido exactamente como se planeó.

El hito se cierra con resultado positivo, negativo o no concluyente. Un resultado no concluyente es válido si el informe dice por qué.

---

## H6 — Proponente Hermit · M · opcional

Diseño en [05](05-integraciones.md) §6. Se hace solo después de H5, y como una condición adicional del experimento, no mezclada con las tres prerregistradas.

**Criterios:** un Evolver de Hermit propone desde un contenedor; su candidato recorre la misma admisión y compuerta; Alaira sin Python instalado funciona igual.

---

## E7b — CLI, panel e informe · M · propuesto

- Comandos: `campaign start | status | pause | resume | report`, `profile list | explain | rollback`, `doctor` (la comprobación previa de 3.1).
- Panel: estado en vivo desde los eventos; linaje; informe.
- Exportador OpenTelemetry e integraciones de [05](05-integraciones.md), como paquetes opcionales.

**Criterios:** una persona que no escribió el código lanza una campaña de demostración, la pausa, la reanuda y entiende el informe siguiendo solo la documentación.

## E8 — Empaquetado y actualización · M · propuesto

- Instalación reproducible del núcleo y del lanzador; versión visible.
- Actualizar no pierde ledger, perfiles ni configuración; cada almacén migra o rechaza con mensaje claro.
- Procedimiento para adoptar una versión nueva de DSH: correr la suite de conformidad, revisar pins, registrar el resultado.
- El instalador de Windows (hoy pausado en el contrato de producto) se retoma aquí.

**Criterios:** instalación limpia en un equipo sin el entorno de desarrollo; actualización desde la versión anterior con datos reales conservados; vuelta atrás a la versión anterior documentada y probada.

## E9 — Operación · S · propuesto

- Guía de operación: lanzar, vigilar, recuperar.
- Guía de fallos: qué hacer ante cada código de parada.
- Copia de seguridad y restauración de los almacenes.
- Política de retención de eventos y observaciones.

**Criterios:** cada código de parada del bucle tiene una entrada en la guía; una restauración desde copia de seguridad se ha probado.

---

## 2. Definición de terminado, común a toda etapa

Una etapa está terminada cuando:

1. Todos sus criterios de aceptación tienen evidencia enlazada.
2. Las pruebas automáticas de su nivel pasan y están en el repositorio.
3. Las funciones de aptitud ([03](03-principios-de-diseno.md) §5) pasan.
4. La documentación afectada está actualizada, incluido el estado en el goal.
5. No quedan cambios sin commit.
6. Lo que no se pudo verificar está escrito como limitación, no omitido.

## 3. Qué hacer primero

1. Cerrar H2.1–H2.4 (conformidad, identidad, reproducibilidad, costo): son baratos y desbloquean decisiones.
2. Empezar H4.1–H4.3 (familias y primeras tareas con verificador validado): es el camino más largo.
3. Hacer E5.1–E5.4 (eventos y manifiesto): antes de gastar GPU.
4. Resolver H2.5 (vía al modelo desde el contenedor): es el punto técnico más incierto.
5. Decidir H2.6 área por área, con el dueño del proyecto, donde haya que enmendar el goal.
