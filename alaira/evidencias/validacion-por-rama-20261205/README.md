# Verificación de dsh-receipt-cost

Rama probada: `f2c61880eb57052904a67d325e7e7c1fc8679026`. Cuando corresponde, DSH fijado a `1685b5d97d63ea2df7483a89f1c658867efba1c3` y modelo `stealth/tinsel-alpha`; el ensayo MCP usa el fork de su propia rama. Node 24.22.3, Linux. Sin telemetría ni envío de sesiones.

Recibo v3 con Tinsel vía DSH y dos tareas sintéticas. 2/2 aprobadas, 4 llamadas, 6955 tokens completos. USD 0 estimados, no facturación verificada; la ruta no expuso identificadores de generación ni facturación.

El catálogo de dos casos y el overlay exacto del proveedor están en `tinsel-suite/`. Para repetir, reemplazá `<ESPACIO>` en `receipts.eval.json` por el espacio que contiene el checkout fijado, `<CORRIDA>` por un destino nuevo, y apuntá `suiteDirectory` y `host.patches` al directorio y al overlay adjuntos. Usá dependencias ya instaladas del DSH fijado y su `tsconfig.json` como `TSX_TSCONFIG_PATH`. Configurá la clave solo en el entorno de ejecución. Corré `alaira eval validate CONFIG`, `alaira eval run CONFIG --split dev --smoke --phase execute` y `alaira eval report CONFIG --split dev --smoke`.

Sin red ni clave, el comprobante se verifica con `node --experimental-transform-types alaira-core/scripts/check-smoke-execution-report.mjs alaira/evidencias/validacion-por-rama-20261205/receipts.recibo.json`. Los digest del informe original no se recalculan sobre la configuración con rutas sustituidas. Es evidencia de la contabilidad del SDK, no un recibo de lanzamiento.
