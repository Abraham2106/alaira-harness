# Baseline nativa mixta — 2026-11-13

Recibo: `deepseek-harness/.runtime/native-mixed-20261113-02/receipt.json`.

Cinco tareas ordinarias completadas y aprobadas, cero errores/unsupported, nueve llamadas nativas. Incluye archivos, Git y texto/JSON. Dos revisiones de git-snapshot aparecen como tareas distintas por su versión. El modelo es Nemotron GGUF c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612, llama.cpp b11870. Operación baseline sin proposer ni promoción; hogar aislado y cleanup confirmado.

El catálogo histórico no tenía input.instructions. Se preservó y se crearon revisiones 1.1.x en `.runtime/native-mixed-catalog-20261113`, usando exclusivamente el enunciado original prompt.txt como instrucciones; los verificadores históricos se conservaron. Este catálogo no es el preregistro histórico ni una suite representativa del paper.

El recibo registra 701 tokens bajo la política de costo entonces vigente (entrada no cacheada + salida). Al revisar la contabilidad se detectó que omitía cacheRead/cacheWrite. Se corrigieron ModelTokenMeter y la agregación de usage para contar toda la entrada más salida; la campaña posterior usa esa política corregida. El recibo histórico se conserva tal cual y no se usa como comparación de costo entre políticas.

Evidencia durable: cinco filas completed/pass con identidad de tarea/versión/partición/repetición, digest perfil/plan/modelo/evaluador, costo y usage. Las tareas sealed siguen fuera del recorrido ordinario. Esto demuestra baseline de ingeniería mixta, no auto-mejora ni resultado científico.
