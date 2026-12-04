# Preparación del repositorio público — checkpoint 1

Estado histórico de inicio. La preparación de los seis puntos se cerró después en [la entrega final](Repositorio-publico-entrega-2026-11-02.md), con historial completo, compilación y tipos aprobados y arranque independiente comprobado.

## Cambios aplicados

- Conservada la raíz Git en `deepseek-harness`; los datos de ejecución y documentación privada de la carpeta padre permanecen intactos.
- Incorporadas fuentes de empaquetado en `scripts/packaging/windows`: lanzador, NSIS, cierre de dependencias, staging y restauración de enlaces. Se conserva el empaquetado anterior fuera de Git sin modificarlo.
- Nuevo setup del payload con entradas explícitas para Node y dependencias QVAC, licencias tomadas del repositorio y sin copiar configuración o runtimes de un home privado. llama.cpp se instala desde la aplicación; no se incluyen pesos.
- Valores iniciales públicos: permisos de workspace con aprobación, dispositivo automático, carga explícita, telemetría y sesiones desactivadas. No se cambian las preferencias de la instalación existente.
- Ampliado `.gitignore` para datos locales, pesos, credenciales y salidas de empaquetado.
- Sustituido el UUID real de GPU en un fixture por uno sintético, manteniendo el nombre comercial como ejemplo de hardware.
- README y CONTRIBUTING de Alaira en inglés y chino; nuevas guías de desarrollo, publicación, mantenimiento upstream y empaquetado.
- Remoto oficial renombrado de `origin` a `upstream`, fetch configurado para ramas y push desactivado. No se crea un destino Alaira inventado; no hay publicación ni envío.

## Comprobaciones realizadas

- `node --check` pasó para prepare-manifest.mjs, setup-payload.mjs y stage-payload.mjs.
- El parser de PowerShell aceptó build.ps1 y restore-links.ps1.
- `git diff --check` pasó para gitignore y los cuatro documentos de portada/contribución.
- Búsqueda de la ruta personal, UUID real de la GPU y nombre del home privado: sin coincidencias en archivos candidatos no ignorados ni en el HEAD disponible.
- Búsqueda orientativa de credenciales: dos archivos candidatos heredados, pendientes de cerrar con revisión contextual; no se imprimieron valores como parte del informe.
- Git confirma historial shallow, con un único commit heredado accesible. No se auditaron ancestros que no están descargados.
- Regenerados registros de traducción de README y CONTRIBUTING. La comprobación localizada detectó enlaces de idioma incorrecto hacia guías nuevas y existentes; pendiente corregir enlaces y completar las versiones de idioma exigidas.

## Pendiente para completar el objetivo

1. Corregir el emparejamiento de documentación y comprobar enlaces.
2. Completar revisión de marca visible (Electron conserva textos DeepSeek; algunos componentes de incorporación también) y del arranque local sin cuenta.
3. Completar revisión de privacidad contextual, archivos binarios pertinentes, metadatos y alcance histórico disponible, sin afirmar una auditoría de historia no descargada.
4. Revisar automatizaciones de publicación heredadas y fuentes de configuración que afecten la distribución pública.
5. Compilar los cambios pertinentes y comprobar las instrucciones desde un entorno independiente de los homes privados, sin suites de tests y sin generar instalador.
6. Revisar el contenido candidato final y emitir informe de los seis puntos.

El objetivo sigue activo. No se ejecutaron suites de tests, no se construyó un EXE, no se subió nada y no se borraron datos personales. El nuevo empaquetado todavía no se presenta como validado en una construcción limpia.

## Actualización del checkpoint

Se completaron las versiones chinas de las guías nuevas, se corrigieron los enlaces por idioma y se regeneraron los registros de emparejamiento. La comprobación localizada de los cinco pares de documentos pasa. `git diff --check` también pasa; advierte únicamente sobre normalización de finales de línea de cambios previos.

Los dos candidatos del patrón de credenciales son falsos positivos: el patrón `sk-` aparecía dentro de títulos largos de tareas (`task-...`) en metadatos de documentación y nombres de casos de un fixture heredado. No se encontraron claves privadas por esos patrones. Esta comprobación no reemplaza la auditoría contextual restante ni amplía el historial disponible.
