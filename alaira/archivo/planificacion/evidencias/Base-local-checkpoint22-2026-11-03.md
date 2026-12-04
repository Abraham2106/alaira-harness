# Checkpoint 22 — revisión conectada y exportación HTTP

## Implementación

- Exportación por GET `/api/alaira/local-models/profiles/export?id=...`, con las comprobaciones existentes de autenticación/propietario, JSON `no-store` y `Content-Disposition: attachment`. Solo devuelve `profiles.get(id)`, no el registro privado ni bindings. Nombre de archivo derivado de la identidad ya validada.
- El enlace del panel usa esa ruta del mismo origen en lugar de incrustar JSON en un data URL. Es un enlace HTML de descarga, sin nueva dependencia ni carga de modelos. Referencias de plataforma: [MDN Content-Disposition](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Disposition), [HTML Standard: downloading resources](https://html.spec.whatwg.org/multipage/links.html#downloading-resources).
- La métrica de carga se llama Model load time y, para LM Studio, SDK load & confirmation. Se evita presentar la medición SDK del checkpoint21 como tiempo interno nativo. Traducciones inglesa y china actualizadas.

## Evidencia funcional

`Profile-export-http-2026-11-03.json`: propietario200; JSON1204bytes coincide exactamente con el perfil guardado; attachment con nombre validado; no-store; búsqueda de campos privados/rutas sin coincidencias; petición sin autenticación401; perfil desconocido400. La búsqueda no constituye una auditoría general del repositorio. El parser de perfiles sigue siendo el límite de datos exportables.

La revisión se hizo en la instancia aislada3082 con el acceso normal del launcher. Se observaron mediante accesibilidad y capturas reales:

- Modelo descargado y descargado de memoria, botón Load, identificación llama.cpp b11870 y NVIDIA GeForce RTX2050.
- Preferencias de carga automática desactivadas y un residente por defecto.
- Al abrir un chat existente sin precarga, editor y envío deshabilitados con instrucción para Load.
- Configuración prevista16384/Q8 separada de contexto configurado65536 y Applied: Model unloaded. No se afirmó aplicación de la configuración con el modelo ausente.
- Tres perfiles guardados (llama.cpp, Ollama y Ornith), controles Restore/Export/Import y parámetros de carga/generación separados.
- Métricas con valores no disponibles como raya, RAM de sistema/Host y VRAM de toda la RTX2050; muestras520–596MiB sin Load solicitado. No es una nueva medición de inferencia.
- Después del cambio, etiqueta Model load time y enlace HTTP del perfil visibles en el panel.

El antiguo intento de download-event agotó la espera. La posterior operación downloadMedia de la herramienta tardó excesivamente y terminó sin localizar el enlace; NO acredita guardado del archivo por el navegador. No repetir estas operaciones como si fueran una comprobación rápida. La respuesta HTTP está validada por separado. No se atribuye el fallo de automatización exclusivamente al data URL ni se afirma un clic de descarga satisfactorio.

## Compilación posterior a todos los cambios de código

Sesión67260 recuperada: exit0. Logs privados foundation-integrated-artifacts.log/check.log:

- Artifacts7/7,0fallos/omitidos;328,65s;327artefactos.
- Check2/2,0fallos/omitidos;116,33s.

Tipos y bundles host/UI individuales también aprobados. No se ejecutaron suites. Modern-web-guidance en modo offline no encontró paquete en caché; se consultaron documentación primaria y la guía local ya disponible. No se reintentó el escáner externo React rechazado anteriormente.

El build global actualizó bundles mientras la pestaña estaba abierta; después se observó UI vacía y errores de Connection/HMR. Tras recargar al terminar el build, AX y captura confirmaron el chat recuperado, respuesta histórica visible, botón Load y editor/envío deshabilitados. Pestaña3 conservada para relevo. No tratar como validación de actualizaciones en caliente.

## Pendientes

Captura/restauración de perfiles QVAC/LM con garantías verificables y backend LM Studio real para inferencia/GPU. La revisión visual conectada de los paneles principales sí se realizó, con el límite de descarga descrito. No hay evidencia suficiente para marcar todo AH-FOUNDATION-001 completo.
