# Operación de RSI y eficiencia

Revisión local del 14 de diciembre de 2026. Se revisaron las entradas de RSI, la ejecución de rondas, la planificación de ventanas y el informe de eficiencia. Se excluyeron archivos históricos, evidencias de campañas, sesiones y registros privados. Las pruebas usaron datos sintéticos y no llamaron a proveedores.

## Cambios verificados

- [Planificación](../../eficiencia/schedule.sh). Tras el séptimo límite de cuota, el proceso esperaba aunque no quedara otra ejecución. Ahora termina con el mismo código 3. En la prueba de límite transitorio, siete intentos generan seis esperas de 900 segundos simulados. Se conserva la espera inicial configurada y la indicación de reintento del proveedor. La rama diaria comparte la condición de salida y solo se comprobó por inspección.
- [Informe](../../efficiency-report.mjs). El informe calcula la última fecha al cargar cada ronda. En el veredicto de tres etapas ordenadas pasa de cinco recorridos a tres. Agrupa los fallos de infraestructura en una pasada y conserva la categoría de los fallos sin clasificar. Los recuentos de recorridos proceden del código, sin estimar ahorro de tiempo real.
- [Ejecución](../../efficiency-round.mts). Se retiró la importación sin uso de `existsSync`. Los códigos de pausa 74 y 75 coinciden con los que consume el planificador.

## Comprobaciones

Pasaron 26 de 26 pruebas locales en Linux con Node.js. El desglose fue 8 del informe, 9 del ejecutor, 2 del diagnóstico de planes, 6 de recibos y 1 del planificador. Las pruebas nuevas cubren fallos repetidos y sin categoría, registros posteriores al cierre y el agotamiento de ventanas. También se comprobó la sintaxis de los dos scripts de shell y de las cuatro entradas de RSI y eficiencia. La revisión no mide el rendimiento de un modelo ni la disponibilidad de cuota.

Desde la raíz del repositorio, ejecutar en Bash para repetir las pruebas con fixtures.

```bash
for archivo in alaira/eficiencia/round/{evidence.test.mjs,runner.test.ts,plan-diagnostic.test.ts,attempt-receipt.test.ts,schedule.test.mjs}
do
  node --experimental-transform-types --no-warnings "$archivo" || exit 1
done
```
