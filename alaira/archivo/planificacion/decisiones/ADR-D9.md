# D9 — Adaptador de DSH en un paquete propio

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P6 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

`alaira-core/src/hosts/dsh-sdk/` contiene el transporte JSON-RPC, el runtime y los evaluadores que hablan con DeepSeek Harness, en proceso local y en Docker. No importa código de DSH, pero conoce su protocolo: cambia cuando cambia DSH, no cuando cambia la lógica de automejora. Está en desarrollo activo (varios commits del 2026-11-16).

## Alternativas

1. **Dejarlo dentro del núcleo.** Sencillo, pero el núcleo cambia al ritmo de DSH y su versión deja de indicar si cambió la lógica.
2. **Moverlo a un paquete propio, `alaira-host-dsh`, cuando se estabilice.** Adoptada.
3. **Moverlo ya.** Descartada: mientras H2 está en curso, moverlo multiplica el trabajo de coordinación.

## Decisión

El adaptador de DSH se mueve a un paquete aparte, `alaira-host-dsh`, que depende de `alaira-core` y no al revés. El movimiento ocurre **al cerrar H2**, cuando la suite de conformidad esté completa y estable. Hasta entonces queda en `src/hosts/dsh-sdk/`, y ningún otro módulo del núcleo lo importa.

La suite de conformidad por versión de DSH viaja con el adaptador.

## Consecuencias

- La versión del núcleo refleja cambios de lógica; la del adaptador, cambios de compatibilidad con DSH.
- La raíz de composición (ADR-D4) depende de ambos paquetes.
- Mientras no se mueva, una prueba confirma que ningún módulo fuera de `hosts/` importa `hosts/dsh-sdk`.

## Tareas afectadas

Cierre de H2 en [06-plan-de-etapas.md](../../docs/proyecto/06-plan-de-etapas.md); deuda D12.

## Evidencia

**Estado: Parcial: frontera preparada; el traslado espera el cierre de H2 (2026-11-16, alaira-core c0271e9, 220dff9).**

- `test/hosts/boundary.test.ts`: ningún módulo fuera de `src/hosts` importa un adaptador de anfitrión, salvo la raíz de composición `src/launcher`, que es su único consumidor.
- Pendiente: el traslado a paquete y su suite de conformidad. Los archivos de `src/hosts/dsh-sdk/` tienen cambios sin confirmar de otra sesión (evaluador Docker), por lo que no se mueven ahora.

Se considera cumplida cuando `alaira-core` no contiene `src/hosts/dsh-sdk/`, el paquete nuevo pasa su suite de conformidad y el núcleo pasa sus pruebas sin él.
