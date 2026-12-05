# Protocolo: Medición de latencia de hooks

Esta propuesta valida únicamente el [ADR-008](../decisiones/008-hooks-latency.md). No reemplaza el catálogo aprobado ni cambia una regla de producción. Los ensayos sintéticos y las corridas de inferencia se reportan por separado.

### Medición
Definir una mezcla fija de entrada válida permitida, entrada válida denegada, entrada inválida y fallo de ejecución. Medir tiempo de pared desde la invocación hasta el resultado del hook y, cuando sea viable, separar arranque de lógica. Reportar tamaño de muestra, mediana y percentil 95 por cold start y ejecución caliente, plataforma, versiones y hardware. Comparar también la latencia de la operación completa que llama al hook.

### Paridad y decisión
Verificar resultado, códigos de salida, timeout y cierre seguro para exactamente la misma matriz en ambos sistemas. La variante solo se propone para adopción si aporta una mejora repetible de latencia del trayecto relevante sin cambiar decisiones, observabilidad ni privacidad. Si abarata el microbenchmark pero la operación completa no mejora, conservar la solución más simple.

### Rollback
Mantener recuperable el hook anterior y su conjunto de pruebas. Revertir ante discrepancia operativa, una denegación que se convierte en permiso o fallos de empaquetado reproducibles.

### Microbenchmark disponible

Desde la raíz, ejecutar `node alaira/scripts/experiments/measure-hook.mjs 30`. Requiere Node 24 y Python 3; `ALAIRA_PYTHON` permite indicar el ejecutable si no está en el PATH. La medición comprueba cinco entradas equivalentes y alterna el orden de ejecución. Compara un proceso Python por invocación contra una función Node ya residente. El tiempo en proceso no incluye iniciar Node. No mide el hook de producción, el arranque de todo DSH, la distribución en Windows ni la opción C. Ejecutar también `node --test alaira/scripts/experiments/measure-hook.test.mjs`.

### Comparación adicional con C

El ensayo `node alaira/scripts/experiments/measure-hook-wire.mjs 40` compara dos procesos nuevos por medición, en Python y C, con el mismo protocolo de una línea ASCII. Requiere un compilador compatible con C11 (`CC` o `cc`) y Python 3. La compilación se realiza una vez en un directorio temporal y queda fuera de la medición. Cada motor debe devolver el resultado esperado en doce casos, incluidos entrada truncada, bytes nulos y argumentos inválidos. No es el formato ni la política del hook de producción. Los resultados no justifican reemplazarlo; la prueba debe repetirse en Windows antes de una decisión de plataforma.

La matriz de bytes exige rechazar CRLF en la **entrada**. En Windows el ejecutable C pide modo binario explícito para no normalizar ese caso; en la **salida** el evaluador admite una sola línea de decisión con LF o CRLF. Las pruebas también abortan la comparación ante un ejecutable ausente, una salida inválida, un código no cero y un timeout, sin interpretar un `allow` parcial. Eso protege el ensayo, no demuestra cierre seguro de la aplicación.

### Ruta DSH y alcance

El punto de referencia en DSH es [`runHook`](../../../packages/experimental/hook-protocol/src/runner.ts), usado por los puentes de Claude Code y Codex. Su contrato de compatibilidad interpreta la muerte del proceso o un fallo de infraestructura como error **no bloqueante**, no como denegación. Esa semántica no debe confundirse con un mecanismo de control de Alaira que requiera cierre seguro. Antes de cambiar una implementación, identificar el hook de Alaira y quién decide su resultado ante un fallo, probar los casos sobre esa ruta con el ejecutor real y medir desde el evento disparador hasta la acción invocante. No convertir este ensayo de comandos en un cambio global de comportamiento de los puentes DSH. Las pruebas de adopción se aplican a las plataformas que habiliten una variante. Este ensayo es opt-in y solo para Linux.

### Guardia de evaluación Alaira

En [`withProfileRequest`](../../../packages/alaira/self-improving/src/host-start.ts) el anfitrión llama `overlay.assertPreStep()` antes de evaluar. La [implementación](../../../alaira-core/src/userland/evaluation-overlays.ts) verifica los bytes del guard contra el perfil, prepara la entrada y llama al ejecutor confinado. Es una ruta separada de los puentes DSH. La implementación base es TypeScript más un ejecutor aislado, no el Python de este microbenchmark.

Con `strictLinuxGuards: true` en la configuración del anfitrión y `evaluationDocker` configurado en Linux, la evaluación requiere un manifiesto v1 y una sola decisión JSON terminada en salto de línea: `{kind:"allow"}` o `{kind:"deny", reason:"…"}`. Un resultado sin decisión, con campos inesperados, ambiguo, incompleto o anterior a un fallo de ejecución no habilita la evaluación. Las herramientas y los verificadores conservan su formato; los puentes DSH no cambian. El valor omitido o `false` conserva el protocolo anterior. Antes de activar el modo estricto, actualizar los guards que antes devolvían `null` o nada para permitir; en este modo deben devolver `{kind:"allow"}` de forma explícita. En un anfitrión no Linux o sin Docker configurado, la activación explícita se rechaza.

### Ensayo opt-in para Linux

Desde la raíz del repositorio, con Node 24 y una imagen Linux local e inmutable con Node 24, `/bin/sh` y `base64`:

```sh
ALAIRA_EVAL_DOCKER=/ruta/absoluta/a/docker \
ALAIRA_EVAL_IMAGE=sha256:<id-local-de-64-hex> \
node --experimental-transform-types alaira/scripts/experiments/measure-linux-guard.mjs 10
```

El ensayo exige acceso al socket local `/var/run/docker.sock` y no descarga imágenes ni usa un ejecutor alternativo. Comparte con el anfitrión la cola SQLite con recibos de hash y el ejecutor Docker existente, incluidas las comprobaciones de aislamiento y la limpieza. Usa únicamente guardas sintéticas controladas por el repositorio. Comprueba permiso, denegación, manifiesto inválido, salida inválida y salida parcial seguida de fallo, y ejecuta una sonda separada del plazo de 8 segundos. Ante limpieza incierta, no emite tiempos y retiene la cola temporal para identificar el contenedor.

La primera llamada observada se informa por separado; no presupone cachés frías. Las repeticiones presentan tamaño, mediana y p95 de apertura del overlay hasta la evaluación simulada o el rechazo, y del ejecutor por separado. El manifiesto inválido no invoca al ejecutor. La simulación confirma si se alcanza la continuación, no mide una campaña ni inferencia.

`node --experimental-transform-types --test alaira/scripts/experiments/*.test.mjs` cubre la ruta TypeScript, el bloqueo antes de ejecutar por hash o manifiesto incorrecto, la espera de limpieza por timeout y cancelación, y el registro de hash y cuarentena en la cola real con un doble Docker. El preflight de Linux rechaza ruta de ejecutable ausente o no ejecutable, referencia de imagen mutable y sistemas no Linux. En el entorno verificado no aparecieron ni el ejecutable Docker ni su socket; Bubblewrap tampoco pudo crear el aislamiento de red (`NETLINK_ROUTE`: operación denegada). No se ejecutó la matriz Docker ni se midió esta ruta en Linux. No hay un cambio de backend ni cifras de mejora.

### CI Linux por activación explícita

El flujo opcional [Alaira Linux guard](../../../.github/workflows/alaira-linux-guard.yml) se puede lanzar manualmente sobre un ref revisado o al abrir, actualizar o reabrir un PR del mismo repositorio cuya rama de origen empiece por `verify/linux-guard-` y que cambie las rutas del guard. No es un control obligatorio de PR ni usa secretos, publica artefactos o inicia inferencia. En un runner efímero, descarga exclusivamente la imagen pública fijada por hash que ya usa el fixture de conformidad SDK; el ensayo posterior toma el ID local verificado y el ejecutor conserva `--pull=never`.

Para reproducir el flujo en Linux con acceso autorizado al daemon Docker local y Node 24:

```sh
set -euo pipefail
export ALAIRA_EVAL_DOCKER="$(command -v docker)"
endpoint='unix:///var/run/docker.sock'
base='node@sha256:0468540aa58203ff9e40c2aab3907c52644ab818af6176b1c70a026137dc92a2'
"$ALAIRA_EVAL_DOCKER" --host "$endpoint" info --format '{{.OSType}}' | grep -Fx linux
"$ALAIRA_EVAL_DOCKER" --host "$endpoint" pull --platform linux/amd64 "$base"
image_info="$("$ALAIRA_EVAL_DOCKER" --host "$endpoint" image inspect --format '{{.Os}}/{{.Architecture}} {{.Id}}' "$base")"
read -r platform ALAIRA_EVAL_IMAGE <<< "$image_info"
[[ "$platform" == linux/amd64 && "$ALAIRA_EVAL_IMAGE" =~ ^sha256:[a-f0-9]{64}$ ]]
export ALAIRA_EVAL_IMAGE
node --experimental-transform-types alaira/scripts/experiments/measure-linux-guard.mjs 1
```

La sonda inicial exige Node 24 dentro del contenedor. Un shell incompatible, ausencia de `base64`, una política de Docker no admitida, un ID incorrecto o una salida inesperada detienen la ejecución, sin omitir la matriz silenciosamente. El flujo queda preparado en la rama local; no se ejecutó en Actions desde este entorno.
