# Prerregistro ADR-005: qué demuestra la prueba y qué queda abierto

**Estado:** aceptación local de un mecanismo experimental; decisión de adopción pendiente. Este documento no autoriza inferencia de pago ni sesiones reales.

## Aceptación sin clave

Ejecutar desde un checkout completo con Node 24, dependencias ya instaladas y los binarios nativos y artefactos de compilación de DSH ya preparados. Un `git archive` por sí solo no contiene esos artefactos:

```sh
bash alaira/docs/protocolos/fixtures/context-handoff/verify-linux.sh
```

En la combinación exacta de aceptación descrita en el recibo, `sha256sum -c alaira/docs/protocolos/fixtures/context-handoff/replay-inputs.sha256` comprueba los insumos fijados. Los hashes de los archivos upstream corresponden a esa base probada, no al HEAD documental.

El comparador usa la misma tarea, punto de corte, patch headless y respuesta replay en ambos brazos. Un proceso DSH vacía el journal sintético y sale con código 86. Otro abre ese journal en un Loader DSH; el control entrega solo historial y la variante agrega un relevo con IDs opacos después de verificar el SHA-256. Para entrar al Loader, ambos necesitan permiso vigente y el mismo saldo de 4 unidades simuladas de token y 1 llamada, derivados del registro que dejó el primer proceso. La variante no restaura la cuota original; prepara el mismo cargo sintético que el control.

Se exige que ambos completen un turno sin repetir la llamada de resultado desconocido y que solo la variante vea el relevo. Casos adversos: revocación y agotamiento deben bloquear ambos brazos antes de iniciar el segundo proceso; un journal modificado debe bloquear el relevo; duplicar el intento no debe volver a registrar la admisión. La escritura interrumpida se comprueba aparte en el fixture sin DSH: archivo parcial, escritura completa sin reemplazo y salida tras reemplazar sin confirmar. No se exige ni se implementa recuperación automática del candado, durabilidad frente a pérdida eléctrica ni reconciliación de efectos externos. El test headless no convierte el comparador en control de presupuesto de producción.

## Diseño de comparación con modelo real (pendiente)

La primera comparación de desempeño será solo historial contra historial más relevo. No mezclar compactación: se estudiaría en una comparación separada. Congelar antes de observar resultados el SHA de DSH y de Alaira, proveedor y revisión del modelo, configuración decodificadora, permisos, herramientas, límites acumulados y punto de corte. Congelar asimismo un manifiesto con hashes de tareas, verificadores y registros de corte sin respuestas finales. Si no se puede fijar revisión de modelo, guardar el identificador devuelto por proveedor en cada brazo y no comparar revisiones distintas.

Preasignar 20 pares largos distintos de agent-v1 y 8 pares breves de control, con orden A/B balanceado dentro de cada estrato y sin seleccionar tareas después del resultado. Generar un único checkpoint por par; ambos brazos reciben copias independientes del mismo estado con el mismo saldo restante. El coste total por brazo incluye prefijo común, generación y entrega del relevo, reanudación y reintentos. Los rechazos, cortes y timeouts no se eliminan: se anotan por causa y cuentan como tarea no completada. Guardar en cada recibo aciertos verificados externamente, acciones terminadas repetidas, violaciones de permisos, identificadores válidos conservados, tokens y latencia desde el corte, e indicar expresamente si la contabilidad de uso es incompleta.

Para proponer adopción, exigir cero permisos ampliados, cero repeticiones de efectos ya terminados y cero pérdidas de referencias indispensables; exigir que los éxitos adicionales del relevo superen a los del historial entre los 20 pares largos con p ≤ 0,05 en la prueba binomial exacta unilateral sobre pares discordantes, sin perder éxitos en los 8 controles. Reportar también conteos pareados y diferencia mediana de coste y tiempo aunque no haya señal. No atribuir ahorro de tokens o coste a un ensayo con uso incompleto en ningún brazo ni inferir mejora de calidad a partir de replay. Si las condiciones no se cumplen, mantener la variante apagada; no ajustar los umbrales después de ver resultados.

Faltan seleccionar y congelar el manifiesto real de 28 pares, el modelo/revisión, la cuota por tarea y el tope económico. También falta verificar contabilidad real de toda la ruta. No iniciar esa campaña hasta que estén fijados y autorizados. N3 local: 0.
