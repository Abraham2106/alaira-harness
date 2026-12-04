# `opencode` como cliente de evaluación: agente limpio

Fecha: 2026-11-25. Autor: agent:claude-sonnet-5-5. Versión probada: `opencode` v2.3.2 en Windows.

## Problema

Una llamada mínima a `opencode run` con el agente por defecto envía unos **12 000 a 14 000 tokens de entrada** a un modelo que solo debe responder "ok". Con Qwen y Nemotron local el modelo recibe únicamente el prompt de la tarea, así que medir con `opencode` sin limpiar cambia el experimento y, con cuota gratuita medida en tokens, la agota en pocas llamadas.

## De dónde sale

Se capturó la petición real (proveedor falso en loopback que registra el cuerpo) en esta máquina:

| Parte | Tamaño aproximado |
|---|---|
| `<available_skills>` (lista de skills instaladas) | 35,6 KB |
| Herramientas "Code Mode" de los servidores MCP | 6,9 KB |
| 13 definiciones de herramientas | 15,5 KB |
| Instrucciones MCP, CodeGraph, entorno y regla del `AGENTS.md` global | ~5 KB |

Los números dependen de lo que cada persona tenga instalado (skills, servidores MCP, `AGENTS.md` global).

## Mediciones con el proveedor falso (tokens estimados como bytes/4, sin tokenizador)

| Variante | System | Herramientas | Total |
|---|---|---|---|
| Agente propio, solo con `system` | 44,7 KB | 13 (15,5 KB) | ~15 258 |
| Denegar solo `skill` y desactivar MCP | 11,9 KB | 13 | ~6 955 |
| Desactivar solo los servidores MCP | 44,7 KB | 13 | ~15 258 (sin efecto) |
| **Denegar toda acción en el agente** | **3,0 KB** | **1 (`skill`, 509 B)** | **~951** |

Denegar todo en el agente ya oculta skills, Code Mode y herramientas; desactivar los MCP además no cambia nada.

## Configuración

`opencode-evalplain.config.json` (en esta carpeta) se copia como `opencode.json` a un directorio de trabajo vacío:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "agents": {
    "evalplain": {
      "description": "Plain answerer for evaluation: every action denied, so no tools, skills or MCP definitions are sent",
      "mode": "primary",
      "system": "Answer the user's message directly. Do not use tools.",
      "permissions": [{ "action": "*", "resource": "*", "effect": "deny" }]
    }
  }
}
```

## Trampas encontradas

- **`opencode` toma el proyecto de la variable de entorno `PWD`, no del directorio real del proceso.** Al lanzarlo desde Node con `cwd`, hay que pasar también `env: { ...process.env, PWD: dir, INIT_CWD: dir }`; si no, responde `Agent not found` y la corrida falla entera.
- Pasar el mensaje por la entrada estándar y ejecutar `opencode.exe` directamente evita `cmd.exe` y la interpretación de caracteres especiales de los datos.
- El agente con `permissions` denegadas se comprobó pidiéndole ejecutar un comando de shell: respondió `NO_TOOLS`.
- `--standalone` hace que use la configuración de la carpeta de trabajo en lugar del servicio en segundo plano.

## Lo que NO se verificó

- Los ~951 tokens están medidos contra el proveedor falso. La cuota gratuita de `opencode/hy4-flash-free` se agotó (con llamadas de ~12 000 tokens cada una) antes de poder confirmar el número con el proveedor real; `retryAfterMs` indicaba unas 22,6 horas.
- No se midió si el modelo responde distinto con este agente limpio que con el agente por defecto.
- El `system` del agente se **añade** a un bloque base de unos 3 KB (entorno y el `AGENTS.md` global), por lo que el modelo no recibe exactamente solo el prompt de la tarea.
