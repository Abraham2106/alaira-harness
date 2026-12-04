# Revisión de iconos — 2026-10-24

## Entrada y evidencia

Solicitud: continuar trabajando y opinar sobre los iconos nuevos. Evidencia: navegador local en `127.0.0.1:3080`, capturas reales antes y después, código y pruebas. Captura final: [iconos-2026-10-24.png](iconos-2026-10-24.png).

## Hallazgos

| Prioridad | Observación | Efecto | Corrección |
| --- | --- | --- | --- |
| P2 | Local models usaba el engranaje de General | Dos destinos distintos comparten señal visual | Monitor existente de ui-primitives, 16 px y peso Medium |
| P2 | Los motores usaban una base de datos | Confunde motor de ejecución con almacenamiento de modelos | Medidor existente para los motores; base de datos conservada para el modelo seleccionado |
| P3 | Computer & storage usaba un engranaje genérico | Referencia poco concreta al equipo | Monitor de la misma familia, peso Regular |

Mi valoración: los iconos de línea mantienen la densidad y el lenguaje de Harness. La mejora necesaria era semántica. Se conservaron textos, tamaños de controles, layout, tipografías y tokens ALAIRA; no se agregó otra biblioteca de iconos ni se coloreó cada icono como una acción principal. Los SVG siguen siendo decorativos junto a sus etiquetas.

## Continuación funcional

La instancia abierta era el perfil de prueba persistente en `.runtime/alaira-smoke-home`. Se reinició su servidor con los mismos datos tras recompilar. Se agregó una entrada estándar redirigida en `Start-Alaira-Smoke.ps1`, equivalente al requisito corregido en el lanzador C#: el worker nativo de QVAC necesita un handle heredable válido al arrancar sin consola. La comprobación posterior en UI muestra QVAC Available y dos modelos en biblioteca. No se activó ningún modelo ni se inició inferencia, descarga o instalación de Ollama.

## Verificación

- Compilación completa: 9/9 gates aprobados, 211,24 s. Log: `.runtime/icons-web-tests-host.log`.
- Suites focalizadas de SettingsRoot y modelos locales: 38/38 pruebas aprobadas. Log: `.runtime/icons-focused-tests-host.log`.
- `git diff --check` sobre los tres archivos UI: aprobado.
- GUI agregada: el primer intento aislado falla con EPERM al renombrar caché temporal. Se repitió fuera del sandbox, pero se detuvo para liberar memoria cuando el equipo tenía aproximadamente 300 MB disponibles. No se declara esa suite aprobada.
- Regresión web: el primer intento no pudo lanzar Chromium Headless Shell 1228. Se instaló ese componente oficial de Playwright (113,6 MiB) y se repitió plugin-manager con bail. Resultado: 3 pruebas aprobadas y 1 fallo de golden por una ruta temporal Windows que aparece literal donde el golden espera `{{home}}`. El diff está en el mensaje de bundle ausente, no en los iconos. No se sobrescribieron goldens ni se alteró esa área. Las pruebas restantes del agregado web no quedaron verificadas.
- Captura final del navegador confirma monitor en la navegación/equipo, medidor en motores, acento ALAIRA y QVAC disponible.

## Límites y privacidad

La revisión y las capturas se mantuvieron locales. No se cambiaron telemetría, envíos de sesiones, permisos ni archivos de modelos. El EXE ya entregado no se regeneró: estos ajustes están en el repositorio compilado y la instancia local. Pendiente del relevo: normalización de rutas del golden web en Windows y ejecución completa de la regresión, además de los criterios WBS que ya estaban pendientes.
