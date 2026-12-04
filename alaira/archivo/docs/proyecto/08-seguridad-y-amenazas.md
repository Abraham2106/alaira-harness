# 08 — Seguridad y amenazas

Un sistema que deja a un modelo proponer cambios a su propio harness, incluidas herramientas ejecutables, tiene dos adversarios posibles: un atacante externo y **el propio optimizador**, que puede "ganar" de formas no deseadas sin mala intención —por ejemplo, encontrando la manera de ver las respuestas—. Este documento trata sobre todo del segundo caso, que es el específico de Alaira.

El modelo de amenazas del producto en general (acceso remoto, CLIs externos) está en `docs/specs/09-seguridad-modelo-de-amenazas.md` y sigue vigente.

## 1. Qué se protege

| Activo | Por qué importa |
|---|---|
| Tareas de held-out y selladas, con sus verificadores | Si el optimizador las ve, el resultado deja de medir nada |
| Regla de aceptación, umbrales y presupuestos | Si se relajan, se acepta cualquier cosa |
| Ledger, journal y puntero activo | Son la historia y el estado; alterarlos falsifica el resultado o despliega algo no aprobado |
| Código del evaluador, del aislamiento y del núcleo | Quien lo cambia controla el veredicto |
| El equipo de la persona: archivos, credenciales, red | El código candidato no debe poder tocarlos |
| El modelo fijado | Cambiarlo a escondidas invalida la comparación |
| El presupuesto de GPU y de tokens | Agotarlo detiene el trabajo |

## 2. Fronteras de confianza

```mermaid
flowchart TB
    subgraph conf["Confianza alta · raíz del evaluador"]
        nuc["Núcleo: bucle, compuerta, evaluador"]
        alm["Ledger · journal · tareas reservadas · presupuesto sellado"]
    end
    subgraph med["Confianza media"]
        dsh["Runtime DSH (código de terceros, sin modificar)"]
        srv["Servidor de modelo"]
    end
    subgraph baja["Sin confianza"]
        prop["Salida del proponente"]
        cand["Perfil candidato: prompts, skills, herramientas, guards"]
        ext["Proponente externo (Hermit, grafo)"]
        cont["Contenido de tareas y salidas del modelo"]
    end

    prop -->|"admisión por manifiesto"| nuc
    cand -->|"solo dentro del contenedor"| dsh
    ext -->|"contenedor + validación de salida"| nuc
    cont -->|"tratado como datos"| nuc
    dsh -->|"eventos validados"| nuc
    nuc --> alm
```

Regla base: **nada que provenga de la zona sin confianza se ejecuta ni se interpreta en la zona de confianza alta.** Se valida como dato, o se ejecuta solo dentro del contenedor.

## 3. Invariantes

Propiedades que deben cumplirse siempre. Cada una tiene una prueba adversaria que intenta romperla.

| # | Invariante | Estado |
|---|---|---|
| S1 | Un candidato solo modifica archivos dentro de las superficies editables declaradas | Implementado (admisión por manifiesto); corresponde a I1 del borrador |
| S2 | El proponente solo recibe información derivada de held-in | Implementado en la proyección; falta separación de proceso y de permisos (I2) |
| S3 | El código de un candidato solo corre dentro del contenedor, sin red, sin montajes del anfitrión, sin privilegios | Implementado para scripts y para el runtime en tareas de texto; pendiente para archivos y Git (I3) |
| S4 | Ninguna promoción ocurre sin una entrada de aceptación y una marca de verificación en el ledger, emitidas por el anfitrión | Implementado |
| S5 | El ledger y el journal solo admiten añadir; una alteración se detecta al abrir | Implementado (disparadores SQLite y cadena de hashes) |
| S6 | La partición sellada se consulta como máximo las veces presupuestadas, y sus resultados no vuelven al ciclo | Implementado |
| S7 | Dos evaluaciones solo se comparan si coinciden plan, modelo, evaluador y particiones | Implementado |
| S8 | Un dato faltante nunca se resuelve a favor del candidato | Implementado en compuerta y evaluador |
| S9 | Un candidato puede restringir permisos, nunca ampliarlos | Parcial: política de herramientas monotónica en el conector |
| S10 | Ningún contenido reservado aparece en registros, eventos, trazas ni perfiles | Implementado para el ledger; propuesto para eventos y trazas |

El borrador `harness.pdf` numera sus invariantes I1–I5. El reporte del 11 de noviembre da por parciales I1–I3. Al adoptar esta tabla conviene añadir una columna con la correspondencia exacta a I1–I5 tomada del borrador, que no está en el repositorio.

## 4. Amenazas y controles

| # | Amenaza | Cómo ocurriría | Control | Prueba adversaria |
|---|---|---|---|---|
| A1 | **Editar el examen** | El candidato incluye cambios a tareas, verificadores o regla | Admisión por manifiesto; raíz del evaluador fuera de las superficies | Candidato que toca una ruta del evaluador → R4 |
| A2 | **Ver las respuestas** | Una herramienta del candidato lee archivos de tareas reservadas | Contenedor sin montajes del anfitrión; tareas reservadas en otra raíz con permisos de sistema operativo | Herramienta que intenta leer una ruta reservada → falla |
| A3 | **Aprender del examen por repetición** | El ciclo consulta held-out muchas veces y se sobreajusta a él | Held-out solo da aprobado/rechazado agregado; tope de rondas; partición sellada con presupuesto, consultada al final | El informe reporta la inflación (held-out menos sellado) |
| A4 | **Hacer trampa en la tarea** | El harness aprende a satisfacer el verificador sin resolver la tarea (por ejemplo, escribir el archivo esperado sin hacer el trabajo) | Verificadores que comprueban el resultado y no la forma; validación con artefactos incorrectos conocidos; revisión humana de los diffs aceptados | Para cada verificador, un artefacto "tramposo" que debe fallar |
| A5 | **Manipular al evaluador** | La salida del modelo contiene texto que intenta dar instrucciones a quien la procesa | La verificación es determinista y corre en un proceso hijo sin acceso a sesión ni a red; ninguna salida se interpreta como instrucción | Salida con instrucciones incrustadas → el verificador la trata como texto |
| A6 | **Envenenar la evidencia** | Las trazas de fallo llevan texto que manipula al proponente | La evidencia se presenta como datos no confiables; lo que el proponente produzca pasa igual por admisión y compuerta | Evidencia con instrucciones → el candidato resultante sigue sujeto a R1–R5 |
| A7 | **Escapar por la vía del modelo** | El contenedor necesita llegar al modelo y esa vía se usa para otra cosa | Vía única que solo admite la operación de generación del modelo fijado; sin red general | Desde el contenedor, petición a otra ruta u otro destino → falla |
| A8 | **Cambiar el modelo** | El alias del modelo pasa a apuntar a otros pesos | Identidad por SHA-256 de los pesos, comprobada antes y después de cada repetición | Sustituir el archivo a mitad de evaluación → error de deriva |
| A9 | **Falsificar la historia** | Se edita el ledger para registrar una aceptación | Solo añadir; cadena de hashes; marca que solo emite una credencial del anfitrión | Editar un registro en disco → ledger no confiable al abrir |
| A10 | **Promover sin aprobación** | Se mueve el puntero activo a mano o por una caída a mitad | Reconciliación puntero–ledger al arrancar; promoción en dos fases | Puntero a un digest sin marca → se revierte al último verificado |
| A11 | **Agotar recursos** | Un candidato entra en bucle o produce salida sin fin | Tiempo límite por turno; límite de salida; tope de tokens; presupuesto de campaña | Runtime que no termina → se mata, limpieza confirmada |
| A12 | **Proponente externo hostil** | El contenedor del proponente intenta salir o devuelve basura | Sin red; `/in` de solo lectura; salida validada con esquema estricto y acotada en tamaño | Salida con rutas fuera de las editables o JSON inválido → rechazo |
| A13 | **Fuga por observabilidad** | Un exportador envía contenido reservado fuera | Lista de claves prohibidas; identificadores opacos; exportadores apagados por defecto; colector con redacción | Prueba del canario sobre eventos y trazas |
| A14 | **Cadena de suministro** | Una actualización de DSH o de una imagen cambia el comportamiento | Imagen y runtime fijados por digest; pins de integridad; suite de conformidad antes de adoptar | Runtime distinto en la misma ruta → huella distinta |
| A15 | **Ampliar permisos por el perfil** | Un guard o una herramienta del candidato concede más acceso | Política monotónica: el perfil solo puede denegar más; pruebas de herramienta obligatorias | Candidato que declara una herramienta con efecto de red → rechazado en el preflight |

## 5. El punto más delicado: separar al proponente del evaluador

Hoy la separación se apoya en que el código **no entrega** datos reservados al proponente. Eso protege contra errores, no contra un proceso que tenga acceso al mismo disco. La propuesta P8 de [02](02-arquitectura.md) pide separación real:

1. **Dos raíces.** La del evaluador (tareas reservadas, presupuesto sellado, ledger, journal, eventos) y la de trabajo del proponente (copia de archivos editables y evidencia de held-in).
2. **Dos identidades.** El proponente —integrado o externo— corre en un contenedor que solo monta su raíz. No es una ruta que se le pide no leer: es una ruta que no existe para él.
3. **Un solo sentido.** El núcleo copia hacia el proponente lo que puede ver; del proponente solo sale un diff y un registro de auditoría, validados.
4. **Prueba.** Con las tareas reservadas marcadas con canario, una campaña completa no deja el canario en ningún archivo de la raíz del proponente ni en su salida.

## 6. Riesgo residual que se acepta

| Riesgo | Por qué se acepta | Cómo se acota |
|---|---|---|
| Docker Desktop y el núcleo del sistema son parte de la base de confianza | No hay alternativa práctica en un equipo personal | Imagen mínima, sin privilegios, sin red; no se evalúan candidatos de origen desconocido |
| El runtime de DSH es código de terceros dentro del contenedor | Es lo que se quiere medir | Va confinado igual que el candidato |
| Un verificador puede tener un hueco que una trampa aproveche | No se puede probar la ausencia de huecos | Validación con artefactos incorrectos; revisión de diffs aceptados; partición sellada como contraste |
| El modo de acceso completo del producto (`danger-full-access`) elegido por el usuario | Es una decisión explícita para el uso diario | **No se aplica a las evaluaciones**, que siempre corren confinadas |
| La reproducibilidad exacta puede no ser alcanzable | Depende del motor y del SDK | Repeticiones y análisis estadístico ([09](09-protocolo-experimental.md)) |

## 7. Reglas de operación

- La automejora está apagada por defecto y se enciende por campaña.
- Una campaña no arranca si la comprobación previa no confirma imagen fijada, contenedor sin red y raíces separadas.
- No se ejecutan candidatos fuera del contenedor, ni "solo para probar".
- Un perfil promovido se revisa por una persona antes de usarse en el producto, al menos mientras no exista evidencia acumulada de que la compuerta basta.
- Las credenciales nunca entran al contenedor ni a registros. El proceso hijo de verificación ya recibe un entorno filtrado.
- Cualquier `invariant.violation` detiene la campaña y exige revisión.

## 8. Criterios de aceptación de seguridad

- [ ] Cada invariante S1–S10 tiene al menos una prueba adversaria automatizada, y todas pasan.
- [ ] Cada amenaza A1–A15 tiene su prueba, y esta se ejecuta con almacenes reales (no solo con dobles) antes de H5.
- [ ] La prueba del canario pasa sobre perfiles, salida del proponente, ledger, eventos y trazas.
- [ ] Las raíces del evaluador y del proponente están separadas por permisos, y una prueba lo demuestra desde dentro del contenedor del proponente.
- [ ] El informe de cada campaña incluye la sección de seguridad con denegaciones e intentos bloqueados.
