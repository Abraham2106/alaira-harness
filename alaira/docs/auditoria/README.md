# Auditoría de Alaira

Ver la [segunda revisión, fases 05, 07, 08 y 10](REVISION-02.md) para el análisis por símbolo, la cobertura y los resultados posteriores.
Punto inicial de este corte en `8459f6d733`. Ejecutar desde la raíz con Node 24, TypeScript del repositorio y pnpm. El analizador usa el inventario de Git con los contenidos del árbol actual. Para comparar versiones usar árboles limpios.

```sh
node alaira/scripts/audit-source.mjs > /tmp/alaira-source.json
python3 alaira/scripts/dependencies.py > /tmp/alaira-graph.json
node alaira-core/scripts/check-imports.mjs
node alaira-core/scripts/check-architecture.mjs
node node_modules/typescript/bin/tsc -p alaira-core --diagnostics
```

## Alcance y señales de código obsoleto

Se analizaron los cuerpos JS y TS de alaira-core/src, packages/alaira/*/src y alaira, excluyendo archivo, evidencias, declaraciones y sufijos test y spec. El inventario de dependencias cubre los [488 paquetes](DEPENDENCY_GRAPH.md). La revisión de [upstream](UPSTREAM.md) cubre otras superficies con métodos diferentes. No se atribuye cobertura de ejecución a un análisis estático.

| Métrica del analizador | Inicio | Tras la limpieza |
| --- | ---: | ---: |
| Módulos | 329 | 330 |
| Funciones con cuerpo | 2911 | 2906 |
| Grupos con cuerpo textual idéntico de al menos 100 unidades UTF-16 | 11 | 2 |
| Funciones exportadas por nombre con una sola mención del identificador | 14 | 14 |
| Propiedades distintas leídas como process.env.X | 46 | 46 |

La búsqueda de referencias por nombre en el resto del repositorio encontró cada uno de los 14 nombres en al menos dos archivos, contando declaraciones y pruebas. El JSON incluye ubicaciones. Un nombre puede coincidir accidentalmente, y los consumidores dinámicos pueden no dejar referencias. No borrar por frecuencia.

## Decisiones y plan de retiro

| Decisión | Evidencia y acción |
| --- | --- |
| DELETE | Se retiró el observador de Scout duplicado. Solo difería el nombre del plugin. El lanzador y su prueba importan ahora el observador de eficiencia. El plan calcula la huella del archivo realmente ejecutado. Regenerar el plan de Scout si cambia la huella, sin mezclar resultados anteriores. |
| MERGE | Cuatro validadores de fechas usan calendar.ts y tres validadores de objetos comparten util.ts. Mantener los mensajes de error específicos de cada esquema. |
| REPLACE | El historial usa digestPatches del bucle. Un parche demasiado grande ya no oculta los anteriores que caben. Se mantienen ocho lecturas, 16 KiB y la comprobación de integridad. |
| SIMPLIFY | Se consolidaron las rutas HTTP y la espera por cuotas. Véanse [operación](OPERACION.md) y las pruebas de schedule.test.mjs para los códigos 74 y 75. |
| KEEP | Los dos grupos restantes son transacciones SQLite locales de drift-store y run-store, y validación de enteros en el núcleo y un plugin. Evitar añadir una dependencia entre capas solo para reducir el contador. |
| PROTECT | Conservar contratos de drivers, comandos CLI, perfiles publicados, historial de campañas, política de herramientas, datos reservados y código generado reproducible. No inferir abandono a partir de ausencia de llamadas internas. |
| INVESTIGATE | Verificar consumidores externos de shouldEscalate, requiredFloor y las utilidades de proponentes antes de deprecarlas. Los adaptadores de contenedores requieren además pruebas con Docker. |

## Arquitectura y deuda priorizada

El recorrido auditado pasa por rsi-auditado, launcher/compose, loop/campaign, evaluación de base, proponente, preflight, evaluación del candidato, decisión y registro. La activación solo procede tras aceptación. La recuperación utiliza el manifiesto, el diario y el puntero. El verificador de arquitectura aceptó 155 archivos sin excepciones. Ver [evolución](EVOLUCION.md) y [ensayos](APRENDIZAJE.md).

El analizador cuenta sentencias de control, casos, capturas y ternarios por función, aislando funciones anidadas. No cuenta operadores lógicos ni calcula complejidad ciclomática exacta.

| Prioridad y punto | Ramas / anidación | Criterio para dividirlo |
| --- | ---: | --- |
| 1. loop/campaign.ts, runCampaign | 73 / 4 | Aislar decisiones puras de coste y parada solo con equivalencia de diario, reanudación y promoción. |
| 2. mix/approved-baseline.ts | 56 / 5 | Separar validación y ejecución conservando la firma del plan y los rechazos de entradas alteradas. |
| 3. task-suite/src/model-evaluation.ts | 39 / 7 | Reducir anidación con pruebas de abortos, uso parcial y limpieza de recursos. |
| 4. self-improving/src/host-start.ts y launcher/compose.ts | 39 / 4 y 37 / 3 | Medir el coste por etapa antes de cambiar la composición o la inicialización. |

En este entorno con pruebas concurrentes, tres procesos Node nuevos tardaron 4301, 2010 y 2287 ms en importar launcher/compose.ts con transformación de tipos. RSS máximo de proceso entre 104680 y 105260 KiB. TypeScript revisó 423 archivos en 37 s con 238084 K de memoria declarada, sin emitir artefactos. Estas medidas son orientativas y no representan el arranque del host completo ni latencia del proveedor.

## Verificación del corte

El núcleo en d237477eeb completó 701 pruebas con 673 aprobadas, 28 omitidas y cero fallos. El observador compartido pasó 5/5 casos. La primera corrida concurrente con commits había rechazado una reanudación por cambio de configuración. El manifiesto incluye la revisión Git. Mantener HEAD estable mientras se evalúan campañas y al repetir esta suite.

```sh
node alaira/recipes/scout-observations.test.mjs
cd alaira-core
node --experimental-transform-types --no-warnings --test --test-concurrency=2 'test/**/*.test.ts' 'packages/*/test/**/*.test.ts'
```
