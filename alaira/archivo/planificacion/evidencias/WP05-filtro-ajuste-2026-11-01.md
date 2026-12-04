# WP05 — filtro de ajuste en la ficha de Ornith

Fecha: 2026-11-01, 04:56. Interfaz viva en `http://127.0.0.1:3080/`, ajustes → Local models → Marketplace, ficha `ornith-ai/Ornith-1.5-9B-GGUF`.

Antes del filtro había 6 filas. Cinco decían Insufficient memory (17.1, 5.4, 6.2, 7.0 y 9.1 GiB). La sexta, `mmproj-Ornith-1.5-9B-BF16.gguf`, 879.0 MiB, decía Unknown.

Con «Hide oversized» activo quedó una sola fila: el proyector Unknown. Las cinco Insufficient memory desaparecieron. Al quitar la casilla volvieron las 6. La casilla quedó desmarcada.

No se pulsó Download. La cola siguió en Downloads 3.

5.2 pasa de 92% a 94%. El paquete 5 queda en (90+94+82)/3 = 88,7%, registrado como 89%. El ponderado pasa de 84,7% a 84,9%.
