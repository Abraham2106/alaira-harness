# WP05 y WP08 — ficha, ajuste desconocido y tráfico de búsqueda

Fecha: 2026-11-01, 04:22. Navegador del IDE, `http://127.0.0.1:3080/`.

`Qwen/Qwen2.5-0.5B-Instruct-GGUF` mostró licencia apache-2.0, revisión `9217f5db79a29953eb74d5343926648285ec7e67`, publicador Qwen, autor original Qwen, anfitrión huggingface y modelo base `Qwen/Qwen2.5-0.5B-Instruct`. Las herramientas quedaron en desconocido hasta que el motor inspeccione el modelo instalado. Las nueve filas decían «sin evaluación disponible» y Unknown, con estimaciones de 1,5 a 2,4 GiB. «Hide oversized» dejó las nueve. No se pulsó Download. La cola siguió en 3.

La búsqueda `alaira-traffic-0419` produjo un GET `/api/alaira/local-models/catalog?q=alaira-traffic-0419`, sin cuerpo. Esa petición no contenía el texto del chat, que seguía visible. El resultado fue `No models found.`
