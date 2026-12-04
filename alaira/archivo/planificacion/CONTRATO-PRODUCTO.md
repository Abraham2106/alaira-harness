# Contrato de producto — AH-LOCAL-001

La aplicación conserva las bases UX/UI de Harness. La última corrección visual del usuario limita los cambios de marca a la paleta ALAIRA; se conservan logo, tipografías, navegación y componentes base. Las funciones nuevas utilizan sus ajustes y selección de modelo existentes.

## Recorrido y pantallas

| Superficie existente | Función añadida | Tareas |
| --- | --- | --- |
| Entrada y ajustes | Acceso local sin cuenta obligatoria; proveedores remotos opcionales | 2.2 |
| Tema de Harness | Paleta ALAIRA en claro y oscuro, foco azul | 2.1 |
| Ajustes de modelos: motores | Detectar, instalar y gestionar motores; mostrar capacidades reales | 3.1–3.3 |
| Ajustes de modelos: biblioteca | Ruta elegible, importación, descarga, integridad, migración y eliminación | 4.1–4.3 |
| Ajustes de modelos: marketplace | Búsqueda online, revisión exacta, licencia, variante, cuantización y tamaño | 5.1–5.3 |
| Detalle de variante | Ajuste estimado al hardware local, fecha y límites | 6.1–6.2 |
| Modelo predeterminado y conversación | Activar una instalación verificada y usar el servicio LLM existente | 7.1–7.2 |
| Documentación y diagnóstico | Evidencia, errores, privacidad y recuperación | 8.1 |
| Instalación de la aplicación | Trabajo pausado explícitamente; sin generar EXE | 8.2 |

## Vocabulario de datos

- Motor: proceso o SDK que ejecuta inferencia; Ollama y QVAC.
- Autor: organización que publica el modelo base; Ornith pertenece aquí.
- Publicador de variante: cuenta que proporciona una cuantización o conversión.
- Host: servicio que entrega metadatos o artefactos; inicialmente Hugging Face.
- Formato: contenedor, como GGUF; no representa por sí mismo una cantidad de bits.
- Precisión: FP32, FP16 o BF16; cuantización: variante concreta como Q4_K_M o Q8_0.
- Popularidad: descargas y likes de la fuente, siempre separada de calidad evaluada.
- Ranking de calidad: solo con benchmark, versión, fecha y variante trazables; sin fuente, sin evaluación disponible.
- Ajuste: estimación de memoria con incertidumbre; no garantiza velocidad ni compatibilidad.

## Privacidad, persistencia y fallos

Los pesos se guardan fuera de los binarios de la app, en una raíz elegible por usuario. Las bibliotecas nativas de motores existentes se referencian sin moverlas silenciosamente. Archivos externos importados no se borran mediante limpieza de la biblioteca. Una migración comprueba el destino y conserva el origen.

Catálogo y descarga son conexiones online explícitas para datos públicos. Conversaciones, credenciales e inventario del equipo no se transmiten al marketplace. Los modelos locales no exigen cuenta de DeepSeek; los repositorios privados o restringidos pueden imponer sus propios requisitos y se muestran como no disponibles sin credenciales.

Una descarga incompleta o con digest incorrecto nunca aparece lista. Un motor ausente o una capacidad no comprobada no se representa como instalada o soportada. Las preferencias anteriores de acceso y telemetría permanecen vigentes.

## Activos de marca

Fuente de colores: `../ALAIRA/AGENTS.md` y `../ALAIRA/apps/website/src/index.css`. Marfil #fafaf7, tinta #191919, pizarra #262625, terracota #cc785c, acento de texto claro #b15f46, foco #618af2. La guía operativa hermana se usa únicamente como referencia de paleta; la última instrucción del usuario mantiene la UX/UI de Harness.

El logo original y Azonix se localizaron en la carpeta hermana, pero la corrección visual posterior excluye copiarlos o redistribuirlos en esta entrega. Se conservan los avisos legales y fuentes existentes de Harness.
