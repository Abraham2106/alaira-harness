# Puerto de Ollama ocupado por otro proceso — 1 nov 2026, 04:08

El listener inicial era un Ollama cuyo padre era el harness. Se detuvo con el stop de la aplicación, no con un cierre ajeno.

En el puerto 11434 quedó un proceso que no era hijo del harness y que respondía `/api/version`. `POST /engine/start` devolvió `ownedProcess: false` y `alreadyRunning: true`. Ese proceso siguió vivo.

Al cerrarlo, un start nuevo devolvió `ownedProcess: true` y `alreadyRunning: false`. El padre del listener volvió a ser el harness. En el panel se leía Ollama Available, 0.40.11. No se pulsó Stop.

Sigue fuera la instalación oficial pedida por el usuario.
