# Semillas nativas del proposer — 2026-11-13

Se cerró una desconexión: las semillas del plan no tenían entrada en la petición del modelo. El host ahora acepta `proposerSeed` (etiqueta de ensayo) y `proposerTemperature`. Una semilla exige temperatura positiva explícita y un driver que declare soporte nativo. La ruta estándar llama.cpp declara ese soporte y envía el entero por el payload HTTP del SDK; los otros drivers no lo declaran y el host rechaza esa configuración antes de abrir almacenamiento.

La función `deriveProposerSeed` calcula SHA-256 sobre `["alaira-proposer-seed-v1", etiqueta, ronda, índice]`, toma los primeros 32 bits big-endian y excluye el sentinel `0xffffffff`. El resultado no depende del campaignId. El journal fija etiqueta, temperatura y versión del esquema al comenzar la ronda, registra la semilla nativa de cada intento y rechaza reanudaciones con distinta configuración antes de evaluar o promover. Los digests de plan ordinario y sealed incluyen la semilla cuando está presente.

Configuración opt-in para una campaña con driver llama.cpp:

```yaml
proposerSeed: alaira-proposer-seed-alpha-2026-11-12
proposerTemperature: 0.7
```

## Evidencia

- `tsc -b packages/alaira/self-improving packages/host/local-models --pretty false`: EXIT 0.
- Bundles proposer, self-improving, task-suite, local-models y harness-profile reconstruidos; pins protegidos actualizados.
- Seis suites: `model-json`, `host-start`, `self-improving`, `llama-adapter`, `partitions-campaign`, `kernel-integrity-defaults`: **74 passed, 1 skipped**. La omisión es el caso Docker no configurado.
- La suite HTTP se ejecutó con permiso local: comprueba el JSON realmente recibido por un servidor de prueba, usando el SDK real. El host usa un driver fixture y comprueba la semilla y temperatura de la propuesta y del journal. La reanudación con otra semilla/temperatura se rechaza sin nuevos pasos.
- El primer intento HTTP en sandbox falló con `connect EACCES 127.0.0.1`; el intento final con loopback permitido pasó. Un intento durante reconstrucción detectó pins antiguos; la corrida final se hizo después de reconstruir y sincronizar los pins.

## Alcance

Esto prueba configuración, transmisión y registro; no prueba determinismo de un motor/GPU ni inferencia real. Las tres semillas del preregistro todavía requieren campañas separadas ejecutadas. No se implementó aquí soporte nativo de semillas en QVAC/API ni se modificó el preregistro histórico. La temperatura y la semilla siguen omitidas por defecto; self-improving continúa desactivado de fábrica.

Validación adicional: typecheck completo finalizó con código 0 (5 passed, 0 failed, 0 skipped; 535,06 s), según recibo del proceso supervisado por el coordinador.
