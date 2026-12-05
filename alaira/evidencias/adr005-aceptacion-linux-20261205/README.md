# ADR-005 · Aceptación Linux con DSH y proveedor de repetición

Entradas fijadas: base DSH `1685b5d97d63ea2df7483a89f1c658867efba1c3`; superposición ADR-005 `b3d69392827f21d98ad25bf9868c16612512efaa`. Linux x64, Node v24.22.3, Vitest 4.1.12. La prueba corrió en una copia aislada de esa base con dependencias, binarios nativos y módulos compilados ya disponibles; no sobre el HEAD documental ni la copia compartida. Se añadió solo el test ADR-005 y su driver de `apps/cli/tests/profiles/headless/tests/`, y los cinco archivos (trabajador, contrato, dos pruebas y lanzador) de `alaira/docs/protocolos/fixtures/context-handoff/` recuperados de la superposición. Los demás tests y la configuración quedaron en la base DSH fijada.

Desde la raíz de la combinación, con el [manifiesto SHA-256](../../docs/protocolos/fixtures/context-handoff/replay-inputs.sha256) de este recibo copiado en la misma ruta:

```sh
sha256sum -c alaira/docs/protocolos/fixtures/context-handoff/replay-inputs.sha256
bash alaira/docs/protocolos/fixtures/context-handoff/verify-linux.sh
```

El lanzador usa entorno vacío salvo binarios, HOME/TMPDIR temporales, CI y telemetría deshabilitada; habilita explícitamente el ensayo sintético y ejecuta Vitest sin caché y con un trabajador. Sin claves, sesiones personales ni inferencia de pago. El journal de prueba y el registro de cuota se generan de cero en directorios temporales y no se adjuntan. Un primer intento sobre el archivo fuente sin artefactos nativos y compilados no pudo pasar los controles de Loader; el resultado siguiente es el de la copia preparada.

| Grupo | Aprobadas/intentadas | Evidencia |
|---|---:|---|
| Contrato y persistencia del fixture | 15/15 | Comprueba referencias, cuota y repetición; incluye tres interrupciones durante la publicación. |
| Ensayo ADR-005 en Loader DSH | 7/7 | Las dos variantes completan con la misma cuota simulada, sin volver a emitir la llamada previa. Cinco casos impiden reanudar: dos sin saldo, dos con permiso revocado y uno con el journal alterado. El registro del intento válido no puede escribirse dos veces. |
| Controles base de DSH | 3/3 | Sustitución de contexto, cambio de precedencia y resultado desconocido. |
| Inferencia con modelo real | 0 | N3: 0. Sin datos de calidad, coste ni latencia de inferencia. |

Sin fallos ni pruebas omitidas en el ensayo preparado. El relevo sigue fuera del flujo de producción. Para decidir su adopción falta materializar el manifiesto de tareas y correr la comparación del [prerregistro](../../docs/protocolos/005-prerregistro.md), con revisión de modelo y contabilidad completas y el presupuesto autorizado.
