# Checkpoint — coordinación común de motores

WP1.1 integrada en0d6e1b1193 con hooks normales aprobados y árbol limpio, ejecución directa del agente principal. No nuevos agentes, cuentas, pesos ni telemetría. G1 sigue pendiente de APIs/policy/auditoría/RC y de sus comprobaciones integradas.

## Resultado

ChatResidency consume un único contrato ChatEngines. No importa clases concretas ni contiene ramas por llama.cpp, Ollama, QVAC o LM Studio. Selección, estado nativo, carga, descarga, alias y capacidad se resuelven a través del registro; llama-driver reutiliza el pool/preparación existentes.

```mermaid
flowchart LR
    Chat[ChatResidency] --> Port[ChatEngines / LocalEngineRegistry]
    Port --> Queue[LocalEngineScheduler compartido]
    Port --> Llama[Proyección llama.cpp]
    Port --> Other[Implementaciones locales existentes]
    Llama --> Pool[Pool / procesos propios]
    Llama --> Model[ModelDriver / transporte existente]
```

Un Unload o cambio de motor exige confirmación de liberación. Unknown impide iniciar el reemplazo y se muestra como error. Las cargas superadas se vuelven a comprobar después de esperar y consultar estado. Los errores/cargas se identifican por provider+modelo; usar un mismo alias en dos motores no cruza sus estados. La normalización de alias Ollama reside en su implementación.

El protocolo ModelDriver reutiliza catálogo/stream/dispose y conserva la propiedad de cierre existente. El registro local no inventa otro dueño de procesos. Los otros motores aún no publican un bridgeModelDriver común; eso corresponde a WP2.2 y su conformidad no se presume. El bridge llama.cpp distingue cancelación y deadline sin publicar motivos privados.

## Evidencia

- Regresión inicial transporte/chats:30casos pasados.
- Registro/chats final:19casos pasados, incluyendo unknown al liberar, supersesión en cola, alias e identidad compartida entre proveedores.
- Transporte/conformidad tras distinguir deadline/cancel:17casos pasados con HTTP/SSE local real y respuestas sintéticas. No son llamadas cloud ni certificación de GPU.
- Tipos, lint acotado y bundle host comprobados. Logs privados wbs-w1-registry-*.log y wbs-w1-driver-terminal-tests.log bajo .runtime, fuera del repositorio publicable.
- Smoke nativo de la coordinación nueva: [W1-registry-native-2026-11-03.json](W1-registry-native-2026-11-03.json). RTX2050, contexto32768 confirmado desde /props bajo la memoria disponible, salida configurada8192; Load41,025s, respuesta19,977s, primer output19,818s,3tokens. VRAM453→3289→453MiB, inventario sin carga, Unload y cierre limpio. Lock liberado. No es throughput sostenido ni prueba de llenar32k/generar8192tokens.

El smoke cubrió la nueva coordinación y puente de lifecycle. Después se añadieron la distinción de error deadline/cancel, el cortocircuito de estado cloud, la revalidación posterior al probe y ajustes de procedencia/tipos; esas partes se comprobaron por transporte/tipos, sin repetir GPU por ramas que no cambian el recorrido normal de carga.

## Continuación y rollback

Completar WP1.2 con bridges OpenRouter/DeepSeek y límites explícitos; revisar L4/L5 antes de integrar policy/auditoría/RC. No fusionar lanes antiguos a ciegas. WP1.1 no cierra G1 ni el objetivo de cinco olas.

Rollback limitado al commit de este registro y su documentación. Preservar pesos, homes, sesiones, locks de otros procesos y lanes anteriores; los owners nativos y la selección RTX2050 se reutilizan.
