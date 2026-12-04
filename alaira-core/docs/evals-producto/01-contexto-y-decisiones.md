# 01 — Contexto y decisiones

## 1. El sistema en un minuto

- **`alaira-core`**: este repositorio. TypeScript ejecutado por Node sin compilar, sin npm. Decide si un cambio del harness se conserva.
- **DSH (DeepSeek Harness)**: el agente, en otro repositorio. Se ejecuta con `dsh --profile sdk` y habla JSON-RPC. Se configura con *patches* Cordis.
- **Tarea**: `*.task.json` con instrucciones, archivos de entrada y un verificador determinista.
- **Evaluador**: `DshSdkTaskEvaluator` (`src/hosts/dsh-sdk/evaluator.ts`) ejecuta una tarea en un DSH desechable y devuelve verificación y costo.
- **Particiones**: *held-in* (visible al proponente), *held-out* (solo compuerta), *sellada* (una consulta final). El catálogo reservado es `catalogs/confirmatory-alaira-owned`.
- **H3/H4/H5**: controles con modelo real, catálogo de 80 tareas, experimento. H3 a H5 no habían empezado en el último estado documentado (2026-11-16). Desde H5, evaluador, compuerta, catálogo y particiones se congelan.

## 2. Dos vías que no se mezclan

| | Compuerta RSI (existe) | Evaluación de producto (esta suite) |
|---|---|---|
| Pregunta | ¿Mejora a la base? | ¿Alcanza el piso? ¿cuál es la más barata? |
| Criterio | Relativo, R1–R5 | Piso absoluto |
| Modelo | Fijo: control experimental | Varía |
| Dificultad buscada | Base entre 30 % y 70 % | Uso real |
| Calificador | Determinista | Determinista + juez |
| Datos | held-in / held-out / sellada | `dev` / `test` de producto |
| Dependencia | No conoce `src/evals` | Puede reutilizar `src/tasks` y `src/protocol` |

```mermaid
flowchart LR
  C["Casos + política"] --> R["Runner de producto"]
  R --> E["TaskEvaluatorPort<br/>DSH existente"]
  E --> V["Verificador determinista"]
  V -->|pasa y hay texto libre| J["JudgePort"]
  V --> S["Registro de ejecuciones"]
  J --> S
  S --> D["Métricas y decisión"]
  D --> I["Informe / recibo"]
  G["Compuerta R1–R5"] -. sin dependencia .- R
```

## 3. Hechos del código que condicionan el diseño

| Hecho (verificado) | Consecuencia |
|---|---|
| `json-subset` con JSON inválido devuelve `error`, no `fail` | Es fallo del modelo; ver clasificación en 03 §2 |
| Un hijo verificador caído también devuelve `error`, sin checks y con detalle `Verifier child …` | Eso sí es infraestructura |
| `TaskEvaluationResultPort` no devuelve el texto producido | Se agrega el callback opcional `onArtifact` (PE-3.1), único cambio a un archivo del evaluador |
| `DshSdkTaskEvaluator` rechaza `seed`, `temperature`, `stop` y `reasoningEffort` | La petición solo lleva proveedor, modelo y `maxTokens`; el ruido se mide repitiendo |
| `fingerprint()` usa rutas, no bytes | El manifiesto de producto agrega SHA-256 de entrada y patches. Aun así no cubre dependencias de DSH: se declara |
| Si el turno falla, el costo queda `complete: false` | Esa variante no tiene costo comparable |
| La entrada cuenta tokens de caché sin separarlos | Con API, aplicar la tarifa completa puede sobreestimar; se declara |
| Los perfiles llegan a DSH por `profile-patch.ts` (sin confirmar en `main`) | Está en la instantánea; usar `writeProfilePatch` |
| `launcher/compose.ts` aún entrega `alaira-profile-v0`, que un DSH real rechaza | No copiar ese camino; no arreglarlo aquí |
| El evaluador SDK local no es un sandbox | Solo casos y perfiles propios y revisados |
| `DockerDshSdkTextEvaluator` no admite patches de candidato ni modelo real | No se usa en esta versión |
| `alaira-core` no tiene remoto | El bloqueo de fusión empieza como comprobación local |
| `.dsh-home/sessions` tiene 3 archivos de sesión | Hoy no hay tráfico para medir drift; la fase 7 va al final |

## 4. Decisiones de diseño (PD)

**PD-1. Módulo separado.** `src/evals`. Alternativa descartada: ampliar `CampaignEvaluator`, porque está atado a particiones y a la compuerta.

**PD-2. Metadatos junto a la tarea.** `x.task.json` no cambia; `x.case.json` añade familia, división y juez. Alternativa descartada: ampliar `TaskManifest`, porque cambia un formato congelado.

**PD-3. División `dev` / `test`.** Se itera sobre `dev`; se decide con `test`. Un mismo conjunto para ambas cosas se sobreajusta. Meta: 20 `dev` y 40 `test`.

**PD-4. Dónde se exige el intervalo.** En total, modo `lower`. Por familia, modo `point` y cero fallos críticos. Con 5 casos por familia el límite inferior de Wilson no puede superar 0,57 ni con todo correcto. El cargador rechaza pisos inalcanzables. (Esto corrige la idea inicial de exigir el límite inferior por familia.)

**PD-5. Cascada.** Verificador primero; el juez solo se llama si pasa. Ahorra y evita que el juez "perdone" un campo exacto.

**PD-6. Falla cerrado.** Política `draft`, juez sin calibrar o casos sin aprobar ⇒ como mucho `provisional`. Nunca `eligible`.

**PD-7. Juez por puerto.** Primer adaptador: servidor OpenAI-compatible solo en loopback. API externa: paquete opcional, requiere OD-2.

**PD-8. Recibos.** Evitan errores, no fraude: no están firmados. Se ligan a los bytes evaluados, no solo al commit.

**PD-9. Sin realimentación automática.** El diagnóstico es para una persona o agente que edita el perfil. Alimentar al proponente exigiría otra decisión.

**PD-10. Congelación.** PE-3.1 debe integrarse antes de H5. Si H5 ya empezó, la rama espera.

## 5. Decisiones del dueño (OD)

| Id | Qué falta | Qué bloquea | Mientras tanto |
|---|---|---|---|
| OD-1 | Errores semanales absorbibles y minutos de corrección, por familia | Decisión definitiva | Política `draft`; resultados `provisional` |
| OD-2 | Permiso para juez externo | PE-6.2 con red | Solo loopback y dobles |
| OD-3 | Remoto y visibilidad | Activar PE-5.3 | Comprobación local |
| OD-4 | Muestreo de sesiones y retención | PE-7.3 real | Fixtures sintéticos |
| OD-5 | Quién revisa | Cerrar PE-2.3 y PE-4.4 | Casos `draft` |
| OD-6 | Candidatos y tarifas con fecha y fuente | Comparación N3 | Dobles |

Un LLM **no** puede aprobar sus propios casos, etiquetar como humano ni decidir estas filas.

## 6. Fuera de alcance

TTFT (el puerto no lo expone; sí se mide la duración total), Git en los casos v1, adaptador a Batch para agentes de varios turnos, firma criptográfica, panel web y cambios de R1–R5.

## 7. Glosario

**Caso**: tarea más metadatos. **Ejecución**: un caso, una variante, una repetición. **Variante**: modelo + perfil + configuración. **Piso**: precisión mínima. **Tarea completada**: ejecución con todos sus campos correctos. **Smoke**: subconjunto rápido de `dev`. **Recibo**: resultado ligado a los bytes evaluados. **Drift**: caída frente a la historia. **Canario** (aquí): casos fijos nocturnos; no confundir con las cadenas canario de aislamiento de Alaira.
