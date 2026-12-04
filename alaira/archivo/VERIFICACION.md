# Verificacion de la instalacion

Fecha: 23 de octubre de 2026.

Origen: repositorio oficial `deepseek-ai/deepseek-harness`, etiqueta `dsh-v0.2.1-rc.3`, commit `1f81c047fc48fa190a683e469daa699857e9afe8`. Se aplicaron correcciones locales de versiones y se regenero el lockfile; los seis archivos modificados son `package.json`, `apps/web/package.json`, `apps/desktop/package.json`, `website/package.json`, `pnpm-workspace.yaml` y `pnpm-lock.yaml`.

Runtime local: Node.js `24.22.1`, pnpm `11.28.5`. SHA-256 del ZIP de Node comprobado contra `nodejs.org`: `d2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5`.

## Auditoria de dependencias

Tras las correcciones, `pnpm audit --prod --json` devuelve cero avisos conocidos en todas las severidades. El informe esta en `.runtime/audit.json`. La auditoria completa, que incluye desarrollo, esta en `.runtime/audit-all.json`: cinco avisos pendientes, tres altos, uno moderado y uno bajo; ninguno critico. La clasificacion de npm no demuestra por si sola que el codigo empaquetado para el navegador carezca de vulnerabilidades: este monorepositorio tambien construye dependencias declaradas de desarrollo para la interfaz.

Versiones corregidas fijadas localmente: MCP SDK 1.32.0; MCP client/server/core 2.3.0; Vite 6.4.4 y 8.2.4; Vitest y coverage-v8 4.1.12; DOMPurify 3.4.17; http-cache-semantics 4.3.0; hono 4.13.11; fflate 0.8.3; ip-address 10.7.4; follow-redirects 1.16.1. No aparecen avisos de MCP, Vite ni DOMPurify en la auditoria final. `pnpm peers check` no encuentra conflictos.

Avisos pendientes:

- `extract-zip`: dos avisos altos de escritura a traves de enlaces en ZIP, sin version corregida declarada. Se usa en utilidades de empaquetado de Desktop; no se habilita ese flujo. https://github.com/advisories/GHSA-jmr9-qjv8-65gv y https://github.com/advisories/GHSA-7pqw-9j4j-h8q3.
- `node-forge`: un aviso alto de verificacion RSA, sin version corregida declarada. Llega mediante `selfsigned`, dependencia de prueba del servidor; el lanzamiento local usa HTTP en loopback, sin generar certificados. https://github.com/advisories/GHSA-86w9-cpqp-85rv.
- `uuid`: aviso moderado en variantes v3/v5/v6 cuando se proporciona un buffer; llega por las previsualizaciones de hojas y Excel. No se ha afirmado que todos sus usos sean inalcanzables. https://github.com/advisories/GHSA-w5hq-g745-h8pq.
- `katex`: aviso bajo sobre restricciones de confianza si ya existe contaminacion de prototipos; llega por renderizado matematico y Mermaid. https://github.com/advisories/GHSA-238p-pmpm-9mq7.

Estos avisos permanecen en las dependencias instaladas. No se garantiza seguridad completa. Informes anteriores a las correcciones: `.runtime/audit-before-all.json`.

## Permisos y privacidad elegidos

El usuario autorizo expresamente acceso completo y eligio mantener desactivados los envios de telemetria. Ambos perfiles fijan `danger-full-access`, politica `never`, registros de DeepSeek desactivados y OTel desactivado. Esto usa los permisos existentes del usuario de Windows; no concede privilegios de administrador ni cambia el firewall. No se conecta ningun modelo o servidor MCP sin sus datos de configuracion.

## Estado de las comprobaciones

- Descarga de Node: checksum verificado.
- Dependencias: instalacion completa; politicas de cadena de suministro de pnpm superadas.
- Lanzador PowerShell: sintaxis validada.
- Auditoria final: produccion sin avisos; desarrollo con los cinco avisos anteriores, sin avisos MCP/Vite ni criticos.
- Compatibilidad de peers: sin conflictos.
- Pruebas de regresion de MCP y del servidor: 10 archivos y 144 pruebas superadas con Vitest 4.1.12. El primer intento fue bloqueado por el sandbox de Codex al renombrar temporales (EPERM); el mismo comando sin cambios paso fuera de ese sandbox. Registro: `.runtime/regression.log`.
- CLI compilada: `--version` devuelve `0.2.1-rc.3`.
- Configuracion compuesta del perfil Web: `danger-full-access`, politica `never`, registros DeepSeek desactivados y exportadores de telemetria desactivados. Registro: `.runtime/effective-config.yml`.
- Compilación y arranque Web base: completados. La actualización ALAIRA tiene evidencia separada en `planificacion/evidencias/`; los resultados de auditoría anteriores corresponden al 23 de octubre y no sustituyen una auditoría nueva.

No se declara una prueba de aislamiento porque el usuario ha elegido acceso completo sin confinamiento. La telemetria se verifica en la configuracion compuesta; no se envia contenido de prueba a DeepSeek.
