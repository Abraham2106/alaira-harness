# Dependencias pendientes de perfiles y LM Studio

Estado del objetivo: en progreso; no se declara implementación total ni cierre. Esta es la primera auditoría consecutiva de bloqueo después del progreso del checkpoint22. No repetir builds, descargas ni recorridos aprobados para aparentar avance.

## Estado comprobado en este relevo

- LM Studio: ningún listener en el puerto configurado1234, ningún proceso LM Studio.exe/lms.exe y ninguna instalación en las dos rutas Windows habituales comprobadas. No demuestra ausencia en todas las rutas posibles. SDK opcional instalado2.1.0.
- QVAC: SDK instalado0.22.0. Su definición instalada `LoadedModelInfo` contiene residencia, tipo, handlers, dialecto y fitProbe opcional. No contiene lectura nativa de contexto/dispositivo aplicado ni versión concreta de runtime. `fitProbe.plan` es un plan del estimador; no demuestra aplicación efectiva.
- LM SDK: `ModelInfoBase.path` está documentado como relativo; modelKey e indexedModelIdentifier identifican entradas, no un SHA-256 de pesos. No convertir un hash de esos identificadores en hash de pesos ni asumir una raíz personal de almacenamiento.
- Tipos y compilación global más recientes aprobados en checkpoint22, posteriores a todos los cambios de código. No hay un proceso de compilación pendiente.

## Qué impide completar el alcance restante

1. La inferencia/GPU positiva y la captura/restauración de perfiles LM necesitan una instalación existente accesible y una vinculación verificable entre su instancia nativa y los pesos concretos. La conexión fría y las validaciones negativas ya están implementadas/observadas; no sustituyen el recorrido positivo. No hay autorización para instalar LM Studio automáticamente en este objetivo.
2. Los perfiles QVAC con configuración aplicada verificable requieren introspección nativa suficiente. Guardar el preset enviado, la residencia o una estimación como si probaran contexto/dispositivo aplicado reduciría la garantía acordada. La configuración solicitada y Load/Unload QVAC continúan funcionando; la captura estricta permanece deshabilitada.
3. La descarga de perfiles está acreditada como respuesta HTTP autenticada y enlace visible. El guardado final del navegador no se acreditó: las dos operaciones de automatización quedaron esperando y no deben repetirse como comprobaciones rápidas. No confundir este límite de observación con un fallo demostrado de la respuesta HTTP.

## Próxima acción admisible

Revalidar únicamente las dependencias si el entorno cambia. Con LM Studio ya instalado y su servidor local disponible, conectar explícitamente y validar GPU/modelo/identidad antes de extender captura. Para QVAC, usar una API nativa que realmente exponga los valores aplicados; no inventar campos ni modificar el SDK instalado sin evidencia de un contrato soportado. Conservar versiones, hashes, parámetros, herramientas y privacidad de las exportaciones.

No se añade otra abstracción, backend ficticio, descarga de pesos, suite ni paquete para reemplazar estas dependencias. Si el mismo impedimento externo persiste durante tres turnos consecutivos y no queda trabajo significativo independiente, marcar el objetivo bloqueado conforme al contrato de ejecución.

## Segunda auditoría consecutiva

Se revalidó el entorno sin iniciar motores: no listener1234 ni procesos LM Studio/lms; versiones LM SDK2.1.0 y QVAC0.22.0. Esquema QVAC model-info SHA256 `9bea8c7315b271c7f7b18e344d4d446595b2270d6d7b6625f28add3199a82385`; mismo contrato inspeccionado sin los datos aplicados necesarios. Persisten las dependencias del relevo anterior. Sin cambio de código ni recompilación: no hay un siguiente paso independiente que cierre estos perfiles estrictos o pruebe inferencia LM real con el entorno disponible. Objetivo sigue activo hasta completar el umbral de auditoría; no se declara terminado.

## Tercera auditoría consecutiva — objetivo bloqueado

Mismos impedimentos revalidados: ningún listener1234/proceso LM; QVAC0.22 y SHA256 del esquema sin cambios. update_goal devolvió status blocked. No se declara cierre ni se elimina ningún requisito. TASK-PLAN y RELEVO sincronizados. La compilación global/tipos CP22 permanecen aprobados; reanudar al cambiar las dependencias externas descritas.
