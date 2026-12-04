# Host mediante app-boot y Loader — 2026-11-12

Estado: avance local; G1–G4 abiertas. Sin commit, push, GPU, llamadas API ni cambios a los homes, sesiones o pesos del usuario. La configuración de prueba y su modelo fixture no forman parte de los perfiles publicados.

## Fallos reproducidos y corregidos

1. Desde un cwd temporal fuera del repo, las cinco verificaciones de la baseline fuente terminaban en error y R5 detenía la campaña. La invocación del hijo usaba `--import tsx/esm`, que Node resolvía desde el cwd. Se confirmó `ERR_MODULE_NOT_FOUND` para `tsx` fuera del repo. Ahora resuelve el hook a una URL absoluta antes de fork; el worker compilado sigue usando JavaScript sin hook.
2. Tras corregir ese fallo, el control normal rechazó correctamente por R3, pero C4 tampoco promovía. La prueba reprodujo que las opciones declaradas en YAML se perdían al construir la configuración del host. El servicio ahora copia la configuración completa validada; su schema declara los ejecutables Docker/Git y `gateAblation`.
3. Los campos opcionales `gitRoot`, `profilesDirectory` y `campaignId` quedaban como cadenas vacías, impidiendo aplicar los defaults del propietario. Ahora permanecen ausentes. La prueba también ejecuta una campaña con esas tres opciones omitidas y verifica las revisiones bajo `alaira/profiles` del cwd aislado.

Los ejecutables configurados deben ser absolutos; la imagen Docker usa ID SHA-256 inmutable. Las configuraciones inválidas se rechazan antes de despachar llamadas de modelo. El servicio sigue deshabilitado por defecto.

## Recorrido y evidencia

La prueba está en `deepseek-harness/apps/cli/tests/alaira-self-improving.spec.ts`. Un proceso independiente arranca `app-boot.boot` con un `cordis.yml` bajo los fixtures del bundle Web, cuyo manifiesto declara los paquetes utilizados. No sustituye el Loader ni importa plugins con un mapa manual. Solo se sustituye el modelo no determinista; perfil, admisión, Git, evaluación, verificador hijo, gate, SQLite, journal, archivo de revisiones y puntero son reales.

El padre comprueba los archivos y bases SQLite después de salir el hijo. La baseline solicita el prompt original y produce calidad cero; la candidata carga el overlay y produce calidad uno con costo mayor. Se cuentan **11 llamadas / 448 tokens** por campaña: 40 de baseline, 8 de proposer y 400 de candidata.

- Gate normal: rechaza R3, no emite marca y no publica la revisión candidata.
- C4 explícita y C4 con rutas por defecto: emiten marca `gamma-2`, publican la revisión y permiten leer sus bytes archivados desde el puntero activo.
- Rutas relativas de ejecutables Docker/Git: no activan la configuración válida, no llaman al modelo y no crean el ledger de campaña.
- `enabled` omitido: aplica false; `start()` rechaza sin llamadas ni ledger.
- Los bytes de autoría y del fixture de kernel permanecen intactos.

Resultados finales: **6/6 casos en modo fuente** con TSX ESM y **6/6 en modo lib** con Node normal. Además, las suites del host y del verificador pasaron sus **9 casos** durante esta unidad. `tsc -b packages/alaira/self-improving`, bundles de self-improving/task-suite y lint de los cuatro archivos TypeScript afectados aprobados. Tres pares bilingües consistentes, guía de migración conforme y seis documentos sin enlaces inválidos. `git diff --check` terminó con código 0.

Logs finales en `.runtime/goal-loader-source-2026-11-12.log`, `.runtime/goal-loader-built-2026-11-12.log`, `.runtime/goal-loader-lint-2026-11-12.log` y `.runtime/goal-loader-test-lint-2026-11-12.log`, relativos a la raíz del workspace.

Durante la preparación se corrigieron errores de prueba: ternarios YAML sin comillas, el schema opcional de Docker y una aserción que confundía el digest del diff de la marca con el digest del perfil del puntero. Esos errores de preparación no se cuentan como regresiones de producto ni como evidencia de mejora.

## Lo que sigue abierto

Este recorrido prueba el servicio mediante Loader y app/proceso de prueba; no acredita el perfil Web completo, su UI, un modelo real, aislamiento del SO ni el protocolo científico. La aceptación C4 es una ablación que omite criterios, no aceptación de la gate completa. G1–G4 siguen abiertas y no se atribuye mejora científica al fixture.

La inspección confirmó un pendiente de recuperación: `buildVerificationInput` sella el diff, mientras `reconcilePointerWithLedger` recibe un hint de perfil sin comprobar su relación con esa marca. Falta endurecer y probar esa vinculación antes de certificar crash recovery o rollback exactos. También quedan sealed independiente y su presupuesto, superficies no basadas en prompts, registro reconstruible de entradas de modelo, build agregado, UI/exportación y el estudio completo C0–C7. Las restricciones del goal se mantienen.
