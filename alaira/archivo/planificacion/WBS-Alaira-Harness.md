# WBS — Alaira Harness: identidad y modelos locales

Fecha: 2026-10-24 · Versión del plan: 1.0 · Idioma: español

feature_id: AH-LOCAL-001
status: draft
owner_role: planner

Este documento descompone las modificaciones futuras solicitadas. No describe funcionalidades ya implementadas. El instalador de la aplicación actual es una entrega independiente: no se modifica como parte de esta planificación y no debe presentarse como si incluyera este WBS.

## 1. Resultado esperado y alcance

Alaira Harness tendrá la identidad visual de ALAIRA, varios motores locales y un marketplace en línea que permita descubrir variantes de modelos, estimar su ajuste al equipo, descargarlas a una biblioteca persistente y activarlas en Harness. La aplicación podrá abrirse y usar modelos públicos locales sin una cuenta de DeepSeek. La telemetría permanecerá desactivada.

El recorrido completo será: **abrir sin cuenta → elegir carpeta → detectar o instalar motor → explorar catálogo online → revisar ajuste y variante → descargar y verificar → seleccionar modelo → conversar y usar herramientas compatibles**.

scope_in:

- Windows x64 como primera plataforma; motores Ollama y QVAC, cada uno con sus capacidades comprobadas.
- Identidad ALAIRA, biblioteca local, marketplace online, ajuste de hardware, clasificación documentada y activación en Harness.
- Modelos públicos y entradas de Ornith cuando exista una variante realmente compatible; no se promete que sus modelos grandes quepan en este equipo.
- Extensión modular del Harness, aprovechando su servicio LLM y adaptadores existentes cuando sea suficiente.
- Persistencia de modelos y configuración entre actualizaciones de la aplicación.

scope_out:

- Entrenamiento, fine-tuning, conversión universal de pesos y cuantización en la computadora durante el MVP.
- Publicar automáticamente un servicio remoto, crear cuentas, contratar servicios o implementar un marketplace de pago.
- Instalar modelos ahora por el hecho de tener este plan; el usuario detuvo esa propuesta anterior.
- Hacer pasar Ornith por un motor de ejecución o atribuir a todos los modelos capacidades de agente.
- Restaurar telemetría, envíos de sesiones o analítica previamente desactivados.

## 2. Preparación antes de implementar

### 2.1 Hechos comprobados

- El repositorio base es `deepseek-harness`. Su paquete `packages/llm/llm-pi-ai` admite proveedores y endpoints autohospedados configurables; una ruta OpenAI compatible puede necesitar una credencial ficticia de protocolo aunque el servidor local no exija cuenta. Ese detalle debe quedar dentro del adaptador, no pedirse al usuario como una API de pago.
- La guía de marca está en `../ALAIRA/AGENTS.md`. Fuente canónica de tokens: `../ALAIRA/apps/website/src/index.css`. Logo: `../ALAIRA/apps/website/src/assets/alaira-logo.png`; wordmark Azonix: `../ALAIRA/apps/website/src/fonts/Azonix.otf`. No se debe redibujar el logo.
- La superficie es una consola operativa: antes de implementar, leer también `../ALAIRA/apps/console/UI.md` y las instrucciones de los paquetes concretos que se editen.
- Ornith publica modelos en Hugging Face; se incorpora como autor/familia dentro del catálogo, separado del motor que podrá ejecutar cada artefacto. [Ornith](https://huggingface.co/ornith-ai)
- GGUF y Safetensors identifican formatos; FP16/BF16 identifican tipos numéricos, y Q4_K_M/Q8_0 identifican variantes de cuantización. Un archivo GGUF no significa por sí mismo “4 bits”. [GGUF](https://huggingface.co/docs/hub/gguf)
- QVAC ofrece `assessModelFit`, una evaluación orientativa de memoria, con resultados que pueden ser desconocidos y sin garantía de velocidad. Su cobertura depende del motor y artefacto. [QVAC](https://docs.qvac.tether.io/sdk/models/assess-model-fit/)
- llmfit es un candidato de evaluación de hardware; debe fijarse la identidad `AlexsJones/llmfit` para evitar confundirlo con proyectos homónimos. Su integración y licencia se verificarán antes de distribuirlo. [Repositorio original](https://github.com/AlexsJones/llmfit)

### 2.2 Decisiones propuestas y cuestiones abiertas

| ID | Propuesta / decisión pendiente | Resolución requerida | Bloquea |
| --- | --- | --- | --- |
| D1 | Extensión modular de Harness con servicios locales y UI propia | Inventario de puntos de extensión; evitar un fork de UI innecesario | 1.2, arquitectura definitiva |
| D2 | Ollama primero, QVAC como segundo motor obligatorio del alcance completo | Prueba real Windows x64 de ambos, versiones fijadas y licencia de redistribución | 3.1–3.3 |
| D3 | llmfit, QVAC nativo y estimador propio como opciones, sin instalar todos por defecto | Comparativa reproducible y decisión escrita: precisión, cobertura, dependencia y mantenimiento | 6.2 |
| D4 | Catálogo online consultado desde el backend local, sin backend Alaira obligatorio en MVP | Seleccionar fuentes, cuotas, términos, datos disponibles y estrategia de actualización | 5.1–5.3 |
| D5 | Carpeta propuesta `%LOCALAPPDATA%\Alaira\models`, elegible por el usuario | ADR de persistencia, rutas por motor y migración en Windows | 4.1 |
| D6 | Ranking por tarea, separado del ajuste al hardware | Elegir benchmarks, permisos de reutilización y revisión/versiones a comparar | 5.3 |
| D7 | Publicación de actualización posterior al instalador actual | Identidad del paquete, firma disponible, canal y compatibilidad con datos existentes | 8.2 |

La carpeta propuesta usa datos locales por usuario, no roaming, y permite otra unidad para pesos grandes. Es una decisión de producto apoyada en las carpetas conocidas de Windows, no una afirmación de que exista una ruta universal de la industria. [Microsoft Known Folders](https://learn.microsoft.com/en-us/windows/win32/shell/knownfolderid)

preparation_gate: incomplete

Las tareas permanecen `draft` hasta resolver sus decisiones y dependencias concretas. No hace falta resolver QVAC para investigar Ollama ni decidir una firma para diseñar el catálogo. Ninguna decisión abierta significa que se haya solicitado aprobación adicional al usuario.

## 3. Gobernanza de ejecución

mode: CODE-FIRST, NO-FICTION, NO-MOCKS, NO-PLACEHOLDERS

- Un responsable activo por tarea. Secuencia de roles: `planner → implementer → reviewer → tester → docs_sync`; no supone cinco agentes distintos ni autoriza delegaciones adicionales.
- Antes de empezar cada tarea, fijar su alcance, prompt, archivos candidatos e instrucciones aplicables. En repositorios indexados, consultar CodeGraph antes de buscar código; si falla, registrar el error y usar lectura directa.
- Los criterios escritos abajo son verificaciones **planificadas**. `commands_run: []` para todas las modificaciones: este documento no acredita pruebas de código futuro.
- `done` requiere dependencias resueltas, implementación real, criterios ejecutados, revisión de regresiones, evidencia guardada, rollback definido y documentación sincronizada.
- `max_review_loops: 2`. Si el mismo bloqueo persiste, documentar causa y alternativas y escalar al responsable de producto cuando requiera una decisión de alcance; no reemplazar la integración con resultados simulados.
- `required_approvals`: revisión técnica y puerta de aceptación del hito correspondiente; no son solicitudes automáticas de permiso humano para tareas reversibles ya autorizadas.
- No existen mocks de producto propuestos. Cualquier integración no disponible se mostrará como no disponible; no se fabricarán modelos instalados, rankings, pruebas de velocidad ni descargas exitosas.
- Cada tarea hereda: `status: draft`, `owner_role: planner`, `agent_sequence` anterior, `commands_run: []`, `evidence: pendiente de ejecución`, `stop_on_failure: true` y estas reglas. Los campos específicos están en sus bloques.
- Este WBS conserva la línea base del alcance. Desde el scaffold del 2026-10-24, TASK-PLAN.md es la fuente canónica de estados, asignaciones y evidencia; los estados iniciales de este WBS son históricos. No se ha designado una wiki externa: se sincronizan este WBS, decisiones de arquitectura y documentación del repositorio, sin guardar tokens, conversaciones, inventarios personales ni rutas de usuario innecesarias.

Contratos de traspaso:

| Rol | Entrada | Salida verificable | Entrega a | Detener si |
| --- | --- | --- | --- | --- |
| planner | Requisito y dependencias | Alcance, criterios, pruebas y archivos previstos | implementer | Falta una decisión crítica de esa tarea |
| implementer | Tarea preparada | Código/configuración real y notas de migración | reviewer | Hay cambio de alcance, riesgo no resuelto o dependencia ausente |
| reviewer | Cambios y pruebas previstas | Hallazgos cerrados o devueltos, máximo dos ciclos | tester | Se falsean datos o se viola una restricción |
| tester | Revisión técnica resuelta | Resultados ejecutados, logs mínimos y capturas pertinentes | docs_sync | Falla un criterio obligatorio |
| docs_sync | Evidencia real | Manual, WBS y decisiones actualizados; resumen de entrega | Responsable del hito | La documentación afirma algo no comprobado |

## 4. Registro WBS e hitos

Los códigos de tareas de las secciones siguientes son estables. Los paquetes 1–8 contienen trabajo verificable, no porcentajes de progreso.

| Paquete | Entregable | Dependencias principales | Esfuerzo orientativo |
| --- | --- | --- | --- |
| 1. Preparación y arquitectura | Decisiones y contratos de integración | — | 2–4 días persona |
| 2. Identidad y entrada sin cuenta | App con marca ALAIRA y acceso local | 1 | 2–5 días persona |
| 3. Motores | Gestión funcional de Ollama y QVAC | 1 | 5–10 días persona |
| 4. Biblioteca y descargas | Persistencia elegible, descarga y gestión seguras | 1, contratos de 3 | 5–10 días persona |
| 5. Marketplace online | Catálogo real, filtros, procedencia y rankings | 1, 4.1 | 4–8 días persona |
| 6. Ajuste de hardware | Diagnóstico y recomendación explicables | 3, 5.1 | 3–7 días persona |
| 7. Selección y uso | Descargar, activar y ejecutar en Harness | 2–6 | 3–6 días persona |
| 8. Integración y entrega | Regresiones, actualización y documentación | 1–7 | 4–7 días persona |

Rango inicial total: **28–57 días persona**, con solapamientos solo si se acuerdan y sin equivalencia a una fecha de calendario. Incluye exploración, implementación, revisión y pruebas del alcance completo; no incluye esperas externas, firma comercial, trabajo multiplataforma ni reconstruir un motor incompatible. Reestimar tras 1.2 y las pruebas de 3.1/3.2.

| Hito | Resultado observable | Puerta de salida |
| --- | --- | --- |
| H0 — Definición | Arquitectura, fuentes, datos y rutas decididos | Paquete 1 revisado; decisiones críticas del MVP cerradas |
| H1 — MVP vertical | Marca, sin cuenta, Ollama, carpeta, catálogo online acotado, ajuste básico, descarga y selección | Flujo real extremo a extremo con un modelo público compatible |
| H2 — Alcance completo inicial | QVAC, Ornith catalogado, metadatos y rankings trazables, evaluación comparada | Ambos motores probados; errores y compatibilidad visibles |
| H3 — Actualización instalable | Actualización sobre versión actual conservando modelos y sesiones | Prueba de instalación, actualización y recuperación |
| H4 — Posterior | Más fuentes, motores y benchmarks, optimización y plataformas | Alcance y recursos definidos por separado |

MVP no significa que QVAC haya sido entregado: es un corte temprano verificable. H2 completa el requisito de varios motores.

## 5. Paquetes de trabajo

### 1. Preparación y arquitectura

#### 1.1 Congelar alcance, vocabulario y marca

deliverables: contrato funcional, mapa de pantallas y matriz requisito→tarea; inventario del logo y fuentes originales con sus licencias.
dependencies: ninguna.
acceptance_criteria: motores, autores, formatos, precisión y cuantización figuran como campos distintos; cada petición del usuario tiene tarea y hito; los assets ALAIRA se identifican por ruta y se comprueba su uso permitido.
verification_strategy: revisión documental contra solicitud e infografía conceptual; lectura de guía de consola antes de diseñar.
risks: trasladar el estilo editorial del website a una consola operativa; confundir términos técnicos.
rollback_plan: versionar el contrato y conservar los assets originales sin modificarlos.

#### 1.2 Probar puntos de extensión y fijar arquitectura

deliverables: ADR del plugin Alaira, servicios de motores/catálogo/biblioteca/fit, contratos de eventos y persistencia; prueba mínima real de ruta local del servicio LLM.
dependencies: 1.1.
acceptance_criteria: se distingue desktop de web; las operaciones de disco/procesos se hacen en backend local; las extensiones no requieren un servicio de cuenta; compatibilidad de streaming y herramientas documentada.
verification_strategy: prueba de integración con un servidor local real disponible para el experimento; no declarar el motor soportado a partir de una interfaz simulada.
risks: plugins de cuenta o proveedor acoplados al onboarding; divergencia con upstream.
rollback_plan: retirar el plugin y restaurar configuración previa sin borrar sesiones ni modelos.

### 2. Identidad y acceso local

#### 2.1 Aplicar identidad ALAIRA a la aplicación

deliverables: logo real, iconos derivados de ese asset donde sea necesario, nombre visible, tokens, tema claro/oscuro y superficies operativas coherentes.
dependencies: 1.1, 1.2.
acceptance_criteria: usar marfil `#fafaf7`, tinta `#191919`, pizarra `#262625`, terracota `#cc785c`; acento de texto claro `#b15f46`, foco `#618af2`; Geist en interfaz y Azonix solo wordmark. No usar Newsreader como tipografía de tablas. Preservar avisos legales upstream.
verification_strategy: comparación con assets originales; contraste, foco y teclado; capturas de inicio, chat, ajustes y biblioteca en ambos temas.
risks: logo poco legible en oscuro; etiquetas de producto antiguas en diálogos o empaquetado.
rollback_plan: revertir tokens y assets de la entrega, sin migrar datos de usuario.

#### 2.2 Permitir entrar y configurar sin cuenta

deliverables: onboarding local, acceso a biblioteca y ajustes sin login; nube opcional y claramente separada.
dependencies: 1.2.
acceptance_criteria: una instalación limpia abre sin DeepSeek ni API; si falta modelo se indica instalar/conectar motor; con modelo local funciona sin internet. Telemetría y envío de sesiones continúan apagados. Modelos gated explican requisitos de su proveedor y no obligan a crear cuenta global.
verification_strategy: perfil limpio; modo sin red; inspección de tráfico durante inicio e inferencia; regresión de sesiones existentes.
risks: ocultar el modal sin resolver el bloqueo del servicio; activar analítica por nueva composición de plugins.
rollback_plan: revertir onboarding conservando las preferencias locales y las credenciales que ya existieran.

### 3. Motores locales

#### 3.1 Adaptador y gestión de Ollama

deliverables: detectar instalación/servicio, instalar versión oficial verificada cuando se solicite, iniciar/detener instancia gestionada, diagnóstico y listar modelos.
dependencies: 1.2.
acceptance_criteria: detectar motor existente antes de instalar; distinguir instancia propia y ajena; endpoint loopback; versión visible; catálogo y estado reales. No detener servicios que Alaira no creó. Desactivar funciones cloud en la instancia gestionada si la versión lo admite.
verification_strategy: Windows sin Ollama y con instalación existente; puerto ocupado; versión incompatible; streaming, cancelación y tool call real con modelo compatible.
risks: colisión de puertos, GPU/driver o configuración ajena; cambios del instalador upstream.
rollback_plan: quitar la integración o binarios gestionados sin eliminar pesos ni modificar el motor ajeno.

#### 3.2 Adaptador y gestión de QVAC

deliverables: prueba Windows de distribución/licencia/addons, instalación gestionada, ciclo de vida e integración de generación y catálogo compatibles.
dependencies: 1.2.
acceptance_criteria: ejecución real con versión fijada; capacidades de streaming, cancelación y herramientas comprobadas individualmente. Mostrar limitación explícita cuando un motor/modelo no admita herramientas. No fingir compatibilidad por disponer de un endpoint.
verification_strategy: instalación limpia y actualización; prueba CPU/GPU disponible; carga y descarga de memoria; fallos de addon nativo y modelo no soportado.
risks: compatibilidad de Node/Electron y addons, distribución de dependencias nativas y permisos de redistribución.
rollback_plan: deshabilitar solo el adaptador QVAC y preservar su biblioteca; el resto de la app debe abrir.

#### 3.3 Panel unificado de motores

deliverables: tarjetas de estado, instalar/detectar/configurar, versión, endpoint y diagnóstico; contrato común con capacidades por motor.
dependencies: 3.1, 3.2; MVP admite solamente 3.1 con QVAC marcado pendiente.
acceptance_criteria: un estado no disponible no aparenta instalación exitosa; proceso de instalación cancelable; salud real; selección de motor asociada al modelo y persistente.
verification_strategy: instalar, reiniciar app y recuperar estado; múltiples motores; error de instalación y reintento sin duplicados.
risks: abstraer diferencias de motores hasta perder capacidades o corromper sus registros.
rollback_plan: conservar configuración por motor y retirar únicamente la UI nueva.

### 4. Biblioteca y descargas

#### 4.1 Carpeta y registro persistente

deliverables: selector de raíz, registro versionado y diseño de subcarpetas `engines`, `downloads`, `metadata`, o equivalentes decididos en ADR.
dependencies: 1.2.
acceptance_criteria: proponer `%LOCALAPPDATA%\Alaira\models`, permitir otra unidad, mostrar espacio libre y persistir la ruta fuera del directorio de instalación; respetar `OLLAMA_MODELS` y manifiestos/blobs de Ollama en instancias gestionadas; QVAC conserva su esquema nativo. Registrar referencias a bibliotecas existentes, sin moverlas ni copiarlas silenciosamente.
verification_strategy: permisos insuficientes, ruta con espacios/Unicode, unidad extraíble, poco espacio, actualización de app y raíz ausente.
risks: duplicar pesos de varios GB; vínculos no soportados entre volúmenes; confundir caché temporal con biblioteca permanente.
rollback_plan: registro con backup y migraciones reversibles; nunca borrar modelos al volver de versión.

#### 4.2 Descarga reanudable e integridad

deliverables: cola persistente, progreso, pausa/reintento/cancelación, descargas parciales y verificación por artefacto; delegación al descargador del motor cuando corresponda.
dependencies: 4.1, 5.1 y contratos de 3.1/3.2.
acceptance_criteria: reanudar solo si servidor y validador de recurso lo permiten; si no, reiniciar con explicación. Verificar digest confiable publicado cuando exista; distinguirlo de un hash local sin fuente de autenticidad. No marcar listo antes de validar todos los shards y archivos compañeros. Rechazar path traversal y evitar ejecutar código del repositorio del modelo.
verification_strategy: desconexión, cierre abrupto, ETag cambiado, disco lleno, checksum incorrecto, CDN/redirect y descarga concurrente del mismo digest.
risks: archivos parciales confundidos con completos; cambio remoto de revisión; tamaños desconocidos.
rollback_plan: mantener entradas válidas anteriores; limpiar parciales solo desde la cola propia y recuperar el journal tras fallos.

#### 4.3 Gestión, importación, eliminación y migración

deliverables: biblioteca por modelo/variante/motor, importación de archivos compatibles, mover raíz y eliminar con tamaño recuperable.
dependencies: 4.1, 4.2.
acceptance_criteria: deduplicar por digest/referencia cuando el motor lo permita, sin prometer almacén compartido universal; no eliminar blobs aún referenciados; migración verifica destino antes de cambiar raíz y preserva origen hasta completar; no borrar archivos externos sin una acción explícita.
verification_strategy: mismo modelo usado en dos perfiles, archivo externo, importación incompleta, corte durante migración y cambio entre unidades.
risks: eliminación destructiva, espacio temporal doble durante traslado, bibliotecas de formato distinto.
rollback_plan: conservar origen y registro anterior hasta confirmar la migración; restaurar referencias ante error.

### 5. Marketplace online

#### 5.1 Catálogo y metadatos normalizados

deliverables: conectores online a fuentes acordadas, esquema de modelo/variante/artefacto y caché fechada; entrada Ornith con procedencia real.
dependencies: 1.1, 1.2 y D4.
acceptance_criteria: separar autor original, publicador de variante, anfitrión de descarga y motor compatible. Guardar revisión/digest, licencia, tamaño, parámetros, contexto y capacidades declaradas; valores ausentes dicen desconocido. Campos separados para GGUF/Safetensors, FP16/BF16 y Q4_K_M/Q8_0. No inferir compatibilidad solo de la extensión.
verification_strategy: metadatos reales públicos con revisión fijada; modelo multiarchivo; licencia ausente; autor y cuantizador distintos; limitación de API y cambio de esquema.
risks: catálogos desactualizados, etiquetas no verificadas y variantes incompatibles.
rollback_plan: desactivar conector fallido y conservar última caché identificada como desactualizada.

#### 5.2 Búsqueda, filtros y detalle de variante

deliverables: marketplace consultado en línea con buscar/filtrar/ordenar y ficha previa a descargar.
dependencies: 5.1, 4.1, 6.1; evaluación avanzada se incorpora al completar 6.2.
acceptance_criteria: filtros por tarea, motor, formato, precisión/cuantización, tamaño, licencia, herramientas y ajuste. Mostrar tamaño de descarga, ubicación, requisitos y variante exacta; no activar descarga al abrir ficha. Sin red, biblioteca utilizable y catálogo cacheado rotulado como tal.
verification_strategy: resultados vacíos, consultas lentas, rate limit, modo offline, navegación por teclado y accesibilidad del progreso.
risks: presentar caché como catálogo vivo; búsqueda bloqueante o descargas accidentales.
rollback_plan: conservar acceso a biblioteca y desactivar temporalmente solo exploración online.

#### 5.3 Rankings con procedencia y comparabilidad

deliverables: fuente de evaluación y ranking por tarea; vistas separadas para calidad externa, popularidad y ajuste local.
dependencies: 5.1 y D6.
acceptance_criteria: cada puntuación incluye benchmark/fuente, versión, fecha, revisión y variante evaluada cuando se conozcan. Si evaluación es del modelo base, avisar que no valida cada cuantización. No convertir likes o descargas en calidad, ni comparar métricas incompatibles como un ranking único. Sin fuente verificable: “sin evaluación disponible”.
verification_strategy: trazabilidad de una tarjeta al resultado original; cambios de versión del benchmark; empates, datos faltantes y puntuaciones no comparables.
risks: ranking engañoso o sin licencia de reutilización; calidad atribuida a otro artefacto.
rollback_plan: ocultar la puntuación afectada conservando metadatos y procedencia.

### 6. Ajuste al hardware

#### 6.1 Inventario local y presupuesto de memoria

deliverables: CPU, RAM libre/total, GPU/VRAM, arquitectura, backend/driver cuando sea detectable y disco de la raíz elegida.
dependencies: 1.2.
acceptance_criteria: diferenciar VRAM dedicada de RAM compartida y no sumarlas como capacidad equivalente; detección desconocida se muestra como tal. Inventario procesado localmente; no enviarlo automáticamente al marketplace. Renovar memoria disponible al evaluar y antes de cargar.
verification_strategy: equipo actual y perfiles de prueba identificados; GPU integrada/dedicada, CPU sola, detector fallido y memoria cambiante.
risks: detección parcial o necesidad de APIs nativas; recomendación con recursos ya ocupados.
rollback_plan: evaluación manual con capacidades desconocidas explícitas; no impedir abrir la app.

#### 6.2 Evaluador de ajuste y recomendación

deliverables: ADR llmfit vs estimador propio vs QVAC nativo; adaptador seleccionado y explicación de cada veredicto.
dependencies: 6.1, 5.1, pruebas 3.1/3.2 y D3.
acceptance_criteria: cálculo por variante, motor, contexto, KV cache, offload y margen del sistema. Estados “probablemente cabe”, “muy ajustado/no recomendado”, “no cabe” o “desconocido”, con motivo y fecha. No equiparar caber en memoria con ser rápido. Usar `assessModelFit` solo donde QVAC lo soporte y tratar incertidumbre explícitamente; velocidad estimada y medición real tienen etiquetas distintas.
verification_strategy: contrastar estimación con carga real de variantes pequeñas; contexto corto/largo; CPU/GPU; OOM y dato insuficiente. No prometer un porcentaje de precisión sin un conjunto de evaluación y resultados.
risks: fórmula de pesos×bits insuficiente; artefactos MoE/multimodales o shards incompletos; diferencias entre motores.
rollback_plan: desactivar recomendación automática y conservar especificaciones y advertencia de evaluación no disponible.

### 7. Selector y activación en Harness

#### 7.1 Selector de modelos descargados

deliverables: selector en chat/ajustes, listado solo de instalaciones válidas, variante y motor visibles; modelo predeterminado persistente.
dependencies: 3.3, 4.3, 2.2.
acceptance_criteria: estados descargando/listo/cargando/activo/error distintos; modelo borrado o motor ausente no permanece activo ficticiamente; cambiar predeterminado no reescribe sesiones anteriores silenciosamente.
verification_strategy: reinicio, cambio entre motores, modelo eliminado externamente, varias variantes con mismo nombre y memoria ocupada.
risks: selección obsoleta y dos modelos cargados innecesariamente.
rollback_plan: volver al predeterminado válido anterior o dejar ninguno con mensaje accionable.

#### 7.2 Flujo descargar → activar → usar

deliverables: acción “Usar modelo” al verificar descarga, precarga opcional, ruta LLM de Harness y diagnóstico contextual.
dependencies: 7.1, 4.2, 5.2, 6.2.
acceptance_criteria: no activar una descarga incompleta; primera respuesta real por motor con streaming/cancelación; herramienta inocua real solo si modelo y adaptador admiten tool calling. Si falla carga, explicar y recuperar sin perder conversación. Mantener las preferencias previas de permisos; no ampliarlas por cambiar modelo.
verification_strategy: recorrido completo de modelo público sin cuenta; chat tras desconectar red; descarga y activación tras reinicio; cancelación, OOM y herramienta no soportada.
risks: modelo conversacional incapaz de seguir protocolo de agente; plantilla de chat o contexto incompatible.
rollback_plan: liberar carga fallida, mantener pesos verificados y recuperar selección válida previa.

### 8. Integración y entrega

#### 8.1 Validación integral y privacidad

deliverables: matriz de pruebas y evidencias, revisión de dependencias/licencias y guía de errores frecuentes.
dependencies: tareas necesarias del hito que se valida.
acceptance_criteria: comprobar instalación limpia, biblioteca existente, offline, reinicio, disco insuficiente, descarga cortada y fallo de motor. Tráfico de catálogo/descarga no incluye conversaciones ni inventario personal. Telemetría permanece desactivada. Catálogo online no equivale a inferencia cloud. Regresiones esenciales del Harness pasan.
verification_strategy: unitarias en contratos y normalización; integración real de motores; prueba extremo a extremo del recorrido; smoke visual y teclado; trazas de red con datos sintéticos y sin secretos.
risks: falsos positivos basados solo en mocks o respuestas no deterministas del modelo.
rollback_plan: deshabilitar módulo nuevo por configuración y recuperar perfil previo, preservando datos.

#### 8.2 Actualización instalable y documentación

deliverables: instalador de la versión modificada, notas de versión, hashes y estado de firma, migración y manual de biblioteca/motores.
dependencies: 8.1, D7 y finalización del instalador actual por la línea de trabajo independiente.
acceptance_criteria: actualizar la app actual sin descargar de nuevo modelos, borrar sesiones ni reactivar telemetría; desinstalación distingue aplicación de biblioteca y conserva pesos por defecto; instalación no lleva modelos de varios GB embebidos sin necesidad. Si no hay firma, no se afirma que esté firmado. Se puede restaurar versión anterior con las restricciones de esquema documentadas.
verification_strategy: instalar actual→actualizar modificada→abrir sesiones/modelo→desinstalar conservando datos→reinstalar; revisar accesos directos y procesos gestionados. Guardar hash del instalador entregado y resultados reales.
risks: identificador de producto cambiado, migración irreversible, binarios nativos omitidos o alertas del sistema por falta de firma.
rollback_plan: conservar instalador anterior, backup de configuración y migraciones compatibles; nunca usar rollback como motivo para borrar biblioteca.

## 6. Dependencias y recorrido crítico

Para H1: **1.1 → 1.2 → contratos Ollama + biblioteca + catálogo → evaluador básico → selector/activación → 8.1**. Marca y entrada sin cuenta deben estar listas antes del cierre del recorrido. La secuencia puede afinarse tras arquitectura, pero no saltarse descargas verificadas para simular activación.

Para H2 se añade QVAC real, normalización entre motores, ranking trazable y cobertura de evaluación adicional. H3 depende de H2 y de la línea separada del instalador actual.

## 7. Riesgos transversales y criterios de cierre

| Riesgo | Prevención / validación | Responsable |
| --- | --- | --- |
| El modelo cabe, pero responde lento o falla como agente | Separar memoria, velocidad medida y tools; probar tarea inocua | Integración LLM |
| Duplicación y pérdida de archivos pesados | Referencias/digests, propiedad de biblioteca, migración transaccional y pruebas de fallos | Biblioteca |
| Catálogo malicioso o datos no confiables | Fuentes explícitas, revisiones, HTTPS, integridad, sin ejecución de código remoto | Catálogo/seguridad |
| Catálogo solicita login para todo | Modelos públicos como recorrido base; requisitos gated por modelo | Producto |
| Addons QVAC no compatibles con distribución actual | Prueba temprana Windows/Electron; fijar versiones antes de empaquetar | Runtime |
| Conflicto con motores ya instalados | Detectar y registrar propiedad; no sobrescribir configuración ajena | Runtime |
| Cambios upstream rompen integración | Capa de adaptación pequeña y pruebas de contratos/versiones | Arquitectura |
| Configuración o telemetría restablecida por actualizar | Prueba de perfil existente, preferencias persistentes y tráfico | Entrega |

La entrega se considerará completa cuando el usuario pueda instalar la actualización, abrir sin cuenta, escoger la ubicación de pesos, usar Ollama y QVAC donde el artefacto sea compatible, consultar el catálogo online con procedencia y ajuste explícitos, descargar con recuperación e integridad, y usar un modelo local tras reiniciar sin volver a descargarlo. La ausencia de datos de benchmark o de un veredicto de memoria debe mostrarse como ausencia de evidencia, nunca como una puntuación inventada.

## 8. Fuentes y estado de evidencia

Fuentes consultadas el 2026-10-24; fijar versiones de API y binarios al preparar implementación:

- Marca local: `../ALAIRA/AGENTS.md` y `../ALAIRA/apps/website/src/index.css`.
- Harness local: `deepseek-harness/packages/llm/llm-pi-ai/README.md` y `deepseek-harness/apps/desktop/package.json`.
- [QVAC SDK](https://docs.qvac.tether.io/sdk/) y [ajuste de modelos](https://docs.qvac.tether.io/sdk/models/assess-model-fit/).
- [llmfit original](https://github.com/AlexsJones/llmfit).
- [Ollama FAQ: configuración y almacenamiento](https://docs.ollama.com/faq).
- [Ornith en Hugging Face](https://huggingface.co/ornith-ai) y [GGUF](https://huggingface.co/docs/hub/gguf).
- [Carpetas conocidas de Windows](https://learn.microsoft.com/en-us/windows/win32/shell/knownfolderid).
- Artefacto conceptual previo: `${USERPROFILE}/.codex/visualizations/2026/10/23/01a16a4b-1eba-7c12-9166-439eea2624f4/alaira-local-models.html`. Es propuesta visual, no evidencia de implementación.

Evidencia generada por este trabajo: solamente el WBS. No se ha implementado ni probado ninguna modificación de producto, descargado modelos ni cambiado motores, instaladores, launchers, runtime o configuración de la app al redactarlo.
