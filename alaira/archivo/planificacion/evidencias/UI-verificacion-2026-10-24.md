# Verificación de UI ALAIRA

Se mantiene la estructura del Harness base. La revisión reduce textos visibles, usa iconos existentes y despliega información secundaria cuando se solicita. El marketplace abre variantes en lugar de colocar el detalle debajo de toda la búsqueda. No se construye el EXE; telemetría y envío de sesiones permanecen desactivados.

## Evidencia ejecutada

- Navegador integrado, 1280×800: motores, biblioteca, búsqueda online real `ornith-ai` y variantes GGUF. Pestañas y navegación conservadas; equipo y almacenamiento plegados. El perfil de prueba contiene el GGUF diminuto previamente verificado, sin descarga de pesos grandes.
- Navegador integrado, 390×844: marketplace sin desbordamiento horizontal del documento. La tabla usa desplazamiento local cuando corresponde. No se ejecutó axe ni se afirma una auditoría completa de accesibilidad.
- Colores calculados en el navegador: claro `canvas #fafaf7`, `sidebar #f0f0eb`, `primary #b15f46`; oscuro `canvas #191919`, `sidebar #222220`, `primary #d4a27f`.
- `verify-client-ui-i18n`: 1077 archivos aprobados. `git diff --check`: aprobado.
- Compilación final `scripts/build.ts --scope artifacts`: 7/7 etapas aprobadas, 222.74 s. Bundle local del paquete QVAC sincronizado con la fuente congelada y comprobado por el agente de runtime.
- Comprobación final `scripts/build.ts --scope check`, posterior a los artefactos: 2/2 etapas aprobadas, host y cliente, 79.31 s.
- Pruebas y revisión de componentes: [UI-compacta-2026-10-24.md](UI-compacta-2026-10-24.md). Paleta y controles segmentados: 17 pruebas aprobadas en la revisión final del agente de tema; las 21 pruebas focalizadas anteriores de bootstrap/inyección/menús también pasaron.
- QVAC: la app real del perfil de prueba mostró Available después de reiniciar el servidor. El inventario se devuelve mientras el motor se comprueba en segundo plano. Diagnóstico y límites: [QVAC-readiness-2026-10-24.md](QVAC-readiness-2026-10-24.md).

## Límites

Las capturas finales posteriores a la compilación completa son [biblioteca clara](capturas/12-biblioteca-final-claro.jpg), [marketplace claro](capturas/13-marketplace-final-claro.jpg), [motores oscuros](capturas/14-motores-final-oscuro.jpg) y [motores móvil](capturas/15-motores-final-movil.jpg). Muestran acento en selección y pestañas, texto secundario plegado, iconos y QVAC disponible en el perfil real. Se restauró el tema System del perfil y el tamaño habitual del navegador al terminar.

Las capturas 01–06 documentan la versión anterior, rechazada por exceso de texto y paleta incompleta; 07–11 son verificaciones intermedias. React Doctor detecta advertencias de mantenibilidad, documentadas en el informe de componentes; no constituyen un resultado de accesibilidad o rendimiento medido. GGUF multipartes sigue pendiente y se rechaza de forma explícita. Ollama tiene controles de instalación, pero no se instaló ni se descargó un modelo grande durante esta revisión.
