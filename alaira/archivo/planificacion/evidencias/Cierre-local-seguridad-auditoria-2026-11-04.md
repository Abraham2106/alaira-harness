# Checkpoint — seguridad de evaluaciones y operación de auditoría

Fecha: 4 de noviembre de 2026, Costa Rica. Implementación: commit 775ea3ee73 sobre 879513a9b7, alaira/main. Hooks normales: tres pares de traducción, lint, espacios y guard de vendor aprobados.

- [x] Aceptación manual del usuario: conversaciones y descarga/carga del modelo local funcionan. No sustituye un benchmark nuevo ni una medición de VRAM.
- [x] DeepSeek oficial excluido de validación por decisión del usuario. Adaptador y atribución MIT conservados. RC continúa aplazado y desactivado.
- [x] Auditoría: consulta host-only de capacidad, hash de cabecera y operaciones pendientes de reconciliación. Las concesiones de admisión no se confunden con acciones incompletas. Un resultado unavailable continúa requiriendo revisión; no hay replay automático.
- [x] Exportación JSONL local con creación exclusiva, nombre restringido, flush y checksum. No sobrescribe archivos ni borra registros; no contiene prompts, respuestas o argumentos.
- [x] Solicitudes a modelos observadas por policy: decisión antes del despacho, resultado correlacionado y origen del Agent real. Errores terminales se registran como fallo; flujos sin terminal como unavailable. Fallos de auditoría bloquean solicitudes posteriores. Se revalida la autoridad tras esperar el commit. No cubre middleware que evite este observador ni código host fuera del servicio.
- [x] ACL reales del perfil: carpeta alaira y audit.sqlite/WAL/SHM protegidos para propietario y SYSTEM. Respaldo privado previo en .runtime; evidencia sanitizada Audit-ACL-2026-11-04.json. Esta acción no instala un sandbox para candidatos.
- [x] 50/50 comprobaciones focalizadas de policy, SQLite y Loader: fases, exportación, denegación de efectos, revocación entre commit y despacho. Sin proveedor cloud, GPU ni descargas.
- [x] tsc -b tsconfig.host.json EXIT=0; lint focalizado EXIT=0; bundles audit (8,81 kB) y policy (16,55 kB) EXIT=0; catálogo Cordis regenerado (127 artefactos/3 modificados); tres pares EN/ZH registrados y diff sin espacios inválidos.
- [x] Integración web real con modelo sintético: autenticación 401 sin credencial, tres solicitudes modelo registradas con éxito, lectura real permitida y herramienta sin clase denegada. Sin GPU ni API cloud. El host temporal cerró limpio y su home se eliminó; evidencia Audit-integracion-web-2026-11-04.json.
- [x] App de usuario reiniciada en 127.0.0.1:3080 con los paquetes nuevos, RTX 2050 preservada, modelo descargado y telemetría apagada. PID 6500; evidencia Audit-app-activa-2026-11-04.json.
- [ ] Ejecución de candidatos con aislamiento OS completo: NO acreditada. El backend Windows ACL declara expresamente que no confina lecturas, red ni visibilidad de procesos. No existe proveedor de admisión de evaluación de producción. La ausencia de ese proveedor deniega; las pruebas de autorización con un proveedor sintético no prueban confinamiento OS. No se habilita la ejecución insegura para cerrar una casilla.

## Límite y siguiente paso

La fase A de task-suite verifica artefactos de datos; no ejecuta candidatos. La ejecución requiere un runner aislado de WP2.3/WP2.7 fase B con pruebas independientes de lectura/escritura/red/procesos. La seguridad restrictiva actual es verificable; el aislamiento de candidatos sigue pendiente y G1 original permanece abierta. Las olas 2–4 no se consideran completadas.

El registro no rota ni se vacía automáticamente: al alcanzar maxRecords deniega nuevas operaciones privilegiadas. El host puede exportar y verificar una copia, revisar espacio y aumentar deliberadamente el límite de configuración sin descartar la cadena. La protección frente a un administrador que sustituya toda la base no está garantizada.
