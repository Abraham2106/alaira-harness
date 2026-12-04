# D10 — Reglas de la compuerta como lista de objetos

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P7 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

`evaluateGate` en `alaira-core/src/gate/gate.ts` decide con una secuencia de condicionales, una por regla, mezclada con banderas de ablación (`config.ablation?.C1`, `C4`, `skipR2Only`, `skipR3Only`). Añadir una regla o una ablación obliga a editar la función. Las reglas no se prueban por separado.

## Alternativas

1. **Mantener la función con condicionales.** Funciona; cada variante nueva la vuelve más difícil de revisar.
2. **Cada regla es un objeto con identificador y un predicado; la compuerta recorre una lista.** Adoptada.
3. **Un motor de reglas genérico configurable por archivo.** Descartado: haría la regla editable desde fuera del código, justo lo que no debe pasar.

## Decisión

```ts
interface GateRule {
  readonly id: 'R1' | 'R2' | 'R3' | 'R4' | 'R5'
  holds(baseline: GateBaselineInput, candidate: GateCandidateInput, config: GateConfig): boolean
}
```

- El conjunto de reglas de producción es una constante del núcleo, fuera de las superficies editables.
- Una ablación es una lista distinta, declarada en el plan del experimento y registrada en su huella; no una bandera dentro de la regla.
- Cada regla tiene su propia prueba.
- Antes de retirar la función actual, una prueba de equivalencia compara ambas implementaciones sobre un conjunto amplio de casos generados y exige el mismo resultado y los mismos códigos.

## Consecuencias

- Los códigos `R1`–`R5` siguen siendo identificadores públicos y no se renumeran.
- Las ablaciones del protocolo (C1, C4 y la ablación sin compuerta) se expresan como listas.
- El cambio toca la pieza más sensible del sistema: debe hacerse antes de congelar para H5, nunca durante.

## Tareas afectadas

Paso 7 de [03-principios-de-diseno.md](../../docs/proyecto/03-principios-de-diseno.md) §6, dentro de la etapa E6.

## Evidencia

**Estado: Cumplida (2026-11-16, alaira-core 5f6ff5a).**

- `gate/rules.ts` expresa R1–R5 como lista de reglas; las ablaciones C1, C4, skipR2Only y skipR3Only se derivan con `gateRulesFor`. Prueba de equivalencia contra la implementación anterior sobre 20 000 casos aleatorios y prueba propia por regla.

Se considera cumplida cuando la prueba de equivalencia pasa, cada regla tiene prueba propia y las ablaciones del protocolo se expresan sin banderas.
