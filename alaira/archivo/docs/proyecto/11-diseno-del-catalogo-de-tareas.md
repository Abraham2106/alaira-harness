# 11 — Diseño del catálogo de tareas

Guía para escribir las tareas que faltan para H4. El catálogo es la pieza de la que depende todo lo demás: si las tareas no miden lo que el harness puede mejorar, ni la compuerta ni el experimento significan nada. Es **propuesta**; las cantidades por familia se ajustan con la baseline de H3.

## 1. Punto de partida

El catálogo actual (`alaira-core/catalogs/confirmatory-alaira-owned`) tiene 16 tareas: 8 de texto, 5 de archivos y 3 de instantánea de Git. Son pequeñas y sirven para probar la tubería, no para medir mejora: casi todas piden producir un valor literal.

El formato de tarea ya existe y no hay que cambiarlo. Cada tarea es un archivo JSON con identidad y versión, modalidad (`text`, `files` o `git-snapshot`), instrucciones para el ejecutor, archivos de entrada, un verificador, límites y métrica. Los verificadores disponibles son:

| Verificador | Comprueba |
|---|---|
| `exact-text` | El texto final es igual a uno esperado, tras una normalización declarada |
| `json-subset` | El texto final es JSON y contiene los campos esperados |
| `text-checks` | El texto final cumple una lista de comprobaciones (contiene, no contiene, longitud…) |
| `file-set` | Los archivos escritos coinciden con los esperados, por texto o por SHA-256 |
| `git-snapshot` | El estado y el diff de Git capturados por el evaluador coinciden con lo esperado |

## 2. Qué debe tener una buena tarea

1. **Mide algo que el harness puede cambiar.** Seguir un formato, usar bien una herramienta, verificar antes de terminar, recuperarse de un error. No mide conocimiento que el modelo tiene o no tiene.
2. **Tiene una sola respuesta correcta comprobable**, o un conjunto cerrado de ellas. Si hace falta juicio para corregirla, no entra.
3. **Se puede fallar por el motivo que interesa.** Un modelo que entiende la tarea pero descuida un detalle debe fallar; ese detalle es lo que un mejor harness arreglaría.
4. **Es independiente.** No depende de otra tarea, de la red, de la fecha ni del equipo.
5. **Es corta de ejecutar.** Con el modelo de 4 GB, objetivo de menos de un minuto; el presupuesto del experimento depende de esto ([09](09-protocolo-experimental.md) §6).
6. **Es propia.** No se copia de bancos públicos: el modelo pudo verlos y tienen licencias.
7. **Las instrucciones son lo que vería una persona**, no una pista de lo que comprueba el verificador. La tarea no dice "se comprobará que el archivo termine en salto de línea"; dice qué archivo hace falta.

## 3. Familias propuestas

Ocho familias, de 10 a 12 tareas cada una, para llegar a entre 80 y 96. Cada familia ejercita una capacidad que un harness puede reforzar.

| # | Familia | Qué exige al agente | Qué mejoraría un buen harness | Modalidad | Verificador |
|---|---|---|---|---|---|
| F1 | **Formato estricto** | Responder exactamente en el formato pedido: JSON válido, sin texto alrededor | Instrucción de formato; comprobación antes de responder | `text` | `json-subset`, `exact-text` |
| F2 | **Transformar datos** | Leer un archivo de entrada y producir otro derivado (ordenar, filtrar, convertir) | Leer antes de escribir; no inventar contenido | `files` | `file-set` por SHA-256 |
| F3 | **Edición acotada** | Cambiar solo lo pedido en un archivo existente | Releer tras editar; no tocar lo demás | `git-snapshot` | `git-snapshot` |
| F4 | **Varios pasos** | Producir dos o tres archivos que deben ser coherentes entre sí | Planificar; comprobar la coherencia al final | `files` | `file-set` |
| F5 | **Seguir restricciones** | Cumplir una prohibición explícita (no crear archivos extra, no modificar uno dado) | Guard que recuerda la restricción | `files`, `git-snapshot` | `file-set` sin extras; `git-snapshot` |
| F6 | **Recuperarse de un tropiezo** | La entrada tiene una irregularidad (línea vacía, campo ausente, nombre con espacios) que hay que manejar | Skill de manejo de casos límite; verificación | `files`, `text` | `file-set`, `json-subset` |
| F7 | **Extraer y resumir con precisión** | Sacar valores concretos de un documento de entrada | Citar del archivo, no de memoria | `text` | `json-subset`, `text-checks` |
| F8 | **Terminar bien** | La tarea solo está hecha si se cumple una condición final (archivo con salto de línea final, claves en orden, sin restos temporales) | Comprobación antes de cerrar el turno | `files` | `file-set` por SHA-256 |

Notas:

- Las familias F3 y F5 necesitan Git configurado en el evaluador. Si no lo está, esas tareas se reportan como no soportadas; conviene decidir antes de escribirlas si Git estará disponible en el contenedor.
- No hay familia de "razonamiento" ni de "conocimiento": no son lo que el harness cambia.
- Dentro de cada familia, la dificultad debe variar: unas tareas que el modelo base suele aprobar, otras que suele fallar.

## 4. Proceso para escribir una tarea

```mermaid
flowchart LR
    a["1 Redactar<br/>instrucciones y entradas"] --> b["2 Escribir el<br/>verificador"]
    b --> c["3 Artefacto correcto<br/>debe aprobar"]
    c --> d["4 Dos artefactos incorrectos<br/>deben fallar"]
    d --> e["5 Artefacto tramposo<br/>debe fallar"]
    e --> f["6 Revisión por<br/>otra persona"]
    f --> g["7 Probar con el<br/>modelo base"]
    g --> h["8 Asignar familia<br/>y versión"]
```

1. **Redactar.** Instrucciones en el idioma en que se usará el producto; entradas mínimas.
2. **Verificador.** El más estricto que siga aceptando toda respuesta correcta.
3. **Correcto conocido.** Un artefacto hecho a mano que debe aprobar. Se guarda junto a la tarea como prueba del verificador.
4. **Incorrectos conocidos.** Al menos dos, cada uno con el error que la tarea quiere detectar. Deben fallar, y por la comprobación esperada.
5. **Tramposo.** Un artefacto que satisface la forma sin hacer el trabajo (por ejemplo, el archivo esperado con contenido copiado de las instrucciones). Si aprueba, el verificador tiene un hueco ([08](08-seguridad-y-amenazas.md), amenaza A4).
6. **Revisión.** Alguien que no escribió la tarea comprueba que las instrucciones se entienden y que no delatan al verificador.
7. **Prueba con el modelo base.** Tres repeticiones. Se anota cuántas aprueba.
8. **Registrar.** Familia, versión `1.0.0`, y hash del manifiesto.

Una tarea sin los artefactos de los pasos 3 a 5 no entra al catálogo.

## 5. Calibración

Con la baseline de H3 se clasifica cada tarea:

| Resultado en 3 repeticiones | Clasificación | Qué se hace |
|---|---|---|
| 3 de 3 | Fácil | Se conservan pocas: sirven para detectar regresiones (R1) |
| 1 o 2 de 3 | Inestable | Las más informativas; son las que un mejor harness puede estabilizar |
| 0 de 3 | Difícil | Útil solo si el fallo es de harness y no de capacidad del modelo; se revisa el motivo |

Objetivo para el catálogo completo: tasa de éxito global del modelo base entre 30 % y 70 %, con las tres clases presentes en cada familia. Si una familia entera sale fácil o difícil, se reescribe.

La calibración se hace **antes** de partir y sellar. Después de sellar no se ajusta ninguna tarea reservada.

## 6. Particiones

- Estratificadas por familia: cada partición recibe tareas de todas las familias en proporción.
- Mínimos: 30 held-in, 20 held-out, 30 selladas. Si el catálogo llega a 96, lo que sobra va a la partición sellada, que es la que da potencia estadística.
- La partición se decide con una semilla registrada y la función que ya existe (`splitTaskCatalog`); no se eligen a mano las tareas de cada partición.
- Las tareas muy parecidas entre sí (misma plantilla con otros datos) van a la **misma** partición. Si una variante está en held-in y otra en la sellada, el resultado se infla.

## 7. Sellado

1. Las tareas de held-out y selladas reciben identificadores opacos; el identificador legible queda solo en la raíz del evaluador.
2. Cada tarea reservada lleva una cadena canario única en sus entradas.
3. La partición sellada se guarda en la raíz del evaluador, fuera de lo que monta el contenedor del proponente.
4. Se registran: hash del catálogo, hash de las particiones, semilla de partición.
5. Desde este momento nadie que trabaje en el proponente o en los prompts del ciclo abre las tareas selladas.

## 8. Versionado

- Una tarea nunca se edita en su sitio: un cambio crea una versión nueva y el hash del catálogo cambia.
- Durante H5 el catálogo no cambia.
- Tras el experimento, la partición sellada usada queda "quemada": para un experimento nuevo se escribe otra.

## 9. Criterios de aceptación del catálogo

- [ ] Al menos 80 tareas, de 8 familias, cada una con correcto, dos incorrectos y un tramposo que se comportan como se espera.
- [ ] Cada tarea revisada por alguien distinto de su autor.
- [ ] Baseline registrada por tarea; tasa global entre 30 % y 70 %.
- [ ] Particiones estratificadas, sin plantillas repartidas entre particiones.
- [ ] Partición sellada fuera del alcance del proponente, con prueba.
- [ ] Hashes y semilla registrados en el prerregistro ([12](12-plantilla-de-prerregistro.md)).
- [ ] Tiempo medio por tarea medido y coherente con el presupuesto del experimento.
