# Fase 2 — Casos

## PE-2.1 — Cargador

**Leer.** 04 §1, §3, §5; `src/tasks/catalog.ts`.
**Archivos.** `src/evals/suite-loader.ts`, `test/evals/suite-loader.test.ts`.
**Firma.** `loadProductSuite(directory: string, reservedDirectory: string): Promise<ProductSuite>`. Ambas rutas absolutas; `EvalSuiteError` con `code`.
**Pasos.** Cargar tareas con `loadTaskCatalog`; leer `*.case.json`; rechazar enlaces simbólicos; emparejar por id y versión; leer rúbricas y política; aplicar reglas de 04 §5; validar cada muestra con `evaluateTask`; calcular hashes con arreglos ordenados en orden de código.
**Muestras.** `correct` ⇒ `pass`; `incorrect` y `cheating` ⇒ `fail` o `error`; `judgeIncorrect` ⇒ `pass` (solo con juez). Una muestra que no se comporta así es `SAMPLES`.
**Pruebas.** Un caso por código; directorio temporal; orden de archivos no cambia el hash; cambiar un byte de tarea, metadato o rúbrica sí; cambiar política solo cambia `policyHash`; mensaje de `RESERVED_OVERLAP` no contiene el id reservado. Usar una fixture como directorio reservado, no el real.
**Commit.** `feat(evals): strict product suite loader`

## PE-2.2 — Política, rúbricas y semillas

**Leer.** 04 §3, §6, §7.
**Archivos.** `catalogs/product-v1/` con `policy.json`, rúbricas `top-risk` y `live-task`, y tres casos `draft` de `dev`: el ejemplo, uno con riesgo juzgado y uno `files` de F5. Prueba `test/evals/product-catalog.test.ts` que carga el catálogo real.
**Detalle.** `live-task`: correcto si cumple lo pedido sin contradecir la entrada; incorrecto si omite o inventa; desconocido si hace falta información externa. Los casos deben tener muestras. No copiar contenido del catálogo reservado; basta con que el cargador compare hashes.
**Aceptación.** Carga; `policy.status` es `draft`; ningún caso `approved`.
**Commit.** `feat(evals): draft policy, rubrics and seed cases`

## PE-2.3 — 60 casos

**Leer.** 04 §2, §4.
**Pasos.**
1. Preguntar al dueño por tareas típicas reales; si no hay respuesta, usar `origin: "authored"` y decirlo. No leer sesiones.
2. Escribir primero 20 `dev`, validar, confirmar en lotes de 5 a 10.
3. Escribir 40 `test` **sin ejecutar modelos contra ellos** y sin copiar plantillas de `dev` (`groupId` distinto).
4. Marcar 10 `smoke` cubriendo las familias. Marcar `critical` según daño, no dificultad.
5. Crear `docs/evals-producto/REVISION-CASOS.md`: lista para que la persona marque instrucciones, esperado y muestras.

**Prueba.** Distribución exacta de 04 §2 (se activa al completar 60), sin grupos compartidos.
**Aceptación del LLM.** 60 `draft` que cargan. **Cierre real.** Humano aprueba. Hasta entonces el paquete queda `bloqueado` con nota OD-5; PE-8.2 decide con los aprobados.
**Si el agente que ajustará prompts escribió `test`,** anotarlo como amenaza: conoce las respuestas. Preferir otra sesión o persona para ajustar.
**Commit.** `feat(evals): draft product cases (<lote>)`
