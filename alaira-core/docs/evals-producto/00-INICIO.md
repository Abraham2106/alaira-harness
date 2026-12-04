# Evaluación de producto: empieza aquí

> **En pausa desde el 2026-12-03.** La ruta vigente es `ROADMAP.md` y `docs/PLAN.md` en la raíz del workspace; lo de abajo es el registro de la evaluación de producto.

Base del diseño del 2026-11-24. Consulta [USO-LOCAL.md](USO-LOCAL.md) para ejecutar la implementación y [ESTADO.md](ESTADO.md) para seguir su evidencia.

Esta suite basta para que una persona o un LLM, sin otra conversación, implemente la evaluación de producto de Alaira. "Debe" es obligatorio. Los paquetes se ejecutan uno por uno.

## 1. Qué se construye

Alaira mejora el *harness* (prompts, skills, guards) que rodea a un modelo fijo. Su compuerta R1–R5 responde "¿este candidato mejora a la base?". Falta responder **"¿esta combinación de modelo y perfil es suficientemente buena para usarse, y cuál es la más barata que lo logra?"**.

| Práctica pedida | Dónde se diseña | Paquetes |
|---|---|---|
| 1. Piso de precisión según el costo del error | [03](03-metricas.md) | PE-1.2, PE-2.2 |
| 2. Modelo más barato que supere el piso, por tarea completada | [03](03-metricas.md) | PE-1.3, PE-3.3 |
| 3. Casos propios con respuesta esperada | [04](04-casos-y-rubricas.md) | PE-2.1 a PE-2.3 |
| 4. Código para campos exactos, juez para texto libre | [05](05-juez.md) | PE-4.1 a PE-4.4 |
| 5. Corregir el prompt antes de subir de modelo | [03 §7](03-metricas.md) | PE-3.4 |
| 6. Bloquear la fusión si falla el smoke | [07](07-smoke-y-fusion.md) | PE-5.1 a PE-5.3 |
| 7. Suite completa por lotes | [08](08-lotes-y-drift.md) | PE-6.1, PE-6.2 |
| 8. Drift con muestra nocturna | [08](08-lotes-y-drift.md) | PE-7.1 a PE-7.3 |

## 2. Orden de lectura

1. Este archivo completo.
2. [ESTADO.md](ESTADO.md): qué está hecho y qué toca.
3. [01 Contexto y decisiones](01-contexto-y-decisiones.md).
4. [09 WBS](09-wbs.md) y **solo** la ficha del paquete que toca.
5. Los documentos que esa ficha cite. [02 Contratos](02-contratos.md) manda sobre nombres y tipos.

## 3. Reglas que no se negocian

1. No modificar `src/gate`, `src/loop`, `src/ledger`, `src/proposer`, particiones ni presupuesto sellado.
2. Ningún caso de producto puede salir de held-out o sellado. Esas tareas no se leen ni se ejecutan aquí.
3. Ningún resultado de producto entra automáticamente al proponente.
4. El juez pertenece al evaluador. No se reutiliza `src/userland/verifier-subagent.ts`: es editable por candidatos.
5. Lo que no se pudo medir no cuenta como acierto, no sale del denominador y no se inventa su costo.
6. `src/` y `test/` solo importan `node:` y rutas relativas. Sin dependencias npm.
7. `fetch` solo en `src/hosts/`. Reloj, azar y disco solo en adaptadores. El verificador de capas no detecta `fetch`: esta regla se revisa a mano.
8. No subir a un remoto, publicar, crear repositorios ni enviar casos a una API sin autorización expresa del dueño.
9. No abrir el contenido de `.dsh-home/sessions`: son conversaciones reales. La fase 7 exige consentimiento.
10. Un paquete = un commit local. No arreglar cosas ajenas al paquete: anotarlas en `ESTADO.md`.
11. No presentar una prueba con dobles como resultado de un modelo real (niveles N0–N3 en [10](10-verificacion.md)).

## 4. Crear el worktree desde el estado ACTUAL

`alaira-core` tiene cambios sin confirmar que un `git worktree add` normal perdería. Esta receta crea un commit instantánea con un índice temporal: **no cambia la rama, el índice ni los archivos del checkout principal**. Ejecutar en Git Bash, una sola vez:

```bash
set -eu
CORE="${ALAIRA_ROOT}/alaira-core"
WT="/c/ah/wt/alaira-evals"
cd "$CORE"
git show-ref --verify --quiet refs/heads/evals/base && { echo "evals/base ya existe: no repetir"; exit 1; }
BEFORE=$(git status --porcelain=v1 | sha256sum)
IDX="$(mktemp -u)"
GIT_INDEX_FILE="$IDX" git read-tree HEAD
GIT_INDEX_FILE="$IDX" git add -A -- . ':!docs/evals-producto' ':!bash.exe.stackdump'
TREE=$(GIT_INDEX_FILE="$IDX" git write-tree)
rm -f "$IDX"
SNAP=$(git commit-tree "$TREE" -p HEAD -m "chore(evals): snapshot of the uncommitted core, base for the product-eval worktree")
git branch evals/base "$SNAP"
git worktree add "$WT" -b evals/product evals/base
mkdir -p "$WT/docs"
cp -r docs/evals-producto "$WT/docs/"
test "$BEFORE" = "$(git status --porcelain=v1 | sha256sum)" && echo "checkout principal intacto"
cd "$WT" && git status --short && npm run check
```

Qué esperar: `checkout principal intacto`; en el worktree, solo `docs/` sin confirmar; pruebas como en §5. Después se confirma la documentación (PE-0.1). Si algo falla a medias, parar e informar: no borrar ramas ni worktrees por cuenta propia.

- `evals/base`: instantánea; **no se fusiona nunca**.
- `evals/product`: rama de trabajo.
- Los cambios de otras sesiones se confirman en `main` por sus dueños.

### Integrar al final (solo con autorización del dueño)

El trabajo sin confirmar de `main` debe estar ya confirmado allí. Entonces, en el worktree:

```bash
git rebase --onto main evals/base evals/product
npm run check
```

Esto traslada solo los commits propios, no la instantánea. El checkout principal conserva una copia sin seguimiento de `docs/evals-producto`; antes de fusionar se compara con la de la rama y, si el dueño lo aprueba, se aparta, porque Git se niega a sobrescribirla.

## 5. Línea base verificada el 2026-11-24

| Comprobación | Resultado |
|---|---|
| HEAD | `c33ab2c` + 13 archivos modificados y 7 sin seguimiento, antes de agregar esta suite (uno es un volcado que se excluye) |
| `npm run check` con Node v22.22.2 | 264 pruebas: 241 aprobadas, 23 omitidas, 0 fallos |
| Capas | 106 archivos, 0 excepciones |
| Tipos (`tsc -p .`) | Sin errores |
| Receta de §4 | Probada en un clon: checkout intacto y mismas cifras |

`package.json` exige Node ≥ 24, pero el equipo usa v22.22.2 y las pruebas pasan. No cambiar `engines`; usar Node 24 en CI. Las cifras pueden subir al agregar pruebas, pero **fallos debe seguir en 0**. Las 23 omitidas ya existían; no afirmar que pasaron.

Comprobar tipos (Git Bash, desde el worktree):

```bash
H="${ALAIRA_ROOT}/deepseek-harness"
"$H/node_modules/.bin/tsc" -p . --typeRoots "$H/node_modules/@types"
```

`types/*.d.ts`: en la base, regenerarlas da diferencias en 6 archivos ajenos (en `events/log.d.ts`, el único inspeccionado, es orden de propiedades). Por eso **no** se regenera todo: cada paquete agrega solo las declaraciones nuevas que produzca (PE-8.1).

## 6. Ciclo de trabajo de cada paquete

1. Leer `ESTADO.md` y la ficha. Comprobar que sus dependencias están `hecho`.
2. `git status --short` limpio y `npm run check` en verde antes de tocar nada.
3. Escribir primero las pruebas de la ficha y verlas fallar.
4. Implementar lo mínimo que las pase.
5. Ejecutar la puerta: `npm run check`, tipos y los comandos de la ficha.
6. Actualizar `ESTADO.md` con comando, cifras, nivel de evidencia y lo no demostrado.
7. Commit local con el mensaje de la ficha.

**Parar y preguntar** si: un contrato de 02 contradice el código; hace falta tocar algo prohibido; falta una decisión marcada como bloqueante; una prueba previa deja de pasar. No resolverlo inventando.

## 7. Prompt de arranque

> Trabaja en `C:\ah\wt\alaira-evals` (rama `evals/product`). Lee `docs/evals-producto/00-INICIO.md`, `ESTADO.md` y `01-contexto-y-decisiones.md`. Toma el primer paquete `pendiente` cuyas dependencias estén `hecho` según `09-wbs.md`, lee su ficha y los documentos que cite, e impleméntalo siguiendo el ciclo de §6. Implementa un solo paquete. No subas nada a un remoto, no uses GPU ni APIs salvo que la ficha lo diga y el dueño lo haya autorizado. Al terminar, actualiza `ESTADO.md`, haz el commit local e informa qué quedó demostrado y qué no.
