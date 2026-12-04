# 29 — Roadmap y puertas

Estado: borrador consolidado; el estado canónico de ejecución permanece en TASK-PLAN.

## 1. Objetivo

Ordenar dependencias G0–G4, paquetes y rutas críticas para completar todas las olas sin duplicar estado.
Declarar gates con pruebas positivas/negativas y condición real de salida, no porcentajes ni estados paralelos.
Mantener separado trabajo documental, integración de ola1 y código aún no lanzado.

## 2. Estado actual con archivos/símbolos verificados

`planificacion/WBS-v2-harness-de-harnesses.md` contiene mapa olas0–4, lanes, riesgos y criterios.
Inspección actual 2026-11-03: `deepseek-harness` HEAD `2b6f6945ab` con tracked/untracked pendientes; WP-0.1 parcial, sin snapshot limpio.
`planificacion/TASK-PLAN.md` conserva ejecución; WP-0.1/WP-0.3 y WP-1.3/WP-1.5 in progress.
LUNA-P0 reporta G0/G1 no acreditadas y WP-1.1/1.2 bloqueadas por snapshot pendiente.
`docs/specs/00-indice.md` lista 01–29; 00 especifica estado diagnóstico y D1–D11.
Las specs individuales son borradores hasta revisión; una spec escrita no completa un hito.

## 3. Alcance y exclusiones

Incluye dependencias, secuencia, criterios de entrada/salida, ruta crítica y revalidación documental.
Excluye reemplazar WBS/TASK-PLAN, ejecutar tareas o cambiar estado de puertas por inferencia.
No asignar worktree/branch ni lanzar worker sin comprobar propiedad de archivos y gate anterior.

## 4. Dependencias

02 es el registro vivo de deuda, no una puerta ni un paquete de implementación.
G0 sigue exactamente la secuencia WBS: WP-0.1 snapshot → WP-0.2 smoke → WP-0.3 contratos → WP-0.4 fake.
G0 exige que WP-0.1, WP-0.2, WP-0.3 y WP-0.4 estén integrados y aceptados; 01/02/documentación no sustituyen ninguno.
G1 depende G0, llama.cpp conformante con GPU real, OpenRouter conformante y Remote Control policy/audit real.
G2 depende G1, drivers/CLI necesarios y task-suite/verifiers deterministas.
G3 depende G2 y manifiesto de superficies/perfiles/userland declarados.
G4 depende G3, evaluador/splits, proponente aislado, ledger y promoción/rollback con flag apagado.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: WBS agrupa lanes L2–L18 y TASK-PLAN registra estados actuales.
Propuesta: una tabla resumen en este documento enlaza a WBS y tareas; sin IDs alternativos ni duplicación de status.
Propuesta: cada paquete registra owner, spec, dependencias, archivos permitidos, evidencia y rollback en TASK-PLAN.
Ruta crítica del WBS: 0.1 → 0.3 → 0.4 → L2 → G1 → L11 → L14 → L16 → L18.

## 6. Flujo y estados

Ola 0 secuencial: snapshot revisable, smoke aislado, contrato aceptado, fake guionado.
G0 exige los cuatro integrados; recién después se abren lanes ola1 sobre base con commit.
Ola 1 L2/L3/L4/L5; merge por manager, un owner por zona, G1 tras drivers y Remote Control reales.
Ola 2 L7–L11 en paralelo cuando specs y G1 listos; G2 requiere task suite reproducible.
Ola 3 L12–L15 respeta manifiesto antes de editar userland; G3 comprueba rechazo de superficie no declarada.
Ola 4 L16/L17 en paralelo y L18 después; G4 demuestra aceptación/rechazo, caída y rollback.

## 7. Seguridad y recursos

Máximo cuatro workers de código simultáneos del WBS y un lock GPU por ejecución local.
Homes aislados con telemetry OFF; puertos lane dedicados; pesos solo existentes y en lectura.
Sin credenciales de CLI, no se prueba cuenta ni se inventa fixture; fuentes y licencias quedan registradas.
La ola 4 mantiene flag `alaira.selfImproving.enabled=false` por defecto y candidatos en worktrees desechables.

## 8. Persistencia y compatibilidad

TASK-PLAN es registro canónico de asignación, estado y evidencia; WBS mantiene estructura y criterios.
Gate tag/commit fija base revisable; sin snapshot limpio no se crean lanes que omitan cambios del proyecto.
Formatos session/ledger y perfiles cambian con migración/versionado documentado en sus specs.
Mantener enlaces de specs exactos del índice y marcar borrador/revisión frente a implementación integrada.

## 9. Fallos, cancelación y recuperación

Si gate previo falla, detener solo paquetes dependientes y continuar trabajo documental independiente.
Worker bloqueado conserva diff y reporta causa; manager replanifica sin tocar lane ajena.
Build/tests fallidos no se promueven; máximo de revisión según WBS y evidencia de fallo en plan.
Rollback se limita a cambios propios, sin reset general ni borrar modelos, sesiones o logs.

## 10. Aceptación positiva y negativa

Positiva: cada gate enlaza criterios WBS, paquete dueño, specs y evidencia concreta.
Positiva: cada dependencia de ola se comprueba antes de asignar; no hay código contra contrato no integrado.
Negativa: rechazar marcar G0/G1 por tests del fake o por specs redactadas.
Negativa: rechazar G2 sin verifier reproducible, G3 sin enforcement o G4 sin crash/rollback/flag apagado.
Negativa: rechazar un segundo tablero/estado paralelo al TASK-PLAN.

## 11. Verificación y rollback

Revisar contra WBS, índice de specs y entradas TASK-PLAN al cambiar secuencia o criterios.
No se ejecutaron gates en esta preparación; todos los estados siguen según TASK-PLAN/LUNA-P0.
Rollback: revertir solo redacción propia conservando trazas y estados anteriores canónicos.
