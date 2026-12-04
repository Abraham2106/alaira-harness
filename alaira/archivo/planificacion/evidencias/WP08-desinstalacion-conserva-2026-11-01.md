# Desinstalación de local.4 no nombra los modelos — 2026-11-01 12:01

`installer-build/installer.nsi`, sección Uninstall, borra accesos directos, `$INSTDIR\runtime`, `node`, `qvac`, `defaults`, el ejecutable, LEEME, licencias y `Desinstalar.exe`, y luego `RMDir` del directorio de instalación. Elimina las claves `HKCU\Software\DeepSeekHarnessLocal` y la clave de desinstalación. El comentario deja los datos en `LOCALAPPDATA\DeepSeekHarnessLocal`. La sección no menciona `%LOCALAPPDATA%\Alaira\models` ni la carpeta viva.

No se ejecutó el desinstalador. No se abrió el asistente. No se usó el directorio de datos real.

En el navegador, Storage muestra la carpeta `${ALAIRA_ROOT}\.runtime\alaira-smoke-home\models`. No se pulsó Save. La biblioteca siguió con cuatro filas y Downloads en 3. El selector sigue en el Nemotron, con Load y Full access.

8.2 pasa de 70% a 72%. Entrega, (76+72)/2, pasa de 73% a 74%. El ponderado pasa de 89,0% a 89,2%.
