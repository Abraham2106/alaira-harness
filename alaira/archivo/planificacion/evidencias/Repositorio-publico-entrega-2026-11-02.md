# Entrega: preparación del repositorio público

Alcance completado: puntos 1 a 6 del objetivo de preparación. No se publica ni se genera un instalador. Los cambios permanecen sin commit y los datos privados se conservan fuera de la raíz Git o en directorios ignorados.

## Resultado por requisito

| Punto | Resultado | Archivos y evidencia |
| --- | --- | --- |
| 1. Organización | Conservadas las carpetas upstream; incorporadas únicamente fuentes del instalador, documentación y valores iniciales públicos | `deepseek-harness/scripts/packaging/windows/`, `docs/alaira/`, README |
| 2. Privacidad | Homes, sesiones, modelos, logs, planificación privada y payloads no se incorporan a la publicación. Eliminado el UUID real del fixture; no se borraron originales | `.gitignore`; revisión de 16.429 archivos candidatos, 134.174.793 bytes, sin coincidencias personales/clave privada por los patrones documentados; delta final de 190 archivos revisado aparte |
| 3. Configuración general | Dispositivo automático, ninguna selección de modelo, permisos de workspace con aprobación; telemetría y envíos apagados; sin pantalla de cuenta en el perfil local | `scripts/packaging/windows/defaults/cordis.patch.yml`; arranque independiente con cero modelos y selección nula |
| 4. Identidad | Alaira en menús de escritorio, título y manifiesto web, iconos Windows/macOS/bandeja y favicons; conservados licencia MIT y nombres internos | Recursos en `apps/desktop/resources/`, `apps/web/public/`, locales del cliente y escritorio; LICENSE y THIRD_PARTY_NOTICES sin modificar |
| 5. Upstream | Historial completo descargado, sin integrar nuevas versiones. Remoto original como upstream, push bloqueado y sin inventar origin | `UPSTREAM.md`; Git no es shallow, HEAD conserva 22.401 commits; cero commits exclusivos locales respecto de upstream |
| 6. Desarrollo y empaquetado | README/contribución bilingües, configuración documentada, scripts sin dependencia de homes o rutas personales | `README*`, `CONTRIBUTING*`, `docs/alaira/development*`, `publication*`, `scripts/packaging/windows/README*` |

## Verificación realizada

- `pnpm run build:artifacts`: siete etapas aprobadas (addon nativo, compilador host, bundle host, bundle desktop, compilador cliente, bundle cliente y web). Duración registrada: 281,82 s.
- `pnpm run build:check`: compilación agregada de host y cliente aprobada tras actualizar las referencias del fixture al acceso genérico por variantes. Duración final: 92,31 s. No se ejecutaron los tests: compilar sus tipos forma parte del chequeo agregado.
- Lanzador C# compilado con icono Alaira en un artefacto de comprobación ignorado. No se ejecutó NSIS ni se creó un nuevo instalador.
- Sintaxis Node, PowerShell y YAML de workflows validada. Corregida una condición duplicada en la política de issues antes de cerrar la revisión.
- `pnpm install --lockfile-only --frozen-lockfile --ignore-scripts --offline`: aprobado para los 369 proyectos del workspace; lockfile coherente con los manifiestos, sin descargar dependencias ni ejecutar scripts. Advertencias únicamente por paquetes nativos de otras plataformas.
- Seis pares de documentos comprobados y once documentos públicos con enlaces resueltos; la revisión del par de marca también pasó. No se afirma un doc-sync global.
- CLI fuente iniciado con un home nuevo y el patch público, sin QVAC_SDK_PATH ni el permiso privado heredado. HTTP autenticado devolvió título Alaira y boot, API de modelos con tres motores, biblioteca vacía, selección nula y ausencia del cliente de cuenta. Esto comprueba arranque/configuración; no es una prueba de inferencia.
- Los servidores temporales se cerraron; la aplicación habitual y los datos existentes no se modificaron.

## Alcance de privacidad

La revisión abarca archivos versionados y nuevos no ignorados. Se buscaron rutas personales, UUID real, referencias al home privado y claves privadas; se revisaron los candidatos de patrones de credenciales, que eran nombres de tareas heredadas, no claves. Los PNG de Alaira contienen chunks de imagen, color y densidad; no contienen chunks de texto o EXIF. No hay archivos candidatos de más de 10 MiB. La revisión incremental final registra hashes de archivos modificados/nuevos en un informe local ignorado.

El historial descargado corresponde al upstream público; no hay commits privados de Alaira dentro de él. No se presenta esto como una certificación de todos los blobs históricos del proyecto original ni como garantía de un detector universal de información personal. No se imprimieron enlaces de autenticación ni credenciales en la entrega.

Informes locales, fuera de Git: `.runtime/repository-public-privacy.json`, `repository-public-final-delta.json`, `repository-public-startup.json`, `repository-public-build.log` y `repository-public-build-check.log`. Los registros del home de comprobación pueden contener el enlace privado de ese perfil y permanecen ignorados.

## Mantenimiento y acciones posteriores

Los workflows de publicación heredados están bloqueados para repositorios distintos del original; la publicación Python de GitLab requiere una habilitación explícita adicional. Las políticas de issues específicas de upstream también están limitadas al original. Los runners de CI heredados se deben adaptar al crear el repositorio remoto; no se promete un CI alojado ya operativo.

Se conserva la atribución original y el nombre real de proveedores cloud opcionales. Esto no convierte DeepSeek en marca de la aplicación ni exige cuenta para modelos locales. La inversión completa de dependencias de motores sigue siendo una propuesta separada, no una garantía de compatibilidad automática.

El instalador nuevo, una instalación limpia de ese instalador, la publicación de releases, la configuración del futuro origin y los commits/push quedan fuera de esta entrega. Los scripts de empaquetado se revisaron y el lanzador compiló, pero no se afirma que un nuevo paquete haya sido construido. Para construirlo, se requieren las entradas explícitas documentadas de Node, QVAC y NSIS; no se toma configuración de la instalación de desarrollo.

Los scripts públicos calculan la versión del cierre desde el manifiesto raíz y el informe del payload desde el Node empaquetado y la revisión Git real; no atribuyen futuras construcciones a versiones o commits fijados de esta máquina.
