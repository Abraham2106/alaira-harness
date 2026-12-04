# Ejecutar la evaluación de producto

Usa Node 24, la rama `evals/product` y una carpeta de evidencia separada del repositorio, los pesos y el perfil. [config-local.ejemplo.json](config-local.ejemplo.json) muestra dos variantes administradas por llama.cpp y un tercer modelo para el juez. Sustituye las rutas por las de tu máquina. En Windows, si compartes GPU con Alaira, conserva la ruta del bloqueo compartido. La CLI inicia y cierra un servidor propio por etapa.

```powershell
npm run alaira -- eval validate C:/ruta/product-eval.json
npm run alaira -- eval calibrate C:/ruta/product-eval.json --labels catalogs/product-v1/calibration/judge-labels.json
npm run alaira -- eval run C:/ruta/product-eval.json --split test
npm run alaira -- eval report C:/ruta/product-eval.json --split test
```

Con el entorno preparado, `eval run --split test` ejecuta y escribe el informe Markdown y JSON bajo `reports/`. El código 3 indica una evaluación que no habilita una selección, una calibración fallida o un smoke fallido, según el comando. `eval report` reproduce el informe desde el registro y conserva el recuento de consultas de test.

Los motores locales pueden compararse en segundos por ejecución aprobada. Para expresar el costo monetario, usa una moneda y tarifa horaria comunes y deja constancia de la fuente. El tiempo medido incluye el trabajo del modelo y la verificación por ejecución. La carga del servidor administrado ocurre antes de esa medición. Las ejecuciones fallidas se incluyen en el costo total del numerador; solo las aprobadas cuentan en el denominador y las repeticiones cuentan por separado. En mediciones API en USD se suman los cargos del juez cuando están disponibles; si falta alguna parte, el costo por ejecución queda incompleto. La medición local sigue conservadora cuando hay llamadas al juez.

`host.kind = "llama.cpp"` mide conversación local y el mapa de entregables de archivos. `host.kind = "dsh-sdk"` usa un SDK instalado y requiere sus parches de enrutamiento y su entorno. La comparación publicada usó la primera ruta. La prueba de protocolo de DSH pasó con un doble y sus dos reconocimientos con pesos reales quedaron en el registro de diseño.

## Cambios de prompt

Ejecuta `eval run <config> --split dev` y `eval diagnose <config>`. Guárdate un informe de la corrida base. Asigna un `runId` nuevo y un directorio de perfil nuevo al probar un cambio. Luego usa `eval diagnose <config-nuevo> --previous-run <runId-base>`. Congela el perfil y los pesos antes de consultar test.

## Smoke y comprobación previa a fusión

En la configuración de smoke, añade `repository` con la ruta absoluta del checkout limpio. Usa `--variant` cuando haya varias variantes y registra un recibo para la que desplegarías.

```powershell
npm run alaira -- eval run C:/ruta/smoke.json --split dev --smoke --variant qwen-05
npm run alaira -- eval receipt C:/ruta/smoke.json --variant qwen-05
node scripts/pre-merge-check.mjs --base <ref-base> --config C:/ruta/smoke.json --receipt C:/evidencia/receipts/mi-run-qwen-05.json
```

La comprobación ejecuta las pruebas estructurales y exige un recibo vigente cuando cambian los insumos evaluados. Si el perfil está versionado en una ruta personalizada, conserva `--config` o usa `--profile` para detectar sus cambios. El recibo liga el sujeto Git, casos, política, perfil, variantes, host y juez. La comprobación es local.

## Lotes y drift

```powershell
node scripts/eval-nightly.mjs C:/ruta/product-eval.json --split test --budget-ms 1800000
npm run alaira -- eval drift C:/ruta/smoke.json --date 2026-11-24 --run <runId-smoke> --variant qwen-05
```

Usa el mismo archivo y `runId` para reanudar un lote interrumpido. Las ejecuciones liquidadas se reutilizan. Una ejecución interrumpida puede requerir otro intento y deja marcado el costo como incompleto. El canario compara cada observación completa con las 14 noches válidas anteriores del mismo contexto. La fecha es la que proporciona el operador. Una caída emite la alerta una sola vez para la misma evidencia. Los textos y artefactos quedan en la raíz privada de la evaluación.

Consulta [ESTADO.md](ESTADO.md) para la evidencia y [REVISION-PENDIENTE.md](REVISION-PENDIENTE.md) para las decisiones del dueño.
Los catálogos `product-v3` y `product-v4` se conservan en `catalogs/archive/` como históricos; `catalogs/product-v5` es posterior y sigue en estado `draft`. El perfil `docs/evals-producto/perfiles/raw-json-en/` se conserva.
