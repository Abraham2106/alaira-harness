# WP2.3 — Prioridad del usuario en la cola local

Fecha: 6 de noviembre de 2026, Costa Rica. Base: d80aa9cd14. Commit 32e2093e94, hooks normales aprobados y sin push. Entrega parcial de Ola 2; no cierre WP2.3/G2.

## Cambio implementado

LocalEngineScheduler conserva una sola operación activa en el proceso, pero ya no trata preparación automática y acciones del usuario como el mismo FIFO. Usa reloj monotónico y una preferencia de cinco segundos para trabajo del usuario, coherente con la preferencia existente en la cola durable CPU. El trabajo antiguo de fondo precede a usuarios que llegan después de ese margen; la prioridad no interrumpe al dueño nativo activo ni promete un tiempo máximo de ejecución.

Load explícito/generación/controles son user; abrir un chat con carga automática usa background. El puerto común ChatEngines/LocalEngineRegistry propaga la clase también a motores sin prepare especializado. llama.cpp conserva su preparación/reutilización/cancelación existente. Si el usuario carga el mismo modelo cuya preparación espera, se promociona esa misma entrada por su señal original; no se aborta un modelo activo ni se crea otra carga por cambiar la prioridad. La señal efectiva de cancelación sigue siendo la del controlador interno del adaptador.

Cancelar un waiter elimina solo su reserva. Release es idempotente y no puede liberar a otro dueño. Drain toma una instantánea de las operaciones reservadas antes de llamarlo. El estado sigue siendo exclusivamente in-memory: no añade CAS durable, exclusión entre procesos, takeover, checkpoints GPU, cuarentena nativa o comprobación de VRAM/unload. Las garantías nativas existentes no se amplían por esta política.

Se normalizaron callbacks y tipos preexistentes en los archivos tocados. Se mantiene max_tokens en el payload de compatibilidad local de llama.cpp, con anotación de deprecación específica: no se cambió el protocolo al campo de OpenAI por una advertencia de SDK. El canonicalizador de modelo se invoca con su driver como receptor. Los valores Reflect se tipan unknown; errores HTTP solo proyectan status numérico.

## Evidencia y límites

- Primer grupo: 25 casos focalizados de cola/registro/chats aprobados. Segundo grupo tras los ajustes: 24 de cola y transporte HTTP/SSE del adaptador aprobados. Los grupos se solapan; no sumar como 49 pruebas distintas. Cubren no preemption, aging por reloj simulado, cancelación, drain y promoción pasando por el adaptador real con runtime nativo sintético, sin segunda carga.
- Tipos agregados host aprobados. Bundle local-models actualizado: 287,80 kB. Hooks normales aprobados, incluyendo lint staged. Las dos anotaciones de deprecación local fueron advertidas como no usadas en ese modo staged; siguen justificadas por el lint tipado que detectó los campos del SDK. Worktree limpio. El último cambio fue formato de una línea de callbacks para cumplir el límite de longitud.
- Composición del perfil web real con home temporal, puerto propio, proveedor sintético y telemetría apagada: aprobada; lectura/herramienta denegada/auditoría y cuatro drivers fríos conservados, proceso terminado y home retirado. [Reporte](Ola2-prioridad-web-2026-11-06.json). Esta comprobación no prueba prioridad sobre una GPU real ni es baseline de modelo.
- La app del usuario se lanzó por petición expresa en 127.0.0.1:3080 y su PID registrado es 26000. Se preservó el perfil privado, GPU RTX2050 fija y telemetría/envíos off. No se reinició el proceso activo durante estas comprobaciones. No se afirma que el proceso ya abierto haya recargado este bundle ni que exista captura visual nueva.

## Dependencias y pendientes

La inspección de spec17 confirmó que la implementación de autoedición espera G2 y worktrees aislados. No se inició WP3.1 ni se saltó esa dependencia. Continúan pendientes en WP2.3: registro/ownership GPU durable, fencing multi-proceso, rango nativo terminado más descarga confirmada antes de liberar, recuperación/reconciliación y evidencia real. La cola CPU de f97b72de02 permanece independiente y conserva su cuarentena; esta entrega no la convierte en GPU.

RC aplazado, DeepSeek excluido, sin descargas de pesos ni uso de cuentas/modelos cloud. Las demás partes pendientes de Ola 2 y las olas 3/4 no se declaran completadas.

## Rollback

Revertir solo el commit de esta entrega y reconstruir local-models vuelve al orden anterior. No borrar perfiles, sesiones, biblioteca, pesos o runs CPU. Un proceso activo conserva su implementación hasta su recarga/reinicio seguro; no terminar procesos del usuario para aplicar una política de cola.
