# Base local — checkpoint 5: configuración QVAC por variante

Estado: incremento de host implementado; objetivo general en curso.

## Cambios

- `model-definitions.ts`: se reutiliza el validador estricto existente como `parseModelDefaults`; la variante admite `engineDefaults.qvac` sin cambiar sus defaults de llama.cpp. Contexto 512–65536, salida 16–8192, temperatura 0–2 y top-p >0–1. QVAC rechaza cacheType y thinking; requiere declaración del motor.
- `qvac-adapter.ts`: carga, fitter y resolución de contexto consultan esa configuración. Contexto limitado por política de despliegue; salida limitada a medio contexto. Un handle retenido conserva el contexto enviado durante su carga hasta recarga explícita; cambiar ajustes no modifica su contexto anunciado. Temperatura de una petición explícita tiene prioridad; su límite de salida no supera el configurado.
- `index.ts`: guardar/consultar configuración por chat admite QVAC. Las mutaciones utilizan la cola de control existente y preservan los defaults de llama.cpp.
- El estado distingue configuración solicitada y enviada. `applied: null`/`appliedSource: unavailable` expresa falta de lectura nativa del contexto; no presenta la solicitud ni el plan del fitter como contexto aplicado. El campo enviado describe carga, no parámetros de generación que nunca se enviaron al cargar.

## Evidencia real

Instancia separada de Harness en 127.0.0.1:3082 con home independiente y motores compartidos solo como binarios. No se cargaron pesos ni se inició el SDK QVAC en esta observación. Se cerró exclusivamente esta instancia al terminar.

- Una definición previa que declaraba solo llama.cpp rechazó seleccionar QVAC con `session/model-unavailable`. Se conserva esa observación en `Base-local-qvac-definition-rejection-2026-11-02.json`. Después se declaró QVAC explícitamente como candidato en el registro aislado; esto no acredita compatibilidad nativa.
- Guardar `thinking: true` para QVAC respondió 400.
- Guardar contexto 4096, salida 512, temperatura 0.4 y top-p 0.9 y volver a consultarlos respondió correctamente.
- Los defaults previos de llama.cpp quedaron iguales.
- QVAC siguió `checked: false`, sin probe iniciado, antes/después.
- Resultado en `Base-local-qvac-config-2026-11-02.json`.
- Tipos host y bundle tsdown pasaron antes de la observación. La corrección posterior del campo `submitted` limita su contenido a lo enviado en la carga; tipos host finales exit 0; bundle final exit 0 (257.21 kB).

## Pendiente

Editor UI de configuración QVAC, lectura nativa si un SDK futuro la ofrece, perfiles reproducibles de otros motores y validación positiva de carga/generación con estos overrides. No se ejecutaron suites de tests por instrucción del usuario. No hay nueva evidencia de GPU, contexto nativo, VRAM o herramientas QVAC en este checkpoint. La política existente de dispositivo no se modificó; la GPU fijada de llama.cpp sigue siendo la RTX 2050. Ornith, parámetros de Ollama, recorrido positivo LM Studio y comprobaciones globales del objetivo siguen pendientes.
