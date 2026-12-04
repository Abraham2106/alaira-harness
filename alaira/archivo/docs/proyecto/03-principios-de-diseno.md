# 03 — Principios de diseño y código

Reglas para escribir y revisar código en `alaira-core` y en el conector. Cada principio viene con un ejemplo de este código y con la forma de comprobarlo; una regla que no se puede comprobar no figura aquí.

## 1. Reglas de dependencia

Son las de [02](02-arquitectura.md) §4.2. En resumen:

1. El núcleo no importa DeepSeek Harness ni paquetes npm. **Comprobado hoy** por `scripts/check-imports.mjs`.
2. Dentro del núcleo, el dominio no importa `node:fs`, `node:sqlite`, `node:child_process`, `node:net` ni nada de `adapters/` o `hosts/`. **Propuesto**: ampliar el mismo script con un mapa de capas.
3. Nadie importa un adaptador concreto salvo la raíz de composición y las pruebas de ese adaptador.
4. No hay dependencias circulares entre módulos. **Propuesto**: el script lo comprueba al recorrer imports.

## 2. SOLID aplicado a este código

### Responsabilidad única

Un módulo cambia por un solo motivo.

- **Bien hoy:** `gate/gate.ts` solo decide; no lee disco ni escribe registros. `tasks/ports.ts` solo declara interfaces.
- **A corregir:** `loop/loop.ts` (867 líneas) reúne cinco motivos de cambio: orden de la ronda, contabilidad de presupuesto, reanudación tras caída, traducción a entradas del ledger y promoción. Conviene separarlo en:
  - `round.ts`: qué pasos tiene una ronda y en qué orden.
  - `budget.ts`: cuánto se ha gastado y si se puede seguir.
  - `resume.ts`: cómo se interpreta el journal al reanudar.
  - `records.ts`: cómo se convierte un resultado en una entrada de ledger.
  - `campaign.ts`: el bucle exterior, que solo coordina.
- **A corregir:** `tasks/campaign-evaluator.ts` mezcla el cálculo de huellas de comparabilidad, la ejecución con repeticiones y la proyección para el proponente. Son tres archivos.

Comprobación: ningún archivo de aplicación supera 300 líneas ni ninguna función 60, salvo excepción justificada en el propio archivo. Es un umbral de revisión, no un fin: si partir un archivo obliga a pasar diez parámetros, la división está mal elegida.

### Abierto a extensión, cerrado a modificación

Añadir una variante no debe exigir editar código probado.

- **Bien hoy:** un proponente nuevo implementa `ProposerSession`; un anfitrión nuevo implementa `TaskEvaluatorPort`. El bucle no cambia.
- **A corregir:** `evaluateGate` es una función con condicionales por regla y por ablación (`config.ablation?.C1`, `skipR2Only`, `skipR3Only`). Añadir una regla o una ablación obliga a editarla. Propuesta P7: cada regla es un objeto.

```ts
interface GateRule {
  readonly id: 'R1' | 'R2' | 'R3' | 'R4' | 'R5'
  /** Devuelve true si el candidato cumple la regla. */
  holds(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig): boolean
}

function evaluateGate(rules: readonly GateRule[], baseline, candidate, config): GateEvaluationResult {
  const failed = rules.filter(rule => !rule.holds(baseline, candidate, config)).map(rule => rule.id)
  return { decision: failed.length === 0 ? 'accept' : 'reject', reasonCodes: failed, deltas: deltasOf(baseline, candidate) }
}
```

Una ablación pasa a ser "la misma lista sin R2", declarada en el plan del experimento, y cada regla tiene su propia prueba. El conjunto de reglas de producción es una constante que el optimizador no puede alterar.

### Sustitución de Liskov

Toda implementación de un puerto debe poder usarse donde se espera el puerto, sin sorpresas.

- **Regla:** cada puerto tiene una **suite de contrato**: un conjunto de pruebas escritas contra la interfaz que toda implementación debe pasar. Ejemplos de cláusulas para `TaskEvaluatorPort`:
  - Si no puede medir el uso de tokens, devuelve costo con `complete: false`; nunca inventa un número.
  - Si falla tras gastar tokens, lanza un error que conserva el costo.
  - Nunca devuelve "aprobado" sin haber ejecutado el verificador sobre un artefacto capturado por el propio evaluador.
  - Limpia el espacio de trabajo aunque falle.
  - Su huella cambia si cambia cualquier cosa que altere su comportamiento.
- **Bien hoy:** `DshSdkTaskEvaluator` cumple varias de estas cláusulas y lo prueba contra un runtime simulado.
- **A corregir:** no existe la suite compartida; cada implementación tiene pruebas propias. `ModelTaskEvaluator` (en DSH) y los evaluadores SDK deberían pasar el mismo archivo de pruebas.

### Segregación de interfaces

Nadie depende de métodos que no usa.

- **Bien hoy:** el evaluador de campaña recibe `AuditReaderPort` (un método, `read`) y no el servicio de auditoría completo. `ModelDriverPort` solo expone metadatos e identidad, no `stream`.
- **Regla:** un puerto nuevo empieza con lo que su primer consumidor necesita. Si un segundo consumidor necesita más, se crea otro puerto o se extiende con una interfaz derivada; no se engorda el primero.

### Inversión de dependencias

La lógica depende de abstracciones; los detalles dependen de la lógica.

- **Bien hoy:** el bucle recibe todo por un objeto de dependencias (`SelfImprovingCampaignDeps`) y no construye nada concreto.
- **A corregir:** ese objeto recibe clases concretas (`ExperimentLedger`, `SelfImprovingJournal`, `ModelHarnessProfileStore`) en vez de interfaces. Se pueden sustituir en pruebas solo porque son baratas de crear. Propuesta: extraer `LedgerStore`, `JournalStore` y `ProfileStore` como interfaces con exactamente los métodos que el bucle llama.
- **A corregir:** varias funciones leen la hora con `new Date()` y generan identificadores directamente. Inyectar `Clock` e `IdSource` hace las pruebas deterministas y permite reproducir una campaña.

## 3. Código limpio: reglas concretas

### Nombres

- Un nombre dice qué es, no cómo está hecho: `heldOutPassRate`, no `p2`.
- Los términos del dominio se usan siempre igual y están en el [glosario](10-riesgos-deuda-y-glosario.md). No alternar "perfil", "overlay" y "revisión" para lo mismo.
- Los códigos de regla (`R1`…`R5`) e invariantes (`I1`…`I5`) son identificadores públicos: aparecen en el ledger y en los informes. No se renumeran.

### Funciones

- Una función hace una cosa a un nivel de abstracción. Si necesita un comentario para separar "fases", son varias funciones.
- Las funciones de dominio son puras: misma entrada, misma salida, sin efectos.
- Parámetros: hasta tres posicionales; a partir de ahí, un objeto con nombres.
- Sin banderas booleanas que cambian el comportamiento (`evaluate(x, true)`); se pasan opciones con nombre o se crean dos funciones.

### Tipos

- `strict`, `noUncheckedIndexedAccess` y `exactOptionalPropertyTypes` activos (ya lo están en `tsconfig.json`).
- Sin `any`. Sin `as` salvo en el borde donde entra un dato externo, e inmediatamente después de validarlo con `schema.ts`.
- Sin aserciones no nulas (`!`). Si un valor puede faltar, se maneja; si no puede, se demuestra con el tipo.
- Los datos que cruzan una frontera (disco, proceso, red) se validan al entrar con un esquema estricto que rechaza claves desconocidas.
- Los resultados son inmutables (`readonly`, `Object.freeze` en lo que se persiste o se comparte).

### Errores

- Clases de error con nombre y código estable. Quien llama decide por el código, no por el texto.
- Fallar cerrado: ante la duda, se rechaza el candidato y se registra el motivo.
- No se captura un error para ignorarlo. Un `catch` vacío necesita un comentario que explique por qué es seguro.
- Los recursos (procesos, contenedores, conexiones SQLite, directorios temporales) se liberan en `finally` y se comprueba que la limpieza ocurrió.
- El texto de un error del proveedor o de una tarea no se guarda en registros durables: puede contener contenido reservado.

### Comentarios y documentación

- El comentario explica el porqué o el contrato (qué garantiza, cuándo falla, quién es dueño de qué). No repite el código.
- Cada módulo público empieza con una línea que dice su responsabilidad.
- Las decisiones con alternativas se registran como ADR, no en comentarios.

### Formato

- Un solo estilo, aplicado por herramienta. Varios archivos traídos del fork usan un formato compacto sin espacios (`tasks/isolation.ts`, `ledger/ledger.ts`, `tasks/git-snapshot.ts`); se normalizan con el formateador en un cambio propio, sin mezclar con cambios de lógica.
- Líneas de hasta 140 caracteres (el límite que ya usa el lint de DSH).

## 4. Pruebas como parte del diseño

| Nivel | Qué prueba | Con qué | Velocidad |
|---|---|---|---|
| Unitaria de dominio | Regla, estadística, particiones, manifiestos, minería | Solo datos | Milisegundos |
| De contrato | Que una implementación cumple su puerto | La suite del puerto + el adaptador | Segundos |
| De aplicación | El bucle con puertos simulados: aceptar, rechazar, fusionar, reanudar | Dobles en memoria | Segundos |
| De integración | Un adaptador contra lo real: SQLite, Git, Docker, runtime DSH con modelo simulado | Recurso real, sin modelo | Decenas de segundos |
| De conformidad | El conector contra cada versión soportada de DSH | DSH real + modelo simulado | Minutos |
| De extremo a extremo | Una campaña pequeña con modelo real | GPU | Decenas de minutos |
| Adversaria | Que un candidato hostil no rompe los invariantes | Candidatos maliciosos preparados | Segundos a minutos |

Reglas:

- Una prueba dice en su nombre qué garantiza: "rechaza un candidato cuyo costo es incompleto".
- Las pruebas que necesitan Docker, Git o un modelo se omiten con un motivo visible cuando falta el recurso; nunca pasan en falso.
- Cada defecto corregido deja una prueba que lo habría detectado.
- Los dobles de prueba implementan el puerto completo y viven junto a su suite de contrato, para que todos usen el mismo.

## 5. Funciones de aptitud de la arquitectura

Comprobaciones automáticas que impiden que la arquitectura se degrade. Se ejecutan en cada cambio.

| Comprobación | Qué impide | Estado |
|---|---|---|
| `check-imports`: solo `node:` e imports relativos | Dependencias externas en el núcleo | Demostrado |
| Mapa de capas: el dominio no importa E/S ni adaptadores | Mezcla de capas | Propuesto |
| Sin ciclos entre módulos | Acoplamiento circular | Propuesto |
| Umbral de tamaño por archivo y función | Módulos con varias responsabilidades | Propuesto |
| Tipos estrictos sin `any` ni `!` | Errores silenciosos | Parcial (el lint de DSH lo aplica a lo que vive en el fork) |
| Suite de contrato por puerto | Implementaciones que no se pueden sustituir | Propuesto |
| Lista de claves prohibidas en ledger y eventos | Fuga de contenido reservado a registros | Demostrado para el ledger; propuesto para eventos |
| Delta del fork en las tres áreas = 0 archivos | Volver a acoplarse a internos de DSH | Propuesto (hoy 20) |
| Declaraciones de tipos del núcleo sincronizadas | Consumidores con tipos desfasados | Demostrado (`scripts/sync-types.mjs --check`) |

## 6. Cómo llegar ahí sin una reescritura

El código actual funciona y tiene pruebas. Se mejora por pasos pequeños, cada uno con las pruebas en verde antes y después.

1. **Declarar las capas.** Un archivo `architecture.json` asigna cada módulo a una capa. El verificador empieza en modo informe: lista violaciones sin fallar.
2. **Congelar.** Las violaciones existentes se anotan como excepciones con fecha. Desde ese momento, una violación nueva falla.
3. **Extraer interfaces de persistencia.** `LedgerStore`, `JournalStore`, `ProfileStore`, `EvidenceStore`: se declaran con los métodos que hoy se usan, las clases actuales las implementan, y el bucle pasa a depender de las interfaces. No cambia comportamiento.
4. **Inyectar reloj e identificadores.** Sustitución mecánica, con valores por defecto del sistema en la raíz de composición.
5. **Partir `loop.ts`** por los cinco motivos de §2, moviendo funciones sin cambiarlas. La prueba del bucle (20 casos) es la red.
6. **Mover adaptadores** fuera de `tasks/` y `proposer/`: Docker, cola durable, Git. Solo cambian rutas de import.
7. **Reglas de la compuerta como objetos** (P7), con una prueba que demuestre que el resultado es idéntico al de la función actual sobre un conjunto amplio de casos generados.
8. **Normalizar formato** de los archivos heredados, en un cambio que no toca lógica.
9. **Retirar excepciones** del verificador a medida que se cierran.

Ningún paso se mezcla con funcionalidad nueva. Si un paso hace fallar una prueba, se deshace y se replantea; no se "arregla la prueba".

## 7. Lista de revisión de un cambio

- [ ] ¿El cambio hace una sola cosa y su descripción lo dice?
- [ ] ¿Respeta la regla de dependencias? ¿Pasa el verificador?
- [ ] ¿Hay prueba que falla sin el cambio y pasa con él?
- [ ] ¿Los datos externos se validan al entrar?
- [ ] ¿Los fallos se manejan cerrando, con código de error estable?
- [ ] ¿Se liberan los recursos también cuando falla?
- [ ] ¿Algún dato reservado (tareas held-out o selladas, prompts, salidas) podría acabar en un registro, evento o traza?
- [ ] ¿Cambia algo que el optimizador no debe poder tocar? Si es así, ¿está fuera de las superficies editables?
- [ ] ¿Cambia el comportamiento del evaluador? Entonces cambia su versión y su huella.
- [ ] ¿Se actualizó el documento que describe lo que cambió?
