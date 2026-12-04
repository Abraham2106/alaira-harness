# WP2.7 fase A — Revisión principal, primera ronda

Estado de primera ronda: needs_fixes (histórico; ver cierre de correcciones al final). Revisado el bundle de lane/L11-task-suite-a en89fa80660b y las fuentes de50b3c723be. NO integrado en alaira/main (HEAD e156566928); la rama externa conserva ambos commits y su worktree. Sus cambios de tsconfig/lock son locales a esa rama, no una integración en la rama principal. No se modificó su lane ni se lanzaron nuevos agentes.

## Alcance válido reconocido

Catálogo y cinco verifiers sintéticos sobre artefactos explícitos, sin ejecución de candidatos, baseline ni aislamiento OS. El reporte del agente afirma31pruebas/typecheck/bundle aprobados; la revisión principal aquí no repite esas suites, sino que comprueba condiciones adicionales ausentes. La evaluación sintética no cierraWP2.7completa ni G2. WP2.4 queda como inspección sin implementación aceptada.

## Correcciones solicitadas antes de integración

1. **P1 — Hash y comportamiento pueden divergir por mutación.** `manifest.ts` devuelve definición y árbol mutables; `TaskCatalog.from` congela solo el array; runner congela resultado/checks solo superficialmente. Sobre el bundle entregado, cambiar `definition.manifest.verifier.expected` después de parsear hizo pasar un contenido distinto manteniendo el mismo manifestHash. Corregir propiedad/inmutabilidad profunda de la definición y datos derivados, y evitar alias mutables hacia el JSON original (especialmente json-subset.expected). No basta readonlyTypeScript o congelar el contenedor. Prueba: intentar cambiar esperado/fixtures/límites/requires tras parsear/catalogar no puede cambiar la evaluación ni dejar huellas inconsistentes. Revisar también DEFAULT_LIMITS compartido.

2. **P1 — Colisión estructural en JSON canónico.** `canonical.ts` usa `const sorted = {}` seguido de `sorted[key] = ...`; la clave JSON `__proto__` activa el setter heredado y desaparece de la serialización. Bundle confirmado: `hashValue(JSON.parse('{"__proto__":{"x":1}}')) === hashValue({})`. No es una colisión criptográfica deSHA256, es pérdida de datos antes de calcularlo. Usar un objeto sin prototipo o definición segura de propiedades propias; conservar todas las claves JSON a cualquier profundidad. Añadir caso anidado y diferencias legítimas de manifest/input/artifact hash. La reserva de rutas por sí sola no protege json-subset.expected ni el hashValue exportado.

3. **P2 — Parser anunciado como estricto acepta campos desconocidos.** `parseTaskManifest({...valid,unexpectedField:true})` se aceptó en el bundle. No hay rechazo de claves ajenas en root/input/limits/metric/verifiers conocidos. Corregir validación de campos y versiones soportadas, manteniendo la distinción acordada: capacidad/verifier/modalidad no soportados →unsupported; estructura inválida o error tipográfico →error/rechazo de manifiesto. No convertir indiscriminadamente datos inválidos en unsupported.

4. **P2 — Construcción de catálogo vacío inconsistente.** `loadTaskCatalog` rechaza directorio vacío pero `TaskCatalog.from([])` devuelve un catálogo válido. Alinear ambos caminos si el contrato es rechazo de catálogo vacío, como afirma el reporte, o documentar y justificar la diferencia. Comprobar ambos entrypoints.

## Reproducción ejecutada

Proceso Node24 contra `file:///C:/ah/wt/L11-task-suite-a/packages/alaira/task-suite/lib/index.js`, solo lecturas de su catálogo y objetos sintéticos en memoria. Resultado:

```json
{"immutable":false,"changedVerifierPassed":"pass","hashUnchanged":true,"unknownAccepted":true,"protoHashCollision":true,"emptyCatalogAccepted":true}
```

La primera invocación usó una ruta absoluta Windows sin fileURL y falló al importar; la segunda corrigió únicamente la URL y ejecutó la reproducción. No se tocaron archivos ni se ejecutó texto candidato/Git/procesos de modelos. No evidencia de baseline ni explotación sobre código del usuario.

## Reentrega y coordinación

El dueño externo corrige solo su paquete/tests/README en la misma rama, entrega commits acotados y actualiza su evidencia. No necesita repetir el typecheckagregado de6GB ni builds globales por cada ajuste: ejecutar casosnuevos y tipos/bundle de su paquete; reservar la integración principal para root. Mantener fixtures explícitamente sintéticos, sin GPU/cuentas/claves/pesos. No tocar main, core, policy, audit ni archivos compartidos nuevos. Root conserva su incremento local de herencia de autoridad en ToolPolicy y lo integra antes de revisar el merge de esta rama para evitar pisar pnpm-lock.yaml.

Siguiente: primera corrección del agente externo, revisión de estos casos y luego integración por root. Esto es la primera ronda de revisión; no abrir trabajo adicional de WP2.2/2.4/CLI sin coordinación.


## Correcciones e integración por root — 2026-11-03

Por instrucción explícita del usuario, root corrigió la entrega en el merge pendiente de `lane/L11-task-suite-a` sobre `alaira/main`. No se modificó el worktree externo. Antes se preservaron los cambios locales de ToolPolicy en `93b1239d20`.

- Definiciones: snapshot propio de JSON esperado y congelación profunda mediante `dsh-util-values`; límites predeterminados congelados. Catálogos copian las definiciones y congelan todo el árbol; resultados congelan checks y copian métricas.
- Canonicalización: diccionario sin prototipo conserva `__proto__` anidado; rechaza ciclos, arrays dispersos y valores no JSON. Comparación JSON exige propiedades propias.
- Parser: campos permitidos explícitos en las estructuras conocidas, incluidos expected-file y git diff. Suite soportada `1.0.0`; versiones distintas son errores. Verificadores/capacidades/modalidades desconocidos conservan `unsupported`.
- Ambos caminos rechazan catálogos vacíos.
- Integración: referencia host del agente, alias de fuentes, dependencia local/lockfile, índice de paquetes y READMEs bilingües corregidos como biblioteca. No se monta en perfiles ni cambia la UI.

Validación ejecutada por root: 48/48 pruebas (31 originales y 17 regresiones), tipos del paquete, lint del paquete y emparejamiento bilingüe aprobados. Se comprueba además host y bundle antes del commit final. La instalación offline global no pudo resolver metadata ya ausente de Algolia; no se descargó nada ni se ejecutaron scripts. Para la única nueva dependencia interna se registró el enlace workspace en lockfile y se creó su junction local, equivalente al enlace del gestor.

Alcance aceptable: únicamente WP2.7 fase A sintética. G2, baseline, ejecución/confinamiento de candidatos, runs durables y WP2.4 siguen pendientes. No se repitieron pruebas cloud/GPU para cambios de datos puros.


Cierre confirmado: merge `21fdd44cbd`, conservando ambos commits externos. Comprobación agregada del host con heap de 6 GB: EXIT=0. Bundle filtrado: EXIT=0, 33.62 kB. Smoke contra el bundle compilado confirma definición inmutable, mutación rechazada, campos desconocidos rechazados, ausencia de la colisión estructural y rechazo de catálogo vacío. Las cinco tareas conservan el hash de catálogo `ae06e09d40ddf6b733526ae7089e9fbe6d200d0d26ee2781eb532b4ead9246e4`. Hooks normales aprobados (lint, bilingüe, whitespace, metadata de proveedores y vendor manifest). Se corrigió una discrepancia LF/CRLF de los registros bilingües antes del commit; no se omitió ningún hook. Estado: accepted_phase_A / integrada. WP2.7 completa y G2 permanecen abiertas.
