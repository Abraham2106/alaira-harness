import React from 'react';
import { useState, useHostTheme, Stack, Row, Grid, H1, H2, Text, Button, Pill, Callout, Table, Divider, Link } from "cursor/canvas";

const workspace = "${ALAIRA_ROOT}/";
const repo = workspace + "deepseek-harness/";
const events = [
  { id: "kernel", type: "avance", phase: "Infraestructura", title: "Aislamiento y bundles sincronizados", summary: "Se detectó un bundle que conservaba un preflight antiguo. Se reconstruyó y se verificó Docker real.", proof: "Prueba de aislamiento Docker 1/1; imagen local fijada, sin pull. Demuestra los escenarios probados, no toda la seguridad del sistema.", next: "Mantener las mismas garantías al pasar por el host real.", path: workspace + "planificacion/evidencias/No-fallback-host-sin-Docker-2026-11-13.md" },
  { id: "wiring", type: "avance", phase: "Integración", title: "Proposer, perfiles y recuperación conectados", summary: "El código conecta evidencia held-in, propuestas y snapshots base/candidato; se añadieron recibos y recuperación durable.", proof: "Pruebas con drivers fixture y Loader. Aceptación/rechazo, punteros y rollback tienen comprobaciones de control; eso todavía no acredita una campaña nativa completa.", next: "Ejercitar esos mecanismos con el modelo real.", path: repo + "packages/alaira/self-improving/src/host-start.ts" },
  { id: "seeds", type: "desvio", phase: "Decisión de trabajo", title: "Las semillas se atendieron demasiado pronto", summary: "Conecté semillas a configuración, petición y journal antes de cerrar la primera evaluación nativa.", proof: "74 pruebas pasaron y 1 se omitió en ese corte; el typecheck completo posterior pasó 5/5. Fue trabajo de reproducibilidad, pero no desbloqueó el recorrido principal.", next: "Prioridad corregida: completar primero base → propuesta → candidato → decisión.", path: workspace + "planificacion/evidencias/Proposer-semillas-nativas-2026-11-13.md" },
  { id: "model", type: "avance", phase: "Recursos", title: "Nemotron sí estaba en el equipo", summary: "La búsqueda inicial sólo cubrió raíces conocidas. Una búsqueda más amplia encontró el archivo en .runtime/g2-weights.", proof: "6.180.446.208 bytes; SHA-256 c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612. Runtime llama.cpp b11870 también verificado.", next: "Usar ese archivo existente en un hogar de evaluación aislado.", path: workspace + ".runtime/g2-weights/Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf" },
  { id: "durable", type: "avance", phase: "Ruta de producto", title: "Baseline separada y resultados por tarea", summary: "Los agentes añadieron una operación de solo baseline, API, launcher y almacenamiento de cada tarea/repetición.", proof: "Antes se conservaban agregados; ahora hay reserva previa y estados completed/failed en SQLite, con digests y costos. Se probaron reapertura, duplicados y validación de filas.", next: "Verificar esos recibos en ejecución nativa. Los subagentes quedaron detenidos por tu instrucción.", path: repo + "packages/alaira/task-suite/src/campaign-evidence.ts" },
  { id: "01", type: "fallo", phase: "Intento 01 · 03:04:35 CR", title: "Identificador de modelo inválido", summary: "El launcher anteponía un prefijo al UUID; la biblioteca sólo acepta UUID puro. Corregido.", proof: "Duración del launcher: 41 s. Terminó fallido antes de inferencia; no cuenta como baseline.", next: "Registro del modelo corregido para el siguiente hogar.", path: repo + ".runtime/native-baseline-pilot-20261113/receipt.json" },
  { id: "02", type: "fallo", phase: "Intento 02 · 03:07:57 CR", title: "Evaluación sin sesión preparada", summary: "El evaluador invocaba el driver sin una sesión cargada; ChatResidency rechazaba el acceso.", proof: "Duración del launcher: 33 s. El resultado no confirma inferencia válida. Se implementó sesión aislada → selección → carga → evaluación.", next: "Pasar la identidad de la sesión preparada a la petición de evaluación.", path: repo + ".runtime/native-baseline-pilot-20261113-02/receipt.json" },
  { id: "03", type: "fallo", phase: "Intento 03 · 09:23:04 CR", title: "Modelo listo; formato de sesión rechazado", summary: "El modelo cargó y la API confirmó que podía generar. El endpoint de baseline exigía UUID para una sesión cuyo protocolo admite otros IDs.", proof: "Duración del launcher: 141 s. effectiveRuntime quedó registrado. No se creó un recibo válido de evaluación. Se corrigió la validación en API y host, y se recompilaron los bundles.", next: "Repetir con hogar/evaluationId nuevos, manteniendo los recibos anteriores.", path: repo + ".runtime/native-baseline-pilot-20261113-03/receipt.json" },
  { id: "04", type: "fallo", phase: "Intento 04 · 09:27:55 CR", title: "Primera tarea interrumpida: bloqueo actual", summary: "La evaluación llegó a reservar la tarea json-array, pero terminó fallida sin usage completo.", proof: "Duración del launcher: 73 s. SQLite: 1 fila failed, status null, modelCalls 1, total parcial 123 tokens, complete false. Journal: EVALUATION_FAILED / UNKNOWN.", next: "Causa encontrada: la política de auditoría contenía @, carácter rechazado por el ledger. Corregida y verificada en SQLite; el intento 05 pasó.", path: repo + ".runtime/native-baseline-pilot-20261113-04/receipt.json" },
{"id": "05", "type": "avance", "phase": "Intento 05 · completado", "title": "Piloto nativo: 6/6 aprobadas", "summary": "Corregida la etiqueta de auditoría que contenía @. El stream pudo cerrar correctamente y conservar usage completo.", "proof": "6 ejecuciones requeridas, 6 completas dentro de límites; 338 según el contador anterior (sin caché), 6 llamadas, complete=true en ese recibo. Todas las filas pass. Descarga confirmada. Piloto texto/JSON, no estudio ni baseline mixta.", "next": "Baseline mixta de texto/archivos/Git en ejecución en un hogar independiente.", "path": "${ALAIRA_ROOT}/deepseek-harness/.runtime/native-baseline-pilot-20261113-05/receipt.json"},
{"id": "mixed02", "type": "avance", "phase": "Baseline mixta · completada", "title": "5/5 tareas reales: texto, archivos y Git", "summary": "La ejecución nativa completó cinco tareas ordinarias y nueve llamadas. Descarga confirmada y resultados persistidos.", "proof": "Modelo y runtime verificados. El recibo histórico registra701tokens con contador anterior que excluía caché; la contabilidad fue corregida después y no se comparan costos entre esas políticas. Catálogo1.1.x con instrucciones originales, fuera del preregistro histórico.", "next": "Campaña nativa de una ronda/un candidato en curso, con la sesión del proposer conectada y costo corregido.", "path": "${ALAIRA_ROOT}/deepseek-harness/.runtime/native-mixed-20261113-02/receipt.json"},
{"id": "campaign01", "type": "avance", "phase": "Campaña nativa · completada", "title": "Propuesta real evaluada y rechazada por R1/R3", "summary": "Nemotron generó un parche admitido. El candidato completó cinco tareas, pero empeoró held-out; se conservó el perfil base.", "proof": "Base1685 tokens, proposer459, candidato2074; total4218 incluyendo caché. Held-in1→1, held-out1→0,5. Sin violaciones. Journal real y puntero estable. Ledger de rechazo mostraba ceros: corregido después; segunda corrida confirmó ese arreglo contra el journal.", "next": "Ledger corregido y puntero estable verificados en segunda ronda. Siguiente hito: aceptación/promoción y recuperación nativas, y sealed independiente. No hay mejora demostrada.", "path": "${ALAIRA_ROOT}/planificacion/evidencias/Campana-nativa-rechazo-2026-11-13.md"},
{"id": "durable-native03", "type": "avance", "phase": "Campaña03 · archivo verificado", "title": "Candidato reconstruido y10resultados por tarea conservados", "summary": "La evaluación base y la candidata tienen referencias distintas. El rechazo ya no elimina los bytes del perfil evaluado.", "proof": "5 resultados base pass; candidato4 pass/1 fail.2artefactos con hashes verificados y reconstrucción por withSnapshot después del cierre. Resolución por identidad y puntero activo siguen en la baseline.", "next": "Cerrar aceptación/promoción y recuperación nativas; el estudio C0–C7 sigue pendiente.", "path": "${ALAIRA_ROOT}/planificacion/evidencias/Candidatos-y-resultados-durables-2026-11-13.md"},
{"id":"source-projection","type":"avance","phase":"Fuentes del proposer · implementadas","title":"El proposer ya recibe las fuentes editables verificadas","summary":"Antes veía fallos y rutas, pero no el prompt base. Ahora recibe hasta 8 prompts/skills, 4 KiB por archivo y 16 KiB en total, con hash verificado.","proof":"Proyección excluye archivos protegidos, rutas fuera de superficie, código, duplicados y hashes inválidos. Compilación focal y tsconfig.host completas sin errores; 21 pruebas pasaron y una se omitió por requisito Docker.","next":"Control01: baseline_incomplete. Control02: baseline y candidato5/5, rechazo por ausencia de mejora y mayor costo. Control03: baseline y candidato3/5; propuesta idéntica, rechazo y perfil conservado. Mismos gates R1–R5. No cuenta como mejora científica.","path":"${ALAIRA_ROOT}/deepseek-harness/packages/alaira/proposer/src/proposer.ts"},
{"id":"acceptance-controls","type":"avance","phase":"Controles01–03 · finalizados","title":"El proposer repitió el prompt; el gate conservó la baseline","summary":"El tercer control completó diez evaluaciones: base3/5 y candidato3/5. Los dos perfiles contienen exactamente los mismos bytes. No hubo promoción.","proof":"Total5614tokens incluyendo proposer y caché. Descarga confirmada. Se corrigió después el adaptador para rechazar propuestas vacías contra el perfil evaluado o un diff Git vacío; 12pruebas del proposer pasaron. La compilación host completa pasó antes de ese último ajuste; compilación focal posterior correcta.","next":"Aceptación/promoción nativa continúa pendiente. Estos controles son de ingeniería y no demuestran mejora científica. No hay una prueba nativa ejecutándose.","path":"${ALAIRA_ROOT}/planificacion/evidencias/Proposer-fuentes-editables-2026-11-13.md"},
];
const attempts = [
  ["01", "03:04:35", "41 s", "Registro inválido", "Corregido"],
  ["02", "03:07:57", "33 s", "Sesión no preparada", "Conexión añadida"],
  ["03", "09:23:04", "141 s", "Validación del ID de sesión", "Corregida"],
  ["04", "09:27:55", "73 s", "Primera tarea: consumo incompleto", "Sin resolver"],
];
const remaining = [
  ["1 · Baseline nativa", "Completar todas las tareas previstas y conservar verdictos, usage, costos y digests coherentes.", "Piloto nativo6/6 y baseline mixta5/5 completados."],
  ["2 · Baseline mixta", "Recorrer texto, archivos y Git con Docker fijado y Git explícito.", "Baseline mixta5/5 completada; catálogo revisado de ingeniería."],
  ["3 · Propuesta nativa", "El proposer recibe evidencia held-in y genera un parche admitido.", "Proposer nativo conectado a sesión preparada; parche real admitido y evaluado."],
  ["4 · Candidato y gate", "Ejecutar desde la misma base, comparar R1–R5 y conservar estable el perfil activo durante exploración.", "Rechazo nativo por R1/R3 verificado en dos rondas; ledger y journal coinciden."],
  ["5 · Promoción y recuperación", "Promover sólo tras gate, verificar marca/digest, reabrir y volver al digest previo ante rollback.", "Hay pruebas de control; falta demostración integrada con backend real."],
  ["6 · Sealed y export", "Checkpoint separado con presupuesto y export de evidencia durable sin secretos.", "Mecanismos probados en escenarios específicos; pendiente validación integral."],
  ["7 · Estudio C0–C7", "Suite representativa, ≥3 semillas, familias local/API, pares, costos, seguridad, transferencia e incertidumbre.", "No ejecutado. El piloto local preparado no sustituye el estudio."],
];

export default function AlairaExecutionTimeline() {
  const theme = useHostTheme();
  const [tab, setTab] = useState("timeline");
  const [filter, setFilter] = useState("todos");
  const [selected, setSelected] = useState("acceptance-controls");
  const active = events.find(e => e.id === selected)!;
  const visible = events.filter(e => filter === "todos" || e.type === filter);
  const muted = { color: theme.text.secondary };
  return <Stack gap={24} style={{ padding: 24, maxWidth: 1180, margin: "0 auto", color: theme.text.primary, background: theme.bg.editor }}>
    <Stack gap={8}>
      <Text tone="tertiary" size="small">ALAIRA / BITÁCORA DE EJECUCIÓN · 13 NOV 2026</Text>
      <H1>Qué avanzó, qué falló y dónde estamos</H1>
      <Text>El objetivo sigue siendo un MVP local completo y después una validación científica reproducible. La cadena nativa de propuesta y rechazo ya está verificada; el MVP completo y el estudio siguen abiertos.</Text>
      <Row gap={8} wrap><Pill>Modelo encontrado y verificado</Pill><Pill>Carga nativa confirmada</Pill><Pill>4 intentos fallidos</Pill><Pill>Piloto nativo 6/6</Pill><Pill>Piloto: sin mejora; rechazo correcto</Pill></Row>
    </Stack>
    <Callout title="Dos rondas nativas verificadas · candidato regresivo rechazado" tone="warning">
      El ciclo base → propuesta real → candidato → gate terminó. Held-out bajó de1 a0,5 y el gate rechazó por R1/R3, conservando el perfil. Total4218tokens incluyendo caché y proposer. La segunda ronda confirmó el ledger corregido: coincide con el journal y el perfil activo sigue en la baseline. Cleanup confirmado.
    </Callout>
    <Row gap={8} wrap>
      {[["timeline", "Línea de tiempo"], ["now", "Por qué no cierra"], ["finish", "Qué falta para terminar"]].map(([id,label]) => <Button key={id} variant={tab === id ? "primary" : "secondary"} onClick={() => setTab(id)}>{label}</Button>)}
    </Row>
    {tab === "timeline" && <Stack gap={16}>
      <Row gap={8} wrap>{[["todos","Todo"],["avance","Avances"],["fallo","Intentos fallidos"],["desvio","Desvíos de prioridad"]].map(([id,label]) => <Button key={id} variant={filter === id ? "secondary" : "ghost"} onClick={() => setFilter(id)}>{label}</Button>)}</Row>
      <Grid columns="repeat(auto-fit, minmax(300px, 1fr))" gap={24} align="start">
        <Stack gap={0}>
          {visible.map(e => <button key={e.id} onClick={() => setSelected(e.id)} aria-pressed={selected === e.id} style={{ width: "100%", textAlign: "left", cursor: "pointer", font: "inherit", padding: "16px 14px", border: 0, borderBottom: `1px solid ${theme.stroke.tertiary}`, borderLeft: `3px solid ${selected === e.id ? theme.accent.primary : theme.stroke.tertiary}`, background: selected === e.id ? theme.fill.secondary : theme.bg.editor, color: theme.text.primary }}>
            <div style={{ ...muted, fontSize: 12, marginBottom: 5 }}>{e.phase}</div>
            <div style={{ fontWeight: 600, lineHeight: 1.45 }}>{e.title}</div>
          </button>)}
        </Stack>
        <Stack gap={16} style={{ padding: 20, border: `1px solid ${theme.stroke.tertiary}`, borderRadius: 8, background: theme.bg.elevated }}>
          <Text tone="tertiary" size="small">DETALLE SELECCIONADO · {active.phase}</Text>
          <H2>{active.title}</H2><Text>{active.summary}</Text>
          <Divider/><Text weight="semibold">Qué demuestra la evidencia</Text><Text tone="secondary">{active.proof}</Text>
          <Text weight="semibold">Acción siguiente</Text><Text>{active.next}</Text>
          <Link href={active.path}>Abrir fuente o recibo</Link>
        </Stack>
      </Grid>
      <Stack gap={8}><H2>Los cuatro intentos nativos</H2><Text tone="secondary" size="small">Fuente: receipt.json de cada hogar · 13 nov 2026 · hora de Costa Rica. Duración = finishedAt − startedAt del launcher; incluye arranque y limpieza, no es latencia del modelo.</Text><Table headers={["Intento","Inicio CR","Duración","Dónde se detuvo","Estado de la corrección"]} rows={attempts} stickyHeader/></Stack>
    </Stack>}
    {tab === "now" && <Stack gap={20}>
      <H2>La prueba real expuso conexiones que los fixtures no cubrían</H2>
      <Text>Los fixtures reemplazaban el modelo y permitían comprobar gates, perfiles y recuperación. No pasaban por todas las reglas de la biblioteca local, la sesión preparada y el transporte nativo. Por eso había pruebas verdes y el primer recorrido real seguía fallando.</Text>
      <Table headers={["Tramo", "Estado comprobado"]} rows={[
        ["Archivo y runtime", "Nemotron 5,8 GiB y llama.cpp b11870 verificados por SHA-256."],
        ["Arranque y autenticación", "El launcher inicia un host aislado y alcanza la API autenticada."],
        ["Selección y carga", "El intento 03 registró modelo listo y perfil efectivo de ejecución."],
        ["Sesión → evaluación", "Se corrigió la validación; el intento 04 ya reservó una tarea."],
        ["Resultado completo por tarea", "Piloto texto6/6 y baseline mixta5/5; la segunda campaña registra4.218tokens físicos incluyendo caché y proposer."],
        ["Baseline válida", "Baseline mixta5/5 completada; dos rondas nativas con candidato evaluado y rechazado."],
      ]}/>
      <H2>Qué hice mal en la ejecución del trabajo</H2>
      <ul style={{ lineHeight: 1.7, paddingLeft: 22, margin: 0 }}><li>Di demasiado peso a pruebas de componentes antes de cerrar un recorrido nativo temprano.</li><li>Interpreté una búsqueda incompleta de modelos como un bloqueo de recursos. El Nemotron sí estaba en el equipo.</li><li>Atendí semillas y planificación científica antes de completar la demostración principal.</li><li>El diagnóstico inicial era demasiado genérico. La causa del intento04 ya se identificó y corrigió: una etiqueta de auditoría con @.</li></ul>
      <Callout title="Qué cambia ahora">El recorrido mixto de base, propuesta y candidato ya se ejecutó dos veces. Queda demostrar aceptación/promoción nativa, recuperación y sealed, además del estudio completo. Esta vista refleja evidencia verificada; no inventa resultados pendientes.</Callout>
    </Stack>}
    {tab === "finish" && <Stack gap={16}>
      <H2>Criterios de cierre, en orden</H2>
      <Table headers={["Entrega", "Qué debe poder verificarse", "Estado actual"]} rows={remaining} stickyHeader/>
      <Callout title="Qué significará terminar el MVP">Una ejecución desde la entrada estándar deberá mostrar qué modelo y perfil se usaron, qué tareas se completaron, qué cambio se propuso y por qué se aceptó o rechazó; después deberá demostrar recuperación y rollback. Un resultado sin mejora puede ser válido si el recorrido y la evidencia están completos.</Callout>
      <Text tone="secondary">No asigno un porcentaje: contar archivos o tests produciría una precisión falsa. La cadena nativa de rechazo ya funciona; el siguiente hito es promoción y recuperación nativas con evidencia durable.</Text>
    </Stack>}
    <Divider/>
    <Row gap={16} wrap><Link href={workspace + "planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md"}>Reporte completo</Link><Link href={repo + "scripts/alaira-native-baseline.mjs"}>Launcher nativo</Link><Link href={repo + "packages/alaira/task-suite/src/campaign-evidence.ts"}>Almacén de evidencia</Link><Link href={workspace + "planificacion/GOAL-VIGENTE.md"}>Objetivo y bitácora</Link></Row>
    <Text tone="tertiary" size="small">Corte posterior a tres controles de aceptación y corrección de propuestas vacías · fuentes: recibos locales, SQLite de evidencia/journal, código y salidas de compilación. Los tests mencionados son snapshots de sus corridas, no certificación del estudio completo. Trabajo individual; subagentes detenidos. Cambios locales sin publicación nueva.</Text>
  </Stack>;
}
