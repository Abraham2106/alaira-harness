# API local 401 sin cookie — 2026-11-01 14:36

GET `/api/alaira/local-models` con `credentials: 'omit'` respondió HTTP 401. La misma ruta con `credentials: 'same-origin'` respondió 200.

La API del host exige la sesión del navegador local. No pide una cuenta Alaira en la nube para leer biblioteca y motores. En General, Current version sigue en `0.2.1-rc.3` y el interruptor de Upload Session Log sigue presentado apagado; no se pulsó.

1.2 pasa de 42% a 44%. La preparación, (67+44)/2, pasa de 55% a 56%. El ponderado pasa de 90,6% a 90,7%.

Hola sigue con stories260K-f32.gguf, Load y Full access. `dshDesktop` sigue ausente.
