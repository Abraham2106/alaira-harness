# Piloto nativo de texto/JSON completado — 2026-11-13

Recibo: `deepseek-harness/.runtime/native-baseline-pilot-20261113-05/receipt.json`.

- Nemotron GGUF SHA-256 `c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612`, llama.cpp b11870.
- Operación baseline estándar por HTTP autenticado, sesión preparada y hogar aislado. Sin proposer ni promoción.
- Seis ejecuciones requeridas/completadas/dentro de límites; cero errores/unsupported. Seis filas persistidas pass.
- 338 tokens, seis llamadas, `complete: true`; cleanupError ausente. No mejora atribuida.
- Configuración: contexto 8192, salida 1024, temperatura 0, semilla 42, gpuLayers 0 y device auto. La etiqueta de identidad reporta RTX2050; por sí sola no certifica offload efectivo.

La causa que cortaba el intento04 era `driverAuditFact`: emitía policy con @, prohibido por el esquema de AuditLedger. El error al finalizar el stream convertía el costo en incompleto. Se cambió a identidad válida engine/version con fallback SHA-256 para caracteres no admitidos. Dos pruebas pasaron, incluida escritura y reapertura del ledger real; tsc focal y bundle local-models pasaron.

Alcance: piloto de texto/JSON con seis tareas ordinarias observadas; no es la baseline mixta histórica ni una campaña C0–C7. Las tareas sealed se mantienen fuera de la operación. La baseline mixta se inició después con otra identidad/hogar; su resultado no se presume.
