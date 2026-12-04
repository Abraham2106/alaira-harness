# WP02, WP04 y WP07 — terracota, nombres y activación incompleta

Fecha: 2026-11-01, 04:26. Navegador del IDE en tema oscuro, `http://127.0.0.1:3080/`.

El fondo medido fue rgb(25, 25, 25) y el texto rgb(250, 250, 247). La pestaña Chat seleccionada fue rgb(231, 163, 130). El botón Enviar fue rgb(212, 162, 127). `onboarding.css` sigue declarando `#3964fe`.

`modelFilename` rechazó `../secrets.gguf`, `nested/../../weights.gguf`, `C:\outside.gguf` y `notes.txt` con `Invalid GGUF filename`. `repoId('../org/model')` devolvió `Invalid model repository`. `http://127.0.0.1/weights.gguf` devolvió `Unexpected catalogue host`. Una URL `https://huggingface.co/...` sí se aceptó.

En un registro temporal, `completeUse` sobre una descarga `queued` con destino de chat no invocó la activación. La fila siguió en `queued`.
