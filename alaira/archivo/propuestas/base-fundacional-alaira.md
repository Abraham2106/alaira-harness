# Base fundacional de Alaira

Fecha: 2026-11-02. Dirección de producto indicada por el usuario durante la implementación de artefactos.

## Intención

Tomar LM Studio como referencia para la experiencia básica de IA local y construir una base capaz de ampliarse con más funciones. La diferencia debe demostrarse en facilidad de preparación, control, diagnóstico y trabajo efectivo, sin anunciar superioridad general ni rendimiento mayor sin mediciones comparables.

Alaira sirve a desarrolladores y personas que quieren probar y usar IA local. El usuario elige las tareas y evalúa la capacidad del modelo. Harness debe ejecutar correctamente el protocolo, las herramientas, los permisos y la recuperación, y distinguir fallos del modelo, motor y aplicación.

## Base que debe cerrarse primero

1. Modelos y almacenamiento: buscar, descargar, importar pesos existentes, verificar integridad y recuperar errores sin configuración manual innecesaria.
2. Ejecución: seleccionar motor y dispositivo, Load/Unload explícito, estados reales y recuperación coherente después de fallos o cambios de chat.
3. Configuraciones: guardar, nombrar y reutilizar los perfiles elegidos por el usuario; mostrar parámetros efectivos y opciones no soportadas.
4. Medición: tiempo de carga, primer token, tokens por segundo y RAM/VRAM en vivo; distinguir generación, procesamiento de contexto y herramientas, y no inventar métricas ausentes.
5. Trabajo con agentes: tool calling, archivos, terminal y operaciones habituales de Git con permisos, resultados claros y control del usuario.
6. Resultados: artefactos SVG, Markdown y HTML dentro del chat, código, descarga, revisiones e aislamiento. Su implementación ya es el objetivo activo.

El recorrido de referencia es elegir o importar → configurar → cargar → trabajar → medir → guardar la configuración si se desea. La experiencia debe seguir siendo clara cuando un modelo no carga, no admite herramientas o devuelve llamadas inválidas.

## Criterios para comparar lo básico

- Pasos y configuración necesarios para usar el primer modelo.
- Claridad del diagnóstico cuando falta memoria, un archivo o una capacidad del motor.
- Fidelidad de las métricas y posibilidad de reproducir una configuración.
- Comportamiento al cargar, descargar, cambiar de modelo y recuperar una sesión.
- Recorrido completo de herramientas y resultados, con permisos visibles.

Las comparaciones de rendimiento requieren el mismo equipo, modelo, cuantización, contexto y parámetros, identificando las versiones de los motores. No se ha realizado una comparación de rendimiento con LM Studio.

## Después de la base

- [Alaira RC](idea-alaira-rc.md): control remoto del Harness, con identidad de dispositivos y recuperación.
- [Arquitectura self-improving](arquitectura-self-improving-alaira-2026-11-02.md): propuesta guardada, pendiente de implementación y de concretar sus límites antes de ejecutarla.

Estas ampliaciones no sustituyen los pendientes fundacionales y no se implementan durante el objetivo actual de artefactos. La ampliación de plataformas no es prioritaria por ahora. Telemetría y envío de sesiones permanecen desactivados.
