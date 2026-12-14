# Segunda revisión de Alaira

Corte inicial `b8ce0acf24`. Se usó la numeración del plan de ingeniería de 00 a 11. El plan de evaluación de producto y la hoja de ruta de seis fases son documentos independientes.

## Cambios comprobados

| Fase | Hallazgo | Cambio y evidencia |
| --- | --- | --- |
| 05 Simplificar el meta-harness | La evaluación calculaba las huellas de los archivos y volvía a abrir los prompts. Una modificación entre lecturas podía asociar el texto a otra versión del archivo. | En eval-compose cada archivo se lee una vez. El hash y la proyección usan el mismo búfer. El lector de disco y el de archivo verificado usan el mismo orden, tope de 32 KiB y rechazo de interpolaciones. Se comprobó el digest completo con un prompt anidado y un archivo que solo aporta su huella. No se garantiza una instantánea atómica del árbol entero. |
| 07 Adaptación de Hermit | Varias rondas podían ocupar el contexto con el mismo parche y la misma nota. | Se conserva la observación más reciente por digest y puntuación. Se verifican incluso los duplicados y se conservan puntuaciones distintas del mismo parche. Las tasas fuera de [0,1] no pasan al modelo. Pruebas de manipulación, tamaño, aislamiento y cronología. |
| 08 FreeHand y The Bitter Lesson | El proponente no veía los límites de su turno ni el gasto anterior de la ronda. | Medidor opcional independiente de la memoria. Dos rondas con dos candidatos muestran 0 y 26 tokens de proponente en cada ronda. Se comprueban límites restantes, ausencia de datos reservados, compatibilidad al omitir las opciones y rechazo de reanudación si cambia el medidor. |
| 10 Calidad de producto | Tipos desactualizados, dos pruebas que modelaban contratos antiguos y tres copias de la configuración predeterminada. | Sincronización con el compilador de CI, controles de rollback y comparación, prueba de paridad núcleo, plugin y Cordis. Se mantiene el arranque desactivado. |

El medidor es informativo. Mide solo los tokens observados del proponente en la ronda y su límite de salida. No otorga permisos ni sustituye la contabilidad del host. Ver [configuración](../../../alaira-core/README.md#candidate-history). La adaptación de Hermit sigue limitada a un historial de desarrollo con ocho lecturas y 16 KiB. No se exportan trazas completas. La fase 06 requiere inferencia real y validación independiente.

## Código sin consumidor visible

Se analizaron 420 archivos con el compilador TypeScript. El alcance incluye fuentes del núcleo, CLI, scripts, adaptadores, paquetes Alaira y pruebas. Los tipos sin valor de ejecución, los paquetes de terceros y los consumidores externos quedan fuera. Referencia no implica ejecución. Se resolvieron los alias de paquete y las reexportaciones antes de contar usos.

| Referencias de 402 valores exportados del núcleo | Cantidad |
| --- | ---: |
| Otro archivo fuera de pruebas | 279 |
| Solo pruebas entre los demás archivos | 74 |
| Solo referencias internas del módulo | 38 |
| Sin referencia detectada aparte de su declaración o reexportación | 11 |

Las 11 entradas restantes pertenecen a API explícita. Decisiones para la próxima revisión de compatibilidad:

- **PROTECT** `verifyKernelIntegrity`, `verifyUserlandArtifacts`, `mountUserlandGuards` y `loadSurfaceManifest`. La suite de núcleo no observó llamadas a estas funciones. Probar directamente los puntos de entrada públicos y entradas corruptas antes de considerar su retiro.
- **INVESTIGATE** `identitiesEquivalent`, `patchDigest`, `mapWorktreeDelta` y `buildPassRateReport`. No hubo llamadas en los informes de V8. Antes de deprecar, contrastar sus contratos con los consumidores instalados y publicar una ruta de migración.
- **KEEP** `journalGenesisDigest`, `DEFAULT_SELF_IMPROVING_ENABLED` y `PARTITIONS`. Son valores exportados. La cobertura de funciones no mide su lectura.

El análisis acotado al núcleo habría señalado también `applySealedRegression`, `evaluatorRuntimeDigest` y `createDockerUserlandExecutor`. Se verificaron consumidores en self-improving y task-suite. La importación dinámica desestructurada de `pairStudyReceipts` se confirmó en dos pruebas. De 21 llamadas a importación dinámica, tres tienen destino no literal en pruebas de eval-nightly, pre-merge y docker-isolation. Revisión manual necesaria si cambian sus rutas.

## Cobertura de ejecución y riesgos

Los 607 archivos de V8 de la corrida final dieron 148/155 módulos cargados y 1010/1112 funciones con nombre observadas al menos una vez. Ningún informe vacío. Las posiciones corresponden al código transformado. Se excluyen funciones anónimas. No es cobertura de líneas, ramas ni escenarios. Los siete módulos sin carga incluyen cinco de contratos y dos con consumidores en los plugins, runtime-identity y userland-executor.

- **Alta prioridad**. En la suite del núcleo no se observó ejecución de 17/23 funciones con nombre de tasks/isolation ni 7/8 de hosts/dsh-sdk/docker. Requieren una ejecución aislada con el entorno y la imagen admitidos. El socket Docker no fue accesible en esta sesión.
- **Alta prioridad**. Faltan llamadas directas en profile/integrity (8/8) y loop/lineage-panel (8/8) dentro de esta medición. Las pruebas de plugins se ejecutan aparte y su cobertura no se agrega a estos datos.
- **Media prioridad**. Revisar la cancelación del proponente en launcher/compose y los tres orígenes de valores por defecto. La prueba de paridad detecta divergencias antes de cambiar la composición del host.
- **Riesgo de evaluación**. La memoria compactada no indica cuántas veces se repitió una edición. Para medir frecuencia usar el diario original. La mejora de utilidad del medidor sigue sin medir. Comparar las cuatro combinaciones de historial y medidor con los mismos padres, semillas, presupuesto y verificador.

## Reproducción

Ejecutar desde la raíz en un checkout compilado, con Node 24 y sin cambios de commit durante la suite.

```sh
node alaira/scripts/audit-exports.mjs > /tmp/alaira-exports.json
node alaira/scripts/audit-exports.test.mjs
node alaira/scripts/audit-coverage.test.mjs
cov="$(mktemp -d)"
(cd alaira-core && NODE_V8_COVERAGE="$cov" node --experimental-transform-types --no-warnings --test --test-concurrency=2 'test/**/*.test.ts' 'packages/*/test/**/*.test.ts')
node alaira/scripts/audit-coverage.mjs "$cov" > /tmp/alaira-coverage.json
pnpm exec vitest run packages/alaira/ --maxWorkers=1
node --experimental-transform-types --no-warnings --test --test-concurrency=2 alaira/eficiencia/egress/*.test.ts alaira/eficiencia/round/*.test.ts alaira/eficiencia/round/*.test.mjs alaira/mix/*.test.ts
ALAIRA_DSH_CHECKOUT="$PWD" ALAIRA_REAL_DSH_BIN="$PWD/apps/cli/lib/bin.js" node --experimental-transform-types --no-warnings --test --test-concurrency=1 alaira-core/test/hosts/dsh-sdk-real.test.ts alaira-core/test/hosts/dsh-sdk-delegation.test.ts
```

| Control | Aprobadas | Omitidas | Fallos |
| --- | ---: | ---: | ---: |
| Núcleo antes | 673 | 28 | 0 |
| Núcleo después | 676 | 28 | 0 |
| Plugins después | 374 | 14 | 0 |
| Operación y salida de solicitudes | 115 | 0 | 0 |
| SDK con CLI DSH y modelo local simulado, subconjunto adicional | 21 | 0 | 0 |
| Analizadores | 2 | 0 | 0 |

No sumar las pruebas del SDK al total del núcleo. La corrida adicional incluye pruebas repetidas y habilita cuatro controles opcionales. Los controles de importaciones y arquitectura pasaron sin excepciones. Las 155 declaraciones se verificaron contra una segunda compilación limpia con pnpm exec tsc. TypeScript 6 y el ejecutable de CI 7.1 beta ordenan miembros de forma distinta.

En la primera ejecución de plugins fallaron dos casos. El rollback con un registro ajeno falla antes de consultar el límite de retención. Ahora se prueban por separado el registro ajeno y uno válido lleno, comprobando que ninguno cambia el puntero. El segundo caso permitía modificar mensajes del host pese a formar parte del digest del plan desde 8c7c44fd9e. Se exige que una repetición idéntica sea comparable y que un cambio de mensajes altere la huella. Los parches de perfil del candidato se transportan por separado. No se cambiaron las reglas de admisión.
