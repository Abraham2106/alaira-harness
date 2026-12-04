# Preparación de Alaira Harness

feature_id: AH-LOCAL-001
preparation_gate: incomplete
owner_role: planner

## Alcance y restricciones

La línea base es [WBS-Alaira-Harness.md](WBS-Alaira-Harness.md): identidad original ALAIRA, acceso local sin cuenta, Ollama y QVAC, biblioteca elegible, marketplace online, evaluación de hardware y selección de modelos descargados. Ornith es autor/familia de modelos, no un motor. Mantener separados formato, precisión y cuantización.

El usuario autorizó posteriormente implementación autónoma y swarm paralelo, tomando decisiones técnicas sin consultas. Se preserva la pausa explícita del EXE y la telemetría y envío de sesiones apagados. Las decisiones críticas se resuelven por área antes de su implementación; no se descargan pesos grandes automáticamente.

## Decisiones pendientes

| ID | Evidencia necesaria | Tareas afectadas |
| --- | --- | --- |
| D1 | Puntos de extensión reales y ADR de servicios/UI | 1.2 y contratos posteriores |
| D2 | Compatibilidad Windows, versiones y licencias de motores | 3.1–3.3 |
| D3 | Comparativa llmfit, QVAC y estimador propio | 6.2 |
| D4 | Fuentes online, cuotas, términos y caché | 5.1–5.3 |
| D5 | Raíz elegible, rutas nativas y migración | 4.1–4.3 |
| D6 | Benchmarks comparables, fecha y procedencia | 5.3 |
| D7 | Identidad de instalación, firma, canal y compatibilidad | 8.2; ejecución pausada |

## Puerta de preparación por tarea

- [ ] Requisito y entregable trazables al WBS.
- [ ] Dependencias satisfechas y decisiones críticas aplicables resueltas con evidencia.
- [ ] Archivos y extensiones reales identificados; instrucciones locales leídas.
- [ ] Flujo y estados de error descritos; permisos y privacidad preservados.
- [ ] Verificación reproducible, datos de prueba y resultado esperado definidos.
- [ ] Rollback sin pérdida de sesiones/modelos y riesgos documentados.
- [ ] Prompt de trabajo, responsable y siguiente rol definidos.

No bloquear investigación independiente por decisiones de otro hito. No usar el estado global incompleto para impedir preparar 1.1; tampoco marcar implementación lista por existir esta lista. Las decisiones se registran en [decisiones/README.md](decisiones/README.md).

