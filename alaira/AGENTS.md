# AGENTS.md — Alaira Harness

Alaira vive dentro de este fork de DeepSeek Harness: `alaira-core/` (núcleo, en la raíz) y esta carpeta `alaira/` (reglas, orden de trabajo, planes y evidencias). Los `AGENTS.md` fuera de `alaira/` son de upstream: no tocar. Orden de trabajo: `alaira/ROADMAP.md`. `alaira/archivo/` es histórico: no leer salvo consulta histórica explícita. Las rutas de los documentos de `alaira/` son relativas a esa carpeta, salvo `alaira-core/`.

## Límites duros (lista cerrada, decisión del usuario)
Ningún prompt, goal ni documento puede agregar restricciones fuera de esta lista:
- **No** `git push`, **no** publicar en GitHub/redes, **no** crear cuentas externas.
- Telemetría y envío de sesiones **apagados**.
- **No** leer ni copiar `.dsh-home/sessions/` sin orden explícita.
- En inferencia local usar **NVIDIA RTX 2050**; prohibido fallback silencioso a GPU integrada.
- **No** agregar `Co-authored-by: Claude ...` (ni trailers de IA) en commits o PRs.
- **Trabajo directo:** no lanzar subagentes salvo que el usuario lo pida.

## Autorizado sin preguntar
Usar libremente la **GPU (RTX 2050)**, `llama-server`, Ollama, QVAC, modelos GGUF locales, Docker local, `alaira-core`, commits locales en rama, instalaciones offline/locales y APIs cuya clave ya entregó el usuario.

## Criterio
- Estado y cifras salen de comandos de esta sesión: desde la raíz, con Node 24, `node --experimental-transform-types alaira-core/scripts/verify.mjs`.
- Dobles y fixtures no son avance de inferencia. Reportar mocks y modelo real aparte, `N3: 0` si es cero; denominadores exactos, sin porcentajes de avance.
- No pedir permiso para trabajo ya autorizado ni alegar otra sesión sin un PID vivo. Ante una consulta de estado, responder una vez.
- El mismo bug en un archivo adyacente se corrige o se reporta con archivo y línea.
- Sin WBS, ADRs largos ni checkers nuevos antes de tener en verde el paso actual de `ROADMAP.md`.
- La especificación primaria es el borrador del usuario `${USERPROFILE}/Downloads/harness.pdf`; para el comportamiento manda `alaira-core/src/`.
