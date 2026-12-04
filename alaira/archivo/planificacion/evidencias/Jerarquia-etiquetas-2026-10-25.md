# Jerarquía de modelos locales y etiquetas — 25 de octubre de 2026

Propuesta HTML aprobada por el usuario e implementada en el módulo existente `ui-settings-models`, preservando primitivas y tokens Alaira. UI/UX Pro Max se usó para jerarquía, acción principal, estados y divulgación progresiva; sus sugerencias genéricas de fuentes/paleta no reemplazaron la identidad del producto.

- Título visible y modelo seleccionado como primer contenido en Motores. La selección por chat se consulta mediante el recurso `alaira-chat` existente; sin chat se distingue el modelo predeterminado.
- Estado cargado/en reposo/cargando/descargando/error consultado al motor. No se usa la selección global como evidencia de residencia del chat. Mientras se consulta, se muestra comprobación y las acciones de carga permanecen bloqueadas.
- Acción principal Load/reintentar o Usar en chat si ya está cargado; Usar cierra Ajustes y conserva el chat. Unload mantiene el endpoint real por chat. Cambiar modelo conduce a Biblioteca.
- Etiquetas reutilizan el componente `Tag`: motor, formato, cuantización, origen local/descargado, partes y estado. La cuantización se toma del perfil cuando existe, o del nombre como etiqueta nominal; no se inventa un número exacto de bits efectivos.
- Motores en filas con estado, versión/dispositivo cuando están informados y acciones existentes; se eliminaron etiquetas redundantes de capacidades.
- Memoria/comportamiento, almacenamiento y equipo plegados bajo los motores. Las descargas completadas quedan en una sección plegable; las activas se muestran abiertas.
- Sin nuevas dependencias, migraciones de datos ni cambios al backend de inferencia. No se altera la GPU, el acceso local ni la privacidad.

Compilación de tipos del paquete, bundle y frontend Vite 6.4.4 aprobados. No se ejecutaron tests nuevos por instrucción vigente del usuario. No se afirma inspección visual automatizada. El servidor local se actualiza con estos artefactos; el instalador local.3 previo no contiene estos cambios ni la ampliación posterior de pesos locales.
