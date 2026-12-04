# Proponente del host: conexión y regresiones

Fecha: 2026-11-11. Rama de trabajo: `alaira/main`, HEAD `e1977159d6`, con cambios locales preexistentes. Avance del goal activo; no representa cierre de G1–G4 ni validación científica.

## Cambios comprobados

- El host estándar entrega al `ProposerAdapter` el driver y `createDefaultModelProposerHook`, seleccionando el provider/model configurados.
- El prompt del hook contiene el paquete de evidencia held-in: síntomas, fragmentos de checks, etiquetas causales y tareas representativas. Identifica esa evidencia como datos no confiables.
- Sin driver/hook o parches explícitos de fixture, el adapter rechaza con `NOT_CONFIGURED`. Se eliminó el parche prefabricado implícito.
- Las importaciones entre los paquetes afectados usan sus entradas públicas compiladas. La primera comprobación de los bundles con Node falló al cargar TypeScript de `src`; se corrigieron los imports y la comprobación posterior pasó.
- La prueba de auditoría de admisión usa el servicio Audit realmente registrado, en lugar de asignar una propiedad a un Context sin proveedor activo.
- Se añadieron referencias de paquete en inglés/chino para proposer, self-improving y harness-profile, con sus registros de emparejamiento.

## Evidencia de regresión

Antes de corregir las fuentes, las tres verificaciones nuevas fallaron: cero llamadas al proposer desde el host, prompt sin evidencia del síntoma y aceptación de un parche ficticio sin configuración. Después pasaron.

Última ejecución focalizada:

```powershell
node node_modules/vitest/vitest.mjs run packages/alaira/self-improving/tests/host-start.spec.ts packages/alaira/proposer/tests/model-json.spec.ts packages/alaira/proposer/tests/miner-proposer.spec.ts packages/alaira/self-improving/tests/self-improving.spec.ts packages/alaira/harness-profile/tests
```

Resultado: **8 archivos / 18 pruebas aprobadas**, duración 31,28 segundos. Usa drivers fixture y auditoría real; no consume GPU ni proveedores externos. Esta ejecución incluye las correcciones de lint en las fuentes y el ajuste de la prueba del proveedor Audit.

## Verificaciones adicionales

| Comprobación | Estado observado |
|---|---|
| `tsc -b packages/alaira/proposer packages/alaira/self-improving` | EXIT 0 después de las modificaciones de fuentes. |
| Bundles `harness-profile`, `proposer`, `self-improving` | EXIT 0; reconstruidos después de las modificaciones de fuentes. |
| Importar `proposer/lib/index.js` y `self-improving/lib/index.js` con Node normal | EXIT 0; sin loader de TypeScript. |
| Emparejamiento de referencias bilingües y enlaces corregidos | EXIT 0: nueve pares consistentes, incluido el README raíz. |
| Lint focalizado final | EXIT 0. El primer pase detectó 38 diagnósticos en los archivos examinados; se corrigieron y el pase final aprobó los once archivos examinados. |
| `build:check` agregado | Client PASS (328,33 s); host FAIL (568,76 s, EXIT 2). Faltan referencias de proyectos Alaira en `tsconfig.host.json` (TS6307), hay errores de tipos en otras pruebas y una declaración de local-models sin construir (TS6305). El comando se inició antes de las últimas correcciones; no certifica la revisión final como build global limpio. |
| Enlaces Markdown | El chequeo del corpus encontró ocho referencias obsoletas a anclas del README. Se actualizaron en ambos idiomas, con ancla `develop` explícita en el README chino; una verificación posterior de los 18 documentos afectados por este avance terminó con cero infracciones. No se declara un segundo pase global del corpus. |

Logs locales: `.runtime/goal-proposer-oxlint-2026-11-11.log`, `.runtime/goal-build-check-2026-11-11.log` y `.runtime/goal-proposer-md-links-2026-11-11.log`, desde la raíz Alaira Harness. `git diff --check` terminó con EXIT 0; las fuentes nuevas también pasaron el lint focalizado. No se registra una instalación, commit o push como resultado de este avance. Un intento de ejecutar el script de documentación mediante pnpm inició su resolución automática del workspace y se interrumpió; la verificación se ejecutó directamente con los binarios existentes. El lockfile conserva la fecha de modificación anterior a esta intervención (17:45:38 UTC).

## Identificación de fuentes

SHA-256 de los archivos tras las modificaciones verificadas:

| Archivo bajo `deepseek-harness` | SHA-256 |
|---|---|
| `packages/alaira/proposer/src/proposer.ts` | `82f48e13e87eee975a3637f7c2b11e591ea9896d8a8900d2fd4401f19c84fe01` |
| `packages/alaira/proposer/src/model-json.ts` | `150933e539384940d796772c70660c57a5e766f4177d063acb4659148ef8afc0` |
| `packages/alaira/self-improving/src/host-start.ts` | `2f29b4aaa66fa4a7ce462673d0a8d8dded8783b5301a9398d2ff8a8713ae71c3` |

## Lo que sigue pendiente

Este cambio no demuestra que el executor cargue el overlay candidato. Persisten los pendientes del reporte sobre instrucciones de tarea, evaluación independiente de candidatos, R5 observado, comparabilidad y unidades de costo. También falta completar observabilidad/reconstrucción de solicitudes, terminación/cancelación y contabilidad del proposer, composición real por Loader, sealed, crash/rollback y campaña científica. Las gates continúan abiertas.
