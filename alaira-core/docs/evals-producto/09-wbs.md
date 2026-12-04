# 09 — WBS

Tamaño relativo: **S** (una sesión corta), **M** (una sesión larga), **L** (varias sesiones). No son compromisos de fecha. Ejecutor: **LLM**, **H** (humano), o ambos.

## 1. Alcance en árbol

```
PE  Evaluación de producto
├── PE-0 Preparación        0.1
├── PE-1 Dominio            1.1  1.2  1.3  1.4
├── PE-2 Casos              2.1  2.2  2.3
├── PE-3 Ejecución          3.1  3.2  3.3  3.4
├── PE-4 Juez               4.1  4.2  4.3  4.4
├── PE-5 Smoke y fusión     5.1  5.2  5.3
├── PE-6 Lotes              6.1  6.2
├── PE-7 Drift              7.1  7.2  7.3
└── PE-8 Cierre             8.1  8.2
```

## 2. Paquetes

| Id | Entregable | Depende de | Tam. | Ejecutor | Necesita | Ficha |
|---|---|---|---|---|---|---|
| PE-0.1 | Worktree y documentación confirmada | — | S | LLM | Autorización del dueño para crear ramas | [0](paquetes/fase-0.md) |
| PE-1.1 | Tipos, puertos, esquemas, capas | 0.1 | M | LLM | — | [1](paquetes/fase-1.md) |
| PE-1.2 | Estadística y pisos | 1.1 | S | LLM | — | [1](paquetes/fase-1.md) |
| PE-1.3 | Costo por tarea completada | 1.1 | S | LLM | — | [1](paquetes/fase-1.md) |
| PE-1.4 | Clasificación y puntero JSON | 1.1 | S | LLM | — | [1](paquetes/fase-1.md) |
| PE-2.1 | Cargador de suite | 1.1, 1.2 | M | LLM | — | [2](paquetes/fase-2.md) |
| PE-2.2 | Política, rúbricas y 3 casos semilla | 2.1 | S | LLM | — | [2](paquetes/fase-2.md) |
| PE-2.3 | 60 casos en borrador | 2.2 | L | LLM + H | — | [2](paquetes/fase-2.md) |
| PE-3.1 | Captura de artefacto y registro SQLite | 1.1 | M | LLM | Antes de H5 | [3](paquetes/fase-3.md) |
| PE-3.2 | Runner reanudable | 1.4, 2.1, 3.1 | M | LLM | — | [3](paquetes/fase-3.md) |
| PE-3.3 | Decisión, informe y CLI | 1.2, 1.3, 2.2, 3.2 | L | LLM | — | [3](paquetes/fase-3.md) |
| PE-3.4 | Diagnóstico y regla de escalado | 3.3 | S | LLM | — | [3](paquetes/fase-3.md) |
| PE-4.1 | Prompt y lectura del veredicto | 1.1 | S | LLM | — | [4](paquetes/fase-4.md) |
| PE-4.2 | Juez loopback | 4.1 | M | LLM | — | [4](paquetes/fase-4.md) |
| PE-4.3 | Calibración | 1.2, 3.3, 4.1 | M | LLM | — | [4](paquetes/fase-4.md) |
| PE-4.4 | Juez en el runner, dos etapas y CLI | 3.3, 4.2, 4.3 | M | LLM | — | [4](paquetes/fase-4.md) |
| PE-5.1 | Sujeto, smoke y recibo | 3.3, 4.4 | M | LLM | — | [5](paquetes/fase-5.md) |
| PE-5.2 | `pre-merge-check` y regresión plantada | 5.1 | M | LLM | — | [5](paquetes/fase-5.md) |
| PE-5.3 | Plantilla de CI | 5.2 | S | LLM; activa H | OD-3 para activar | [5](paquetes/fase-5.md) |
| PE-6.1 | Noche local y puerto de lotes | 4.4 | M | LLM | — | [6](paquetes/fase-6.md) |
| PE-6.2 | Adaptador remoto | 6.1 | M | LLM | **OD-2** | [6](paquetes/fase-6.md) |
| PE-7.1 | Estadística de drift | 1.2 | S | LLM | — | [7](paquetes/fase-7.md) |
| PE-7.2 | Buzón de muestras | 1.1 | M | LLM | OD-4 para datos reales | [7](paquetes/fase-7.md) |
| PE-7.3 | Comando de drift | 4.4, 5.1, 6.1, 7.1, 7.2 | M | LLM | OD-4 para `live` | [7](paquetes/fase-7.md) |
| PE-8.1 | Tipos publicados y README | 5.2, 6.1, 7.3 | S | LLM | — | [8](paquetes/fase-8.md) |
| PE-8.2 | Medición real (M2–M4) | 2.3, 5.1 | L | LLM + **H** | OD-1, OD-5, OD-6, modelo | [8](paquetes/fase-8.md) |

## 3. Dependencias

```mermaid
flowchart LR
  P01[0.1] --> P11[1.1]
  P11 --> P12[1.2] & P13[1.3] & P14[1.4] & P31[3.1] & P41[4.1] & P72[7.2]
  P12 --> P21[2.1] --> P22[2.2] --> P23[2.3]
  P11 --> P21
  P14 --> P32[3.2]
  P21 --> P32
  P31 --> P32 --> P33[3.3] --> P34[3.4]
  P12 --> P33
  P13 --> P33
  P22 --> P33
  P41 --> P42[4.2] --> P44[4.4]
  P41 --> P43[4.3] --> P44
  P12 --> P43
  P33 --> P43
  P33 --> P44 --> P51[5.1] --> P52[5.2] --> P53[5.3]
  P33 --> P51
  P44 --> P61[6.1] --> P62[6.2]
  P12 --> P71[7.1]
  P71 --> P73[7.3]
  P72 --> P73
  P44 --> P73
  P51 --> P73
  P61 --> P73
  P52 --> P81[8.1]
  P61 --> P81
  P73 --> P81
  P23 --> P82[8.2]
  P51 --> P82
```

**Ruta crítica de ingeniería:** 0.1 → 1.1 → 1.2 → 2.1 → 3.2 → 3.3 → 4.3 → 4.4 → 5.1 → 6.1 → 7.3 → 8.1.

**Ruta crítica de valor:** los 60 casos, su revisión humana, la calibración y el modelo real. Ninguna se acelera con más código; conviene empezar PE-2.3 en cuanto exista PE-2.2.

## 4. Hitos

| Hito | Paquetes | Criterio |
|---|---|---|
| M1 | 0, 1, 2.1–2.2, 3 | [10 §5](10-verificacion.md) |
| M2 | 8.2 parcial | 20 `dev` con modelo real |
| M3 | 4 + etiquetas | Calibración válida |
| M4 | 2.3, 8.2 | Decisión sobre `test` |
| M5 | 5 | Regresión bloqueada |
| M6 | 6.1, 7 | Noche y alerta |

## 5. Orden con un solo agente

0.1 · 1.1 · 1.2 · 1.3 · 1.4 · 2.1 · 2.2 · 3.1 · 3.2 · 3.3 · 3.4 · 4.1 · 4.2 · 4.3 · 4.4 · 5.1 · 5.2 · 5.3 · 6.1 · 7.1 · 7.2 · 7.3 · 8.1 · 2.3 (en paralelo humano) · 8.2. PE-6.2 solo con OD-2.

En un mismo worktree hay un solo escritor. No se paralelizan paquetes que toquen `package.json`, `architecture.json`, `main.ts` o `ESTADO.md`.

## 6. Recortes si falta tiempo

1. Omitir 6.2 y 5.3. 2. Aplazar 7. 3. Medir solo 20 `dev` (todo queda `provisional`). **No recortar:** división `dev`/`test`, denominador completo, calibración ni revisión humana.
