# DeepSeek Harness local

Version base del codigo fuente: `0.2.2-rc.3`, del repositorio oficial https://github.com/deepseek-ai/deepseek-harness, commit upstream `39163dd30f703a79079e2d2446545cff3c453738`, integrado en `68bc52d39c` conservando Alaira. El instalador EXE mencionado abajo corresponde a la version anterior y no se ha regenerado en esta actualizacion.

## Abrir y detener

### Instalador Windows

El usuario autorizó generar el EXE el 2026-10-24. La entrega se guarda en `dist/Alaira-Harness-0.2.1-rc.3-local.2-Setup.exe` e incluye Node y QVAC para Windows x64. Es un lanzador de la interfaz web local con icono de bandeja; usa Chrome como ventana de aplicación cuando está disponible y el navegador predeterminado en otro caso. No requiere cuenta para modelos locales ni incluye pesos de modelos. El EXE no está firmado.

La instalación por usuario conserva configuración y sesiones en `%LOCALAPPDATA%\DeepSeekHarnessLocal` y los modelos en `%LOCALAPPDATA%\Alaira\models`. Para desinstalar esta versión usa **Desinstalar Alaira Harness** desde Windows; esos datos se conservan. Las instrucciones siguientes corresponden a la ejecución desde este repositorio.

1. Haz doble clic en **Iniciar Harness.cmd**. Se abre la interfaz en el navegador.
2. Si no se abre, copia la direccion completa que imprime el servidor: incluye un token local de acceso. Tras la primera apertura, el navegador guarda su cookie y puede abrir http://127.0.0.1:3080 directamente. No compartas el enlace con token.
3. La primera apertura crea un espacio de trabajo predeterminado dentro de `workspace`. Tambien puedes agregar esa carpeta desde el selector.
4. Para detener el servidor, presiona **Ctrl+C** en la ventana de inicio y cierra esa ventana.

No hay claves API ni cuentas conectadas. Settings > Local models reúne Motores, Biblioteca y Marketplace. Los modelos locales no requieren cuenta; los proveedores cloud se configuran por separado en Models. La disponibilidad de cada motor se comprueba en la computadora.

Para Nemotron 3.5 Bolt E4B abre **Settings > Local models > Marketplace**, elige el acceso **Nemotron 3.5 Bolt E4B** y descarga el GGUF Q4_K_M. Después pulsa **Use in chat**: Alaira instala llama.cpp automáticamente cuando falta, verifica el runtime, carga los pesos y guarda la selección tras comprobar una respuesta. Si el archivo ya está en Biblioteca, el botón reutiliza su copia verificada. La preparación inicial puede tardar varios minutos en equipos de poca memoria. La configuración usa un contexto de 16.384 tokens para alojar las instrucciones y herramientas de Harness, una solicitud a la vez y ajuste automático de GPU. Estas funciones están en la versión compilada del repositorio; el EXE anterior no se regeneró.

## Desarrollo local con Vite

Haz doble clic en **Iniciar desarrollo.cmd** para iniciar el modo oficial `pnpm run dev:web`, limitado a `127.0.0.1:3081`. Usa una configuracion independiente en `.dsh-home-dev` con los mismos permisos y la telemetria desactivada. La primera preparacion de los observadores puede tardar varios minutos. Detenlo con Ctrl+C en su ventana.

El repositorio impide servir Harness con `vite` a solas: necesita su backend para generar `window.__DSH_BOOT__`. Este modo usa `vite build --watch`, los observadores de TypeScript y de plugins, y el servidor `dsh web` para la interfaz completa. No hay otro puerto de Vite expuesto ni inicio automatico.

MCP: dependencias actualizadas; ninguna conexion configurada. Falta que indiques el servidor que quieres conectar, su origen y los permisos necesarios.

## Configuracion

- Node.js `24.22.1` portable y pnpm `11.28.5` locales en `.runtime`. No se modifica el PATH global.
- Interfaz vinculada solo a `127.0.0.1:3080`, sin reglas de firewall ni inicio automatico.
- Datos y configuracion propios en `.dsh-home`; el modo de desarrollo usa `.dsh-home-dev`.
- Por autorizacion explicita del usuario: `danger-full-access` y politica `never`. Las operaciones normales de las herramientas se ejecutan sin confinamiento de archivos ni solicitudes de ampliacion de permisos, con los permisos del usuario de Windows. `never` rechaza cualquier solicitud residual de aprobacion; no equivale a conceder permisos administrativos.
- Subida de registros de sesiones y telemetria opcional desactivadas mediante `.dsh-home/cordis.patch.yml` y variables del lanzador.
- El lanzador excluye las variables heredadas que contienen nombres de claves API, tokens de autenticacion/acceso, secretos, contrasenas o credenciales. No cambia las variables globales de Windows.
- No se agregan proveedores externos, plugins comunitarios, cuentas ni claves.

DeepSeek Harness sigue siendo experimental y no tiene auditoria de seguridad. Esta configuracion de acceso completo puede modificar archivos fuera del workspace. No se cambian UAC, firewall, permisos administrativos ni el inicio automatico de Windows. La eleccion final del usuario fue acceso completo con telemetria desactivada.

## Desinstalar

Deten el servidor, conserva los archivos de `workspace` que necesites y elimina esta carpeta de instalacion. No hay servicio ni tarea programada que quitar. La cache y los datos de esta instalacion estan dentro de ella.

## Mantenimiento

La version queda fijada y no se actualiza automaticamente. Revisar una nueva version y su aviso SAFETY.md antes de actualizar.

