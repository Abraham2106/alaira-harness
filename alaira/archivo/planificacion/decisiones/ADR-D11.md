# D11 — Raíz del evaluador separada de la del proponente por permisos

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P8 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

Hoy el proponente no recibe datos reservados porque el código no se los entrega: la proyección del evaluador solo incluye métricas y trazas de held-in, y el prompt excluye identificadores de held-out y selladas. Eso protege contra errores, no contra un proceso que tenga acceso al mismo disco. El reporte del 11 de noviembre da por parciales las invariantes I1–I3, precisamente por esta razón.

## Alternativas

1. **Seguir confiando en la validación de rutas y la proyección.** Es lo actual; no resiste a un proceso con acceso al disco.
2. **Dos raíces con permisos del sistema operativo: el proponente corre en un contenedor que solo monta la suya.** Adoptada.
3. **Cifrar las tareas reservadas en la misma raíz.** Descartada: la clave tendría que estar accesible para el evaluador en el mismo entorno.

## Decisión

- **Raíz del evaluador**: tareas reservadas, presupuesto sellado, ledger, journal y eventos. Solo la lee y escribe el proceso de la campaña.
- **Raíz de trabajo del proponente**: copia de los archivos editables del perfil base y evidencia de held-in, preparada por el núcleo para cada propuesta.
- El proponente, integrado o externo, corre en un contenedor que solo monta su raíz de trabajo, en solo lectura salvo una carpeta de salida.
- Del proponente solo sale un diff y un registro de auditoría, validados con esquema estricto.
- Una prueba adversaria, con las tareas reservadas marcadas con una cadena canario, verifica que el canario no aparece en ningún archivo de la raíz del proponente ni en su salida, y que las rutas de la raíz del evaluador no existen dentro de su contenedor.

Detalle en [08-seguridad-y-amenazas.md](../../docs/proyecto/08-seguridad-y-amenazas.md) §5.

## Consecuencias

- El proponente integrado que hoy corre en el proceso del anfitrión debe pasar a un contenedor, igual que los proponentes externos de ADR-D8.
- Necesita la misma vía limitada al modelo que el ejecutor; queda ligado a la decisión pendiente de H2.5.
- Aumenta el costo de cada propuesta (arranque de contenedor).

## Tareas afectadas

H3 (pruebas adversarias con almacenes reales) y H4.6 (sellado) en [06-plan-de-etapas.md](../../docs/proyecto/06-plan-de-etapas.md); brecha B10; invariante S2; amenazas A2 y A12.

## Evidencia

**Estado: Parcial: cumplida para el contenedor del proponente; falta que el proponente integrado use la vía al modelo (2026-11-16, alaira-core c0271e9, 1873155).**

- `proposer/root.ts` prepara una raíz disjunta con solo la proyección editable y la evidencia; `proposer/container.ts` la monta en solo lectura en un contenedor sin red, sin capacidades, con usuario sin privilegios e imagen fijada por digest; solo `out/` es escribible.
- Prueba desde dentro del contenedor, con almacenes reales (ledger, journal y tareas held-out/selladas con canario bajo la raíz del evaluador), verificada con la imagen local: solo se ven la proyección y la evidencia, no aparece el canario, las entradas son de solo lectura, la red está bloqueada y la raíz del evaluador no está montada ni existe; el borrador se valida en el anfitrión.
- Pendiente: el proponente con modelo dentro del contenedor necesita la misma vía limitada al modelo que el ejecutor (H2.5).

Se considera cumplida cuando la prueba del canario y la de rutas inexistentes pasan desde dentro del contenedor del proponente, con almacenes reales, antes de H5.
