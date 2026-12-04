# Base local — checkpoint 4: registro de motores y LM Studio opcional

El objetivo sigue en curso y conserva la ampliación explícita de Ornith. Este incremento implementa el proveedor opcional, pero no certifica inferencia mediante LM Studio ni completa la configuración/perfiles de todos los motores.

## Código

- `engine-registry.ts` define las operaciones de los motores opcionales: estado, carga, descarga e inventario residente. Ollama, QVAC y LM Studio se registran con disposers. `ChatResidency` utiliza ese registro y la cola existente; llama.cpp conserva su pool y adaptador propios. Es un avance parcial hacia la inversión de dependencias, no la ejecución completa de `idea.md`.
- `lmstudio-engine.ts` encapsula el SDK oficial `@lmstudio/sdk` 2.1.0, instalado como dependencia opcional y cargado dinámicamente sólo al conectar. No se instaló ni arrancó la aplicación LM Studio. El driver admite únicamente un servidor HTTP en 127.0.0.1 con puerto explícito; el token local opcional vive en memoria y no aparece en diagnósticos, configuración guardada ni perfiles.
- Inventario de modelos locales mediante el SDK; exclusión de LM Link y resolución de carga forzada con `deviceIdentifier: null`. Cada instancia creada tiene identificador propio y referencia inmutable. Unload preserva instancias ajenas y rechaza reemplazos externos del identificador. Estado consulta la instancia real sin cargar un modelo frío.
- Para una GPU fijada, la carga consulta el hardware del runtime seleccionado, resuelve el nombre exacto y deshabilita los demás índices. Inventario ausente/ambiguo, índices desconocidos, confirmación incompatible de GPU o contexto fuera del límite causan un error visible. Se solicitan límites estrictos de VRAM. La comprobación real en GPU de esta integración sigue pendiente; una devolución de configuración no se presenta como una medición física.
- `LMStudioAdapter` reutiliza el transporte y proyección de mensajes/herramientas de Harness mediante OpenAI compatibility, sin las extensiones específicas de llama.cpp ni el bucle `act()` de LM Studio. El flujo de agentes y ejecución de herramientas no fue sustituido.
- Rutas owner-only `/lmstudio/connect`, `/lmstudio/refresh` y `/lmstudio/disconnect`, con invalidación del catálogo del selector mediante el registro existente. Refresh no descarga el modelo; Disconnect libera sólo lo creado por Alaira y no detiene LM Studio. La activación heredada `/activate` también exige propietario. El formulario usa diccionarios EN/ZH y borra el campo del token tras enviarlo; reconectar tras reiniciar Alaira es explícito.
- Se utiliza la clave del modelo nativo al seleccionarlo en biblioteca, en lugar de su nombre de presentación. La vista del modelo elegido también resuelve metadatos de inventarios externos.
- La preparación coordinada se mide para todos los motores del chat sólo tras confirmar disponibilidad nativa y vigencia de la acción. Incluye cola, verificación y consulta final; puede ser preparación caliente. Su historial acotado queda separado del tiempo nativo de llama.cpp. Este último añadido pasa tipos, pero todavía no tiene una observación de carga nueva.
- El acceso Ornith busca `Ornith`, incluyendo cuantizaciones de terceros, y conserva `ornith-ai` como editor original. Esto mejora descubrimiento y no certifica sus modelos. El candidato oficial `Ornith-1.5-9B-Q4_K_M.gguf` figura con aproximadamente 5,78 GB; supera los 4 GB de VRAM y requeriría evaluar uso híbrido con RAM. No se descargaron pesos de Ornith en este incremento.

## Evidencia observada

[Informe estructurado](Base-local-integraciones-2026-11-02.json), obtenido en la instancia separada 3082. Esa instancia se cerró al terminar; no se reinició el proceso anterior de 3080.

| Recorrido | Resultado |
| --- | --- |
| Perfiles sin autenticación | HTTP 401 |
| Inventario inicial | llama.cpp disponible; Ollama no disponible; QVAC sin comprobar; LM Studio desconectado, sin modelos |
| Reinicio y lectura del registro | Reapareció el mismo perfil de checkpoint 3, V1, un shard y 32 herramientas |
| URL remota para LM Studio | HTTP 400, rechazada antes de conectar |
| Conexión a 127.0.0.1:1234 sin servidor | HTTP 400, aviso explícito; 1687 ms |
| Estado tras fallo de conexión | Desconectado, sin modelo cargado |

No había servidor escuchando en 1234 ni ejecutable en las dos rutas habituales de instalación de Windows comprobadas. Esto no descarta una instalación portátil en otro lugar. No se generó un servidor simulado ni se instaló LM Studio para producir una evidencia artificial. Inferencia, tool calling y confirmación física de la RTX 2050 a través de este proveedor permanecen sin validar.

## Comprobaciones

Tipos de host y UI: exit 0. Bundles de los dos paquetes generados. SDK añadido con pnpm 11.28.5 mediante versión exacta, sin actualizar el gestor; se preserva la licencia MIT incluida en la dependencia. Sin suites de tests por instrucción del usuario.

React Doctor full, limitado al paquete UI: exit 0; 55 archivos, 60/100 y 46 advertencias, sin errores. Advierte sobre complejidad, componentes grandes, patrones existentes de ProviderEditor y fixtures. No equivale al anterior análisis changed de cuatro archivos: no se infiere una regresión comparando alcances distintos. No se hizo limpieza masiva ni se modificaron supresiones para subir la puntuación. La revisión visual y el clic de descarga siguen sin comprobarse en navegador; la automatización había sido deshabilitada por Work.

Compilación global y tipos agregados se reservan para la entrega integrada. La observación de conexión cubre el código previo a los últimos ajustes de promoción de errores, límite de contexto y preparación común; esos ajustes sí pasan tipos y bundle, pero no se les atribuye inferencia validada.

## Continuación y reversión

Pendiente: generalizar parámetros y perfiles para los motores existentes sin sustituir sus implementaciones; completar fuentes/variantes y compatibilidad real; validar Ornith; medir preparación común en cargas reales; revisar persistencia de vínculos activos y pasar compilación/tipos globales. LM Studio requiere un backend real compatible para acreditar la ruta positiva. Telemetría y envío de sesiones siguen desactivados, sin modificación de sus políticas.

Revertir únicamente los cambios de este objetivo, preservando pesos, registros y sesiones. Para retirar la integración opcional, retirar su driver/registro y la dependencia opcional de forma coherente con el lockfile; no borrar datos de LM Studio ni sus instalaciones. La instancia de comprobación y sus scripts/datos permanecen fuera de `deepseek-harness`, la raíz pública.

Fuentes primarias: [SDK oficial](https://github.com/lmstudio-ai/lmstudio-js), [OpenAI compatibility](https://lmstudio.ai/docs/developer/openai-compat), [autenticación local](https://lmstudio.ai/docs/developer/core/authentication), [Ornith oficial](https://github.com/ornith-ai/Ornith-1), [GGUF oficiales de Ornith](https://huggingface.co/ornith-ai/Ornith-1.5-9B-GGUF/tree/main). Las declaraciones de modelo, licencia y capacidad siguen sujetas a la variante concreta; no se trataron como benchmarks propios.
