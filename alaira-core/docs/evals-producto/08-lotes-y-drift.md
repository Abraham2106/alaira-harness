# 08 — Lotes y drift

## 1. Suite completa sin nadie esperando

**Local:** no existe descuento por lote. `scripts/eval-nightly.mjs` encadena, por variante y con presupuesto de tiempo, `eval run --phase execute`, descarga/carga del juez por el operador o comando configurado, `--phase judge` y `report`. La reanudación del registro hace el resto. Si el bloqueo de GPU está ocupado, sale con 1 y no espera ni lo roba.

La primera versión no carga ni descarga modelos: requiere que el operador prepare el servidor de cada etapa. No fingir una noche desatendida si hace falta intervenir.

**API por lotes:** sirve para el **juez** (una llamada independiente por caso). No para agentes de varios turnos con herramientas.

```ts
// referencia: src/evals/ports.ts (PE-6.1)
export interface BatchJudgeItem { readonly customId: string, readonly request: JudgeRequest }
export interface BatchJudgePort {
  fingerprint(): string
  submit(items: readonly BatchJudgeItem[]): Promise<{ readonly batchId: string }>
  poll(batchId: string): Promise<{ readonly state: 'running' | 'ended' }>
  results(batchId: string): Promise<readonly { readonly customId: string, readonly reply: JudgeReply }[]>
}
```

- `customId` = `j-` + primeros 40 hexadecimales de `hashValue(ExecutionKey)`.
- `batchId` se persiste inmediatamente después de `submit`; al reanudar se consulta, no se reenvía. Una caída entre aceptar el proveedor y persistir puede duplicar el gasto: se guarda la intención antes y, al reanudar sin `batchId`, se exige intervención.
- Las respuestas pueden llegar desordenadas. Se exige el conjunto exacto: id desconocido o duplicado ⇒ error de lote completo; ausente, expirado o fallido ⇒ `failed`/`transport`.
- Un lote parcial deja ejecuciones `judge-pending`: el informe es `incomplete`. Nunca se quitan del denominador.
- No comparar costos de lote con costos síncronos.

## 2. Drift: dos series

| Serie | Entrada | Detecta |
|---|---|---|
| `canary` | 10 casos smoke de `dev` | Cambios de modelo, motor, DSH o perfil |
| `live` | Muestra real consentida | Cambios en lo que se pide y calidad real |

Caída en ambas: sospechar del sistema. Solo en `live`: sospechar de las entradas o de la rúbrica. Son hipótesis; confirmar a mano.

## 3. Muestra viva

El núcleo no lee sesiones de DSH. Consume un buzón JSONL neutral con `LiveSample` (02 §3), que exportaría un adaptador posterior en el fork.

- `consent` debe ser literalmente `true`; sin él se rechaza.
- Detectores mínimos rechazan (no "limpian") líneas con: claves privadas PEM, cadenas `sk-`/`ghp_`/`AKIA` de longitud típica, JWT, correos y rutas de usuario de Windows/Unix. Son una red de seguridad incompleta, no una garantía de anonimato.
- Máximo 64 KiB por muestra; 20 por noche; orden por `sha256(fecha + ':' + sampleId)` y se toman las primeras. Determinista e independiente del orden de llegada.
- Con poco tráfico se toma todo hasta 20: el 1–5 % sería cero.
- Sin respuesta esperada: juez + rúbrica `live-task`. Auditoría humana mensual de 10 veredictos, si hay datos.
- Juez solo loopback salvo OD-2. Textos 14 días; luego solo puntuaciones. El borrado lo implementa `purgeExpired(now)`, que solo elimina archivos regulares con nombre esperado dentro de su directorio, tras comprobar que no es enlace simbólico.

## 4. Alerta

Punto nocturno: `{ date, series, passed, graded, unknown, contextDigest }`. `unknown` cuenta en el denominador.

- Menos de 10 calificadas ⇒ `insufficient-sample`; no entra en la historia.
- Historia: últimas 14 noches válidas **con el mismo `contextDigest` de juez, rúbrica y variante**, anteriores al punto. Menos de 14 ⇒ `warming-up`. Cambiar el juez reinicia la serie; un cambio de perfil o modelo se marca en el informe y **no** reinicia la serie `canary` (justo eso se quiere detectar). Por tanto `contextDigest` incluye solo juez, rúbrica, suite y serie.
- `m` = media de las 14 tasas; `sd` = desviación muestral (n−1); `b = sqrt(m(1−m)/graded)`.
- Umbral = `m − 2·max(sd, b)`. Alerta si `rate < umbral`.
- Además alerta `unknown-high` si `unknown/graded > 0,20`.
- Si m es 1, `b` y `sd` son 0: cualquier fallo alertaría. Usar `p = (m·g + 1)/(g + 2)` en `b`, con g = `graded`.

Vector: historia `[.8,.85,.75,.8,.9,.8,.85,.8,.75,.8,.85,.8,.8,.85]`, 20 calificadas: m = 0,814286; sd = 0,041271; p = (0,814286·20+1)/22 = 0,785714; b = sqrt(p(1−p)/20) = 0,091752; umbral = 0,630782. Con 13/20 (0,65) no alerta; con 12/20 (0,60) sí.

2σ produce falsas alarmas por azar: es señal para investigar, no para revertir solo. No crea tareas, no cambia perfiles y no avisa fuera del equipo.

## 5. Del fallo al caso

1. Un humano confirma el fallo.
2. Reescribe el caso sin datos personales (`real-sanitized`) y la respuesta esperada.
3. Entra como `draft` en la **siguiente versión** del catálogo (`product-v2`).
4. División asignada por `hash(groupId)` módulo 3: 0 ⇒ `dev`, 1–2 ⇒ `test`, **antes** de usarlo para ajustar. Si ya se ajustó mirando ese fallo, va a `dev`.
5. Nunca entra en held-out ni sellado, ni en un catálogo congelado.
