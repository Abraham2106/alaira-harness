# D1 — Integración modular y alcance visual

Fecha: 2026-10-24. Decisión adoptada durante la ejecución autónoma.

El usuario autorizó el swarm y pidió mantener las bases UX/UI de Harness, cambiando únicamente la paleta a ALAIRA. Se mantienen navegación, tipografías, componentes y patrones de interacción de la aplicación base. Las funciones nuevas se integran en sus ajustes existentes; no se replica la consola de la carpeta hermana.

El backend se implementa como plugin Cordis `@deepseek-ai/dsh-host-local-models` en `packages/host/local-models`. Las operaciones de disco, descarga, diagnóstico e inferencia viven en el host. Sus rutas `/api/alaira/local-models` pasan por la autenticación de la conexión local existente. La UI usa los recursos y los primitivos existentes de Harness. No se introduce otro servidor público ni una cuenta obligatoria.

Ollama utiliza el proveedor OpenAI compatible ya existente, con validación del modelo local antes de activarlo. QVAC usa su SDK nativo mediante un adaptador del servicio LLM; las herramientas siguen siendo ejecutadas por Harness. No se modifica el agent loop ni el formato persistente de las sesiones.

Los catálogos se consultan desde el backend local, sin enviar conversaciones o inventario del equipo. La telemetría permanece apagada. El empaquetado queda pausado por la instrucción explícita anterior del usuario.

Fuentes locales inspeccionadas: `deepseek-harness/docs/architecture.md`, `docs/defensive-patterns/README.md`, `docs/defensive-patterns/package-surface.md`, `docs/cookbook/adding-a-package.md`; guía de paleta `../ALAIRA/AGENTS.md`.

Verificación pendiente de integración: build de artefactos seguido de build:check, pruebas de rutas y revisión visual. Esta decisión no acredita soporte de inferencia de un modelo concreto.
