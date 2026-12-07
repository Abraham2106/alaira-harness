# Rondas de eficiencia: arquitectura

Una ronda compara un único cambio de harness (candidato) contra la base fija en pares por tarea, con Tinsel, y produce evidencia de eficiencia. **Nunca promueve**: la promoción sigue siendo de R1–R5 en campañas. Protocolo y criterios: `alaira/docs/EFICIENCIA-PROTOCOLO.md`.

## Módulos

```
efficiency-round.mts          composition root: solo cablea
eficiencia/
  egress/                     qué puede salir de la máquina (núcleo puro + un adaptador HTTP)
    request.ts                request → modelo tipado; clasifica cada mensaje de usuario por tipo
    provenance.ts             FixtureIndex: cada línea de resultado de herramienta deriva de los fixtures de la tarea
    policy.ts                 reglas independientes (Strategy) sobre el request tipado; violaciones sin contenido
    rate-limit.ts             429 → diario | transitorio, según la respuesta del proveedor
    generation-usage.mjs      uso por generación leído del stream (metering estricto)
    proxy.ts                  gateway: valida, inyecta la llave real, reenvía, log sin contenido, autorización con alcance
  host/                       plugins que DSH carga dentro del proceso evaluado
    workspace-presentation.mjs  ninguna ruta local en el contexto ni en resultados de herramientas
    observer.mjs              observación sin contenido por turno (llamadas, errores, códigos del proveedor)
  round/
    plan.ts                   spec validada → plan congelado con digest (identidad de los recibos)
    evidence.mjs              reglas de dominio compartidas: completitud, control debido, lectura y validación de recibos
    receipts.ts               repositorio append-only, índice de reanudación, lock de ronda
    environment.ts            fábrica del evaluador DSH: todo lo que no es el candidato queda fijado aquí
    surface.mjs               qué puede diferir entre brazos según el cambio declarado
    preflight.ts              captura → equivalencia → alcance autorizado → replay estricto → autotest negativo → manifiesto
    budget.mjs, persistent-budget.mjs  cota de generación por tarea × brazo, persistente entre ventanas
    attempt.ts                (evaluación, reporte de egress) → recibo + señal (función pura)
    runner.ts                 máquina de estados sobre un puerto de intento inyectado
  testing/scripted-model.mjs  modelo de reemplazo en loopback que usa herramientas (preflight y ensayos)
  rounds/*.json               specs de rondas
  schedule.sh, run-window.sh  ventanas de cuota (lee los códigos de salida)
```

## Decisiones y por qué

1. **El evaluado nunca ve la llave real.** DSH habla con un proxy en loopback usando una llave ficticia. El proxy añade la real solo a requests que pasan la política para la tarea y el brazo en curso. Así la validación no se puede saltar desde dentro del proceso evaluado.
2. **La política compara estructura, no strings.** Los mensajes se clasifican por tipo (instrucciones, contexto de sesión, instrucciones heredadas, catálogo de skills) y los catálogos se comparan por entrada. Los resultados de herramientas se validan línea por línea contra los fixtures de la tarea, y grep, contra la línea exacta del archivo. El contenido prohibido se busca en valores decodificados, para que un escape JSON no lo esconda.
3. **El alcance se deriva, no se escribe a mano.** El preflight captura lo que DSH realmente envía en loopback, comprueba que los brazos difieran solo en lo que declara el cambio, y de esa captura derivan los alcances por tarea y brazo. Después lo reproduce en modo estricto (cero bloqueos exigidos) y confirma con un autotest negativo que la política sí rechaza contenido inyectado.
4. **La salida real requiere autorización explícita del contenido.** El preflight escribe `outbound-manifest.json` (qué saldría, por brazo) y su digest. Sin `ALAIRA_EGRESS_AUTHORIZED=<digest>` la ronda termina en `awaiting-authorization` (77). Si cambia lo que saldría, cambia el digest y la autorización anterior deja de valer.
5. **Lo que no es el candidato queda fijado y forma parte del plan:** hogar neutro, UTC, contexto de tiempo apagado, presentación relativa, puente v2, sin shell, observador. Cualquier cambio da otro digest y obliga a usar otro id de ronda, así los recibos de configuraciones distintas no se mezclan.
6. **Las reglas de dominio tienen una sola fuente** (`evidence.mjs`), compartida por runner, recibos, reporte y receta. Antes cada script tenía su propia versión de "completo" y "control debido".
7. **El runner es una máquina de estados sobre puertos.** Orden, control, cortes y estados terminales se prueban con dobles, sin DSH ni proveedor. Los estados terminales se traducen a códigos de salida que el scheduler entiende: 0 completo, 70 incompleto, 74 429 transitorio (respeta Retry-After), 75 429 diario (espera el reset), 76 egress bloqueado, 77 sin autorización, 78 preflight fallido.
8. **Los recibos son append-only y la reanudación es por identidad.** Solo cuenta un intento completo bajo el mismo digest de plan. La infraestructura se conserva como evidencia pero no cuenta. Un segundo lanzador falla por lock.

## Invariantes (probados)

- Ningún request sale sin un alcance autorizado en curso, y uno bloqueado no llega nunca al upstream.
- El modo auditoría (reenvía aunque viole la política) solo se permite hacia loopback.
- Los dos brazos tienen las mismas herramientas, prompt de sistema, contexto de sesión, modelo y tope de salida. El candidato solo puede omitir lo que su cambio declara.
- No sale ninguna llave, ruta local, carpeta personal, nombre de usuario, hora o zona horaria, ni tarea de otra partición. Las selladas nunca se ejecutan.
- Un intento completo no se repite. Un 429 diario espera al reset; uno transitorio, el Retry-After o 15 minutos.

## Ejecutar

```
node --experimental-transform-types --no-warnings --test alaira/eficiencia/egress/*.test.ts alaira/eficiencia/round/*.test.ts alaira/eficiencia/round/*.test.mjs alaira/eficiencia/host/*.test.mjs
ALAIRA_EFF_REHEARSAL=1 node --experimental-transform-types --no-warnings alaira/efficiency-round.mts <spec.json>   # solo loopback
sh alaira/eficiencia/schedule.sh <round-id>                                                                         # real: requiere autorización
```

## Observación sin topes

Con un ID nuevo y ALAIRA_EFF_MEASURE_ONLY=1, el plan fija maxOutput y taskTokenBudget en null. Se usa el mismo comando, preflight y verificador. No se reserva consumo ni se manda un límite de salida al proveedor. Se registra cada solicitud y su uso confirmado; una solicitud sin conciliar no se repite automáticamente. La comparación conserva el control de reintentos, pero no certifica igualdad de presupuesto ni habilita held-out por sí sola. Sin el digest de autorización de ese manifiesto, la ruta real termina antes de leer la credencial. ALAIRA_EFF_REHEARSAL=1 usa exclusivamente loopback, nunca una credencial.