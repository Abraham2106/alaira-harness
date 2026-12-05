# ADR-008: Medición de latencia de hooks

**Estado:** propuesto. Este documento no representa implementación, resultados nuevos ni permiso para publicar. La secuencia de implementación sigue el [plan de Alaira](../PLAN.md).

## Contexto

La referencia a 205 ms frente a 5 ms no es evidencia medida en Alaira. Un hook incluye arranque del proceso, imports, lectura, decisión y escritura. Cambiar Python por C no resuelve necesariamente la parte que domina el tiempo.

## Decisión propuesta

Medir primero el hook vigente, luego probar Python con inicio mínimo y un hook integrado en TypeScript donde el lifecycle ya exista. Considerar C solo si sigue habiendo un cuello de botella material y el beneficio supera el mantenimiento de dos plataformas. Mantener invariables contrato, códigos de salida, mensajes auditables, tratamiento de entradas inválidas y cierre seguro ante fallo.

## Alternativas y consecuencias

Compilar nativo puede evitar iniciar un intérprete, pero exige distribución, pruebas y revisión en Linux y Windows. Mantener un proceso residente reduce arranque, pero introduce estado y manejo de caídas. No mezclar estos cambios con reglas de R2 ni usar bare benchmarks para predecir latencia de extremo a extremo.

## Dependencias y verificación

El microbenchmark local con cargas sintéticas no llama al modelo y se puede diseñar en paralelo. Adoptar una variante requiere medir la ruta real de enganche en cada plataforma que la habilite, sin asumir que el ejemplo de terceros sea reproducible. El ensayo opt-in de Linux reutiliza el ejecutor vigente y no activa otra implementación.

La evidencia requerida y las condiciones de reversión están en el [protocolo de verificación](../protocolos/008-hooks-latency.md).

## Referencias

[Hooks de Claude Code](https://code.claude.com/docs/en/hooks) como referencia de interfaz basada en eventos, no como evidencia de latencia de Alaira.
