# Accesos directos de la instalación — 2026-11-01 12:19

`installer-build/installer.nsi`, sección Aplicacion, crea tres accesos directos:

- `$SMPROGRAMS\Alaira Harness\Alaira Harness.lnk`
- `$SMPROGRAMS\Alaira Harness\Desinstalar.lnk`
- `$DESKTOP\Alaira Harness.lnk`

Antes de instalar o actualizar, si el mutex `Local\DeepSeekHarnessLocal.App` está tomado, el script se detiene y pide cerrar la app desde la bandeja. No se ejecutó el instalador.

8.2 pasa de 72% a 74%. Entrega, (76+74)/2, pasa de 74% a 75%. El ponderado pasa de 89,3% a 89,4%.

En el navegador, llama.cpp seguía en Model unloaded, b11870, RTX 2050. El estado del motor trae `device: Vulkan1` y `backend: auto`; la tarjeta no muestra ese id. No sube motores. Las tres barras de descarga tenían value igual a max. 4.2 sigue en 99%. QVAC pasó por Loading y volvió a Available, 4 models. No se pulsó Stop ni el enlace de instalación. El selector sigue en el Nemotron, con Load y Full access.
