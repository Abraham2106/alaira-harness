# 10 — Verificación y trazabilidad

## 1. Niveles

| Nivel | Significa | Se puede decir |
|---|---|---|
| N0 | Tipos correctos | "compila" |
| N1 | Dobles de prueba | "implementado" |
| N2 | Proceso/recurso real, modelo simulado | "integrado" |
| N3 | Modelo real con recibo | "demostrado" |

Omitido no es aprobado. Un resultado negativo también se registra.

## 2. Puerta de cada paquete

```bash
npm run check
H="${ALAIRA_ROOT}/deepseek-harness"
"$H/node_modules/.bin/tsc" -p . --typeRoots "$H/node_modules/@types"
git diff --check
git diff --name-only HEAD
```

El último listado solo contiene archivos previstos por la ficha y `ESTADO.md`. Comprobación de frontera (no debe imprimir nada):

```bash
git diff --name-only evals/base -- src/gate src/loop src/ledger src/proposer src/userland src/tasks catalogs/confirmatory-alaira-owned
grep -rnE "evals/" src/gate src/loop src/ledger src/proposer || true
grep -rn "fetch(" src/evals || true
```

## 3. Estilo

Código, nombres, comentarios y mensajes de error en inglés, como el resto del núcleo; documentación en español. Sin punto y coma, comillas simples, `readonly`, imports con `.ts`, `import type` para tipos. Pruebas: `test/evals/*.test.ts`, con `import { expect, it, onTestFinished } from '../harness.ts'`. Revisar `test/expect.ts` antes de usar un matcher. Cada puerto nuevo tiene suite de contrato en `test/contracts/` ejecutada por su doble y por su implementación real.

## 4. Matriz

| Requisito | Prueba o evidencia | Paquete |
|---|---|---|
| Wilson correcto | 7 vectores de 03 §3 | PE-1.2 |
| Piso inalcanzable rechazado | 0,90/34 no; 0,90/35 sí | PE-1.2, 2.1 |
| Fallo no abarata el costo | Dividir entre aciertos | PE-1.3 |
| Costo incompleto no se compara | `incomparable` | PE-1.3, 3.3 |
| JSON inválido es fallo; hijo caído es infraestructura | Tabla 03 §2, fila a fila | PE-1.4 |
| `dev` y `test` no comparten plantilla | `GROUP_LEAK` | PE-2.1 |
| Sin tareas reservadas | `RESERVED_OVERLAP` | PE-2.1 |
| Verificadores detectan errores | Muestras de cada caso | PE-2.3 |
| Reserva antes de gastar | El doble comprueba el orden | PE-3.2 |
| Reanudación sin duplicar ni perder | Cortes en 4 puntos | PE-3.2 |
| `test` no revela casos | Búsqueda de ids y explicación en JSON y Markdown | PE-3.3 |
| `fingerprint` no cambia | Comparación con y sin callback | PE-3.1 |
| Texto hostil no cierra etiquetas | Inyección en fuente, respuesta y rúbrica | PE-4.1 |
| Juez solo loopback | Lista de URL rechazadas | PE-4.2 |
| Juez sin calibrar ⇒ provisional | Decisión | PE-3.3, 4.3 |
| Recibo caduca al cambiar bytes | Cambiar un byte del sujeto | PE-5.1 |
| Regresión plantada bloquea | Salida 3 | PE-5.2 |
| Lote incompleto no decide | Faltante, duplicado y desconocido | PE-6.1 |
| Alerta 2σ | Vector 08 §4 | PE-7.1 |
| Sin consentimiento no entra | Buzón | PE-7.2 |
| Compuerta intacta | §2, frontera | todos |

## 5. Terminado por hito

| Hito | Terminado cuando |
|---|---|
| M1 Base medible | PE-1 a PE-3 en `hecho`; informe reproducible con dobles (N1) |
| M2 Primera medición | 20 casos `dev` aprobados, una variante real y recibo N3; estado `provisional` |
| M3 Juez útil | Registro de calibración válido con etiquetas humanas |
| M4 Decisión | 40 casos `test` aprobados, política aprobada, dos o más variantes; selección o resultado negativo documentado |
| M5 Bloqueo | Regresión plantada bloqueada; protección de rama si hay remoto |
| M6 Continuo | Noche reanudada y alerta plantada; `live` solo con OD-4 |

M1 no demuestra calidad de ningún modelo. M2 a M4 dependen de personas y modelo real.

## 6. Riesgos

| Riesgo | Señal | Respuesta |
|---|---|---|
| Sobreajustar `test` | Consultas ≥ 5 | Nueva versión del catálogo |
| Juez complaciente | Falsos correctos | Rúbrica; juez más capaz; calificar por código |
| Casos fáciles | Todas las variantes al 100 % | Añadir casos reales difíciles |
| Ruido | Muchos inestables | Más casos; después más repeticiones |
| Choque con H5 | PE-3.1 sin integrar | No integrar hasta que H5 termine |
| Otra sesión edita los mismos archivos | Conflicto en rebase | Resolver con su dueño; no sobrescribir |
| Base instantánea envejece | `main` avanza | Rebase con `--onto`, nunca fusionar `evals/base` |
| Costos incompletos por timeouts | `perCompleted` nulo | Informar; arreglar la causa; no estimar |
