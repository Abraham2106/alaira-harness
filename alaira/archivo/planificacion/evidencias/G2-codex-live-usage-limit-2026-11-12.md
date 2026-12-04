# G2 live Codex 6/6 — usage limit (G2 OPEN) — 2026-11-12

Estado: fail honesto. **G2 sigue OPEN.** Sin commit ni push. Sin upgrade Pro. Sin cuenta nueva. Sin Nemotron/GPU. Sin C0–C7.

## Codex disponible, no usable para 6/6

- CLI: `codex` **0.159.3** (`C:/nvm4w/nodejs/node_modules/@openai/codex/bin/codex.js`).
- Login: ChatGPT ya existente (`account: chatgpt`). No se pidió cuenta nueva ni API de pago.
- Bloqueo: `You’ve hit your usage limit. Upgrade to Pro`. Requisito exacto para reintentar: cuota ChatGPT/Codex restante **o** un plan de pago. No se gastó dinero.

## Qué se corrió

Runner `.runtime/g2-codex-suite.mjs` (equivalente vigente): catálogo honesto de 6 tareas, `skippedTasks: []` (incluye `git-snapshot@1.0.0`), `--ephemeral`, workdirs `tmpdir/alaira-codex-*`. No se tocó `.dsh-home`. No se mató llama-server.

Recibo: [G2-codex-live.json](G2-codex-live.json)

| Campo | Valor |
| --- | --- |
| at | 2026-11-12T14:21:12.139Z |
| catalogHash | `b2d7e120ac256620de8cf80c48b52e176b87b205200cd8d4a6d024946594b221` |
| catalogTasks / executed | 6 / 6 |
| skippedTasks | `[]` |
| passed | `false` |
| score | **0/6** (todas `error`, ~6–9 s) |

Tareas: `files-greeting@1.0.0`, `git-snapshot@1.0.0`, `git-snapshot@1.0.1`, `json-status@1.0.0`, `text-checks@1.0.0`, `text-greeting@1.0.0`. Mensaje común: usage limit + MCP `http://127.0.0.1:8080/mcp` cerrado (incidental). El runner salió 0 con `passed:false`.

El 5/5 de [G2-codex-2026-11-11.json](G2-codex-2026-11-11.json) (1.0.0 skipped) **no** sustituye este 6/6.

## Pivot del mismo slice

Sin Pro y sin cuenta nueva, G2 no se cierra. El mismo slice pasa a UI de campaña local: [Campaign-ui-start-status-2026-11-12.md](Campaign-ui-start-status-2026-11-12.md).
