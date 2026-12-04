# WP2.1 / WP2.3 — Unload disponible en error, 2026-11-07

Estado: control funcional implementado; WP2.1/WP2.3/G2 siguen abiertos.

## Problema y cambio

La reserva durable puede mantener cuarentena después de un cierre no confirmado. Los controles solo mostraban Unload en ready/sleeping, dejando inaccesible el reintento desde un estado error.

LocalChatControls ahora ofrece una acción Unload secundaria para un modelo local soportado en error. LocalEnginePanel conserva la misma acción en su sección de motores. Ambas usan el controlador/host action existente y el sessionId actual; no añaden estado optimista, no eliminan el diagnóstico ni habilitan enviar mensajes. Mientras la mutación está activa, la acción queda deshabilitada. Las rutas no soportadas no muestran limpieza.

Se reutilizan Button, icono Stop, copia localizada y estilos existentes. Cambio de producción: dos líneas añadidas en el control compacto y una condición en el panel. Sin nueva API, CSS, dependencias o reescritura de lifecycle.

## Verificación

- Suite local-chat.client.spec.tsx: 10/10 aprobados con controlador real y DOM jsdom. Nuevo caso: error -> Unload -> request session-scoped -> botón deshabilitado durante espera -> observación unloaded -> enviar sigue bloqueado. El cliente no trata una respuesta de la acción como estado ready.
- Tras añadir el negativo de ruta no soportada, repetición focalizada: 2 aprobados y 8 omitidos. Se solapa con el grupo anterior; no se suma como doce casos únicos.
- Tipos del proyecto ui-settings-models y referencias: EXIT=0. Lint staged aprobado. Pares de README registrados.
- Escaneo local de estados: 41 archivos, términos encontrados para los ocho estados; es una heurística textual, no evidencia de accesibilidad o comportamiento.
- Bundles aprobados: Node 1,05 kB y browser 355,43 kB (mapa 545,45 kB), EXIT=0. El filtro inicial compiló solo el entry Node; el filtro explícito /client compiló el artefacto navegador.
- Hooks normales aprobados, commit `115128581d`, sin push; worktree limpio.

## Skills y privacidad

Se consultaron modern-web-guidance y webapp-ui-skill. Consulta pública: accessible error recovery actions in a React status toolbar; guía recuperada: accessibility. No se envió código, URL interna, screenshot, cookie o contenido del proyecto. El CLI avisó que el archivo local de la skill tiene una versión anterior; no se modificó la instalación global.

Ran: pruebas de comportamiento, tipos, lint, pares y escaneo local heurístico.
Skipped: visual_smoke_test de la skill solo hace fetch y no proporciona browser driver; no demuestra la vista autenticada. No se tomó captura 1280x800/390x844 ni se alteró la sesión del usuario para inducir un error. La revisión visual queda pendiente para G2, sin atribuirla a jsdom. React Doctor no se reintentó: existía rechazo automático previo por riesgo de transferencia de código privado; se usaron verificaciones locales.

## Límites y continuación

El botón permite solicitar limpieza; el Host conserva autoridad y puede seguir rechazando liberación sin prueba de rango vacío. No implementa reconciliación de un startup sin handle o de dueño caído, ni una reserva para los otros motores. La instancia visible del usuario no se reinició. Falta verificación visual real del estado de error antes de cerrar la puerta de UI.

## Reversión

Revertir las dos condiciones de render, el caso funcional y su documentación; la reserva persistente y los checks del Host permanecen intactos. No hay cambios de datos o formatos.
