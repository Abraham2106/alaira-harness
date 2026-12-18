# Instrucciones de Alaira

El núcleo vive en `alaira-core/`. Seguir [docs/PLAN.md](docs/PLAN.md) para el estado y el orden de trabajo ([ROADMAP.md](ROADMAP.md) es histórico) y [el núcleo](../alaira-core/README.md) para verificación. Consultar `archivo/` solo si se pidió revisar el historial. Las reglas de upstream se cambian únicamente si ese alcance está autorizado.

- Publicar, hacer push, crear cuentas, usar credenciales o consultar sesiones privadas requiere autorización específica. Mantener telemetría y envío de sesiones apagados. No agregar crédito de IA en commits o PR.
- La inferencia local autorizada usa la NVIDIA RTX 2050; no usar fallback de GPU. No delegar salvo que la persona lo pida.
- Se permiten pruebas offline, instalaciones locales y commits locales en la rama de trabajo. Reportar cifras verificadas de esta sesión con denominadores y separar fixtures de inferencia real.
- Corregir o reportar un defecto equivalente en la superficie adyacente. Priorizar el paso vigente antes de abrir refactors, WBS o ADR largos. El borrador de investigación define el objetivo; para lo implementado mandan el código y las pruebas.
