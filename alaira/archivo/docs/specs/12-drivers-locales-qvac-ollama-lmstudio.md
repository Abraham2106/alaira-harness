# 12 — QVAC, Ollama y LM Studio

Actualización 2026-11-05: publicación común software de cuatro motores implementada; middleware/autoridad nativos conservados y perfil web frío comprobado. Inferencia live de cada backend sigue separada y pendiente. Ver ../../planificacion/evidencias/WP2.2-registro-comun-2026-11-05.md.


Estado: borrador de preparación; contrato común depende de G0/G1. No acredita implementación ni validación live.

## 1. Objetivo
Completar un contrato común de motores locales y conectar QVAC, Ollama y la integración opcional existente de LM Studio reutilizando adaptadores, registro y ciclo de residencia.
La meta es interoperabilidad en operaciones y estados; cada backend conserva protocolo y límites propios.
El consumidor obtiene los mismos verbos básicos sin asumir los mismos campos de configuración.

## 2. Estado actual (archivos/símbolos verificados)
- `packages/host/local-models/src/engine-registry.ts`: `LocalEngineDriver` y `LocalEngineRegistry` registran sin arrancar; `state`, `load`, `unload`, `residents` delegan.
- `chat-residency.ts`: `AdditionalChatEngines` integra otros motores, pero conserva dependencias explícitas de llama.cpp.
- `qvac-adapter.ts`: `QvacAdapter` tiene selección CPU/GPU, carga verificada y lectura de configuración nativa; default de device `cpu`.
- `ollama-chat-runtime.ts` y `engines.ts` contienen piezas Ollama; registro de generación común no está verificado.
- `lmstudio-engine.ts` implementa conexión optativa, instancia local y liberación; no se debe instalar LM Studio automáticamente.
- `ChatResidency` serializa acciones adicionales con la cola de llama.cpp, una acoplación conocida que la ola debe valorar con el contrato 05.
- `LMStudioAdapter` reutiliza el adaptador llama para generación; ese detalle no demuestra equivalencia de capacidades nativas.
- `qvac-adapter.ts` verifica alias de biblioteca antes de abrir la ruta del modelo para carga.

## 3. Alcance/exclusiones
Unificar estado/capacidades y registrar los tres motores existentes. No reescribir implementaciones nativas, añadir instaladores/descargas, ampliar GPU de QVAC ni declarar compatibilidad de modelos sin evidencia.
Los cambios se limitan al paquete local-models y consumidores acordados; no modificar upstream core.
Catálogos fríos pueden mostrar disponibilidad conocida por configuración sin conectar a un backend.

## 4. Dependencias
Bloqueado hasta que G0 publique el contrato real 05 y G1 integre su base. Mantener el orden de integración existente: lane L8 sigue a L2.
Resolver con el dueño de 05 la relación entre `LocalEngineDriver` y el contrato `ModelDriver`.
Confirmar con ola1 cómo se serializan `generate`, `load`, `unload` y `cancel`.
Definir qué estados deben impedir el envío de chat en todos los proveedores.

## 5. Modelo/interfaces propuestas vs existentes
Existentes: `LocalEngineDriver` ofrece `provider`, `state`, `load`, `unload`, `residents`; `ChatResidency` usa `AdditionalChatEngines`. Propuesta: extender/ajustar el seam solo con aprobación del contrato 05 para modelar disponibilidad, capacidades y observación de configuración. Exponer por separado `requested`, `submitted/applied` y `unknown`; una petición no prueba aplicación nativa.
Los nombres de estados del wire final se decidirán con 05; esta spec no los presenta como API pública.
Representar por backend la capacidad de listar, cargar, descargar, cancelar e inspeccionar configuración.
Una capacidad no soportada produce `unsupported`, no un método no-op con resultado exitoso.
Mantener campos privados de transporte separados del objeto de estado público.

## 6. Flujo/estados
Inventario y diagnóstico frío no inician servidor, worker ni modelo. `Load` conecta/arranca solo el runtime requerido si ya está instalado y confirma residencia; `Unload` libera únicamente recursos poseídos por Alaira. QVAC usa CPU explícita si no puede fijar GPU; GPU solicitada sin confirmación se reporta `unknown/error`, nunca se declara aplicada. No permitir fallback silencioso a AMD u otro dispositivo.
Si un motor externo ya está cargado, no adoptarlo como propiedad de Alaira salvo contrato y confirmación explícita.
Mostrar claramente backend y modelo seleccionados al confirmar la acción Load.

## 7. Seguridad/recursos
Modelos y runtimes permanecen locales; no descargar software/modelos. Limitar consultas nativas con timeout, serializar operaciones de residencia y no exponer tokens LM Studio. Excluir endpoints remotos LM Link al afirmar inferencia local.
La selección de dispositivo debe estar validada contra inventario observado; nombres ambiguos fallan cerrado.
El tamaño del contexto aplicado no supera límites reportados por el backend y el perfil.
Mantener metadata de formato y cuantización solo cuando el catálogo la ofrece.

## 8. Persistencia/compatibilidad
Reutilizar selección y preferencias actuales de `ChatResidency`. No persistir secretos de conexión. Cambios de protocolo/configuración deben ser aditivos o migrados; runtime/engine versions forman parte del diagnóstico cuando se conocen.
Las rutas de modelos quedan bajo catálogo/biblioteca existente y no se copian a otro índice.
Almacenar solo metadata necesaria de conexión y diagnóstico, nunca valores secretos.

## 9. Fallos/cancelación/recuperación
Timeout, rechazo de carga o introspección faltante producen `error/unknown`; no éxito optimista. Si falla la limpieza, conservar estado incierto y bloquear nueva carga que pueda duplicar memoria. Cancelar carga con mecanismo nativo solo cuando esté soportado.
Si falla conexión LM Studio, informar que el usuario puede iniciar su instalación existente y reconectar; no iniciar instalador.
Si estado local no se puede observar, impedir acciones que exijan certeza de residencia.
Un timeout de lectura no se traduce automáticamente a `unloaded`.

## 10. Aceptación positiva/negativa
Positiva: los tres drivers usan el contrato común aprobado; listado frío no arranca; carga/descarga confirman estado observado; instalación LM Studio sigue opcional; requested/applied/unknown son distintos. Negativa: QVAC sin pin GPU no se etiqueta GPU; no hay fallback AMD silencioso; una instancia externa no se adopta ni descarga; ausencia de readback no se presenta como aplicado.
La suite común debe comprobar errores, cancelación y timeout para cada capacidad que el driver anuncie.
Un driver desconectado no se considera error al listar catálogo local si el contrato admite modo frío.
No presentar velocidad o memoria estimada como medición real.

## 11. Verificación/rollback
Conformidad contra doubles y pruebas de cada lifecycle; live smoke solo con runtime/modelo existente y lock GPU, sin nuevas descargas. Fixture no equivale a validación native. Rollback por driver, conservando contratos G0 y datos de modelos.
El smoke debe registrar versión del runtime, dispositivo solicitado y aplicado, y confirmar ausencia tras Unload.
La evidencia de cada backend se registra por separado; un resultado de llama.cpp no valida otros motores.
El control de LM Studio solo se prueba si ya está instalado y el usuario lo ha iniciado.
