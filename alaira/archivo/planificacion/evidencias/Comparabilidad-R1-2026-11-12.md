# Comparabilidad de R1 — 2026-11-12

Estado: avance local del goal; G1–G4 abiertas. Sin commit, push, modelo nativo ni llamadas API.

## Fallo reproducido

Tres regresiones probaron que una candidata con mejores puntuaciones se promovía aunque cambiara `driverVersion`, `driverFingerprint` o la partición held-out. El fallo era real: la conversión a la gate suministraba `samePlan: true` sin comparar resultados.

## Corrección

`CampaignKernelResult.comparison` y su proyección de ronda incluyen:

- `planDigest`: catálogo, particiones, repeticiones y parámetros fijos de generación.
- `modelDigest`: proveedor, modelo solicitado y metadatos del driver observado.
- `evaluatorDigest`: bytes de los módulos runtime de task-suite, versión de Node y configuración seleccionada de Docker/Git.

El loop deriva la comparabilidad de esos valores, metadatos y los tres hashes de partición, tanto para candidatas como para MERGE. Los prompts y límites de salida controlados por el perfil pueden cambiar como parte del harness. Las entradas de evaluación del journal conservan las identidades. La promoción usa las etiquetas del driver evaluado en lugar de las etiquetas previamente capturadas por el host.

## Verificación

- Las tres regresiones anteriores fallaron antes de la corrección: recibían `promoted` cuando se esperaba `kept`.
- Se ampliaron a seis variaciones: versión, fingerprint, partición, plan, modelo y evaluador. Pasan con perfil activo intacto, sin marca y rechazo R1.
- Conjunto inicial de tres archivos: 18 pruebas aprobadas. Después se añadieron dos pruebas significativas: derivación de identidad en evaluaciones fixture reales y etiquetas observadas al promover.
- El archivo de campañas pasó sus cuatro pruebas, incluyendo cambio de modelo/temperatura y cambio permitido de mensajes del harness. El archivo del loop pasó 11 casos y el nuevo caso de etiquetas falló inicialmente por buscar la decisión inexistente `promote` en el fixture; corregida la búsqueda a `accept`, el caso pasó. Ese fallo de preparación no se considera una regresión de producto.
- `tsc -b packages/alaira/self-improving`: código 0. Bundles task-suite y self-improving generados; el runtime compilado incluye el worker del verificador.
- Probe compilado con Node normal y servicio Cordis: `promoted`, marca presente y autoría preservada. Usa modelo fixture y `ctx.plugin`; no demuestra todavía la composición Loader.
- Lint de nueve archivos aprobado. La comprobación adicional de las últimas líneas de promoción y su prueba terminó con código 0; recibo en `.runtime/goal-comparison-promotion-lint-2026-11-12.log`.
- Tres pares bilingües verificados, guía de migración conforme y seis documentos sin enlaces inválidos. Los evaluadores personalizados deben proporcionar identidades reales; los recibos antiguos sin ellas no establecen comparabilidad.

## Pendiente

Estos digests no certifican bytes de ejecutables externos ni pesos remotos. Tampoco sustituyen el prerregistro del protocolo completo o su validación durante recuperación. Falta unificar unidades y totales de costo, incluir al proposer, cerrar la composición Loader y superficies no basadas en prompts, así como aislamiento nativo, sealed independiente, rollback/recuperación, build agregado, UI/ledger y estudio C0–C7. No se afirma mejora científica ni cierre de ninguna gate.
