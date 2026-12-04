# WP07 — Read Only no se amplía al cambiar de modelo

Fecha: 2026-11-01, 06:29. Sesión Hola, navegador en `http://127.0.0.1:3080/`.

Antes: acceso Full access, selector en el Nemotron de llama.cpp, botón Load.

1. Se eligió stories260K-f32.gguf de llama.cpp y se pulsó Load. El botón pasó a Unload y el acceso se pudo editar.
2. El acceso se puso en Read Only. La etiqueta quedó `Access mode, current: Read Only`.
3. Se eligió el Nemotron de llama.cpp. La etiqueta siguió en Read Only. No volvió a Full access.
4. Como stories ya estaba residente, el cambio inició la carga del Nemotron. Se canceló con la descarga del chat. El estado devuelto fue unloaded y el botón volvió a Load.
5. Se restauró Full access con la confirmación, se descargó stories y se volvió a seleccionar el Nemotron sin un modelo residente. Quedó: Full access, selector Nemotron, botón Load.

7.2 pasa de 86% a 88%. El paquete 7 pasa de 90% a 91%. El ponderado pasa de 86,2% a 86,3%.
