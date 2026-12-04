# Pesos existentes en la PC — 25 de octubre de 2026

Implementación sobre la biblioteca existente, sin nuevas dependencias ni cambios en el núcleo de Harness.

## Recorrido

En Ajustes → Modelos locales → Biblioteca → Añadir modelo local:

1. Elegir un GGUF mediante el diálogo nativo de Windows, introducir su ruta absoluta o elegir una carpeta para buscar modelos.
2. La búsqueda explora únicamente esa carpeta, hasta cuatro niveles y 10.000 entradas, sin seguir enlaces. Agrupa GGUF multipartes y muestra los miembros faltantes; avisa al alcanzar el límite.
3. Añadir registra una referencia externa. Añadir y usar registra y selecciona/carga en el chat capturado al pulsar la acción, cuando hay uno abierto. No sube los pesos al navegador ni los copia, mueve o descarga de nuevo.
4. La importación comprueba cabecera GGUF, tamaño, SHA-256 y estabilidad de cada archivo durante la lectura. Para multipartes exige todos los miembros originales en la misma carpeta, registra sus hashes y usa la parte inicial como entrada nativa.
5. Más acciones → Localizar de nuevo permite reparar una referencia externa movida. Conserva el UUID y, por tanto, la selección de los chats, sólo si hashes y tamaños coinciden. Si los pesos cambiaron, deben añadirse como otro modelo.
6. Quitar de biblioteca conserva los originales. La protección existente contra borrar archivos externos sigue vigente.

## Límites

La búsqueda es de metadatos y nombres: no certifica el formato interno completo, la autenticidad del proveedor ni la compatibilidad con un motor. La cabecera se revisa al importar; un checksum calculado localmente permite detectar modificaciones posteriores, pero sin una referencia confiable no acredita procedencia. Load reutiliza la factory y la validación nativa existentes.

Esta ampliación admite GGUF individuales o divididos. No añade ejecución de safetensors/checkpoints ni interpreta blobs internos de Ollama como GGUF por su nombre; los modelos nativos de Ollama ya aparecen a través de su propio inventario. El diálogo nativo se ofrece en Windows; la ruta manual sigue disponible. Los controles de archivo requieren el propietario local autenticado y se conserva la protección Host/Origin existente.

## Código

- `local-model-discovery.ts`: exploración acotada y selección nativa de archivo/carpeta mediante PowerShell STA y Windows Forms. Script fijo, sin interpolar rutas del usuario en comandos.
- `library.ts`: amplía `importFile` y añade `relocate` reutilizando transacciones y persistencia. Mantiene identidad en reparación y revierte el registro si falla su escritura.
- `index.ts`: selección `/library/pick`, descubrimiento `/library/discover`, reparación `/library/relink`; amplía `/library/import` con selección/carga opcional por `sessionId`. La importación simple conserva la respuesta anterior.
- `LocalModelImport.tsx`: controles compartidos para añadir, explorar y reparar, reutilizados desde `LocalLibraryPanel`. `LocalModelsSection` pasa las acciones y el chat activo existentes. Copia y tipos en los archivos actuales del módulo.

## Entrega y compilación

No se ejecutaron tests por instrucción del usuario. Compilación directa de ambos paquetes, sus bundles y la interfaz Vite 6.4.4 aprobada (14,94 s para el frontend). La compilación inicial con `tsc -b` encontró también un error de tipado en un cambio ajeno de `sandbox/src/escalation.ts`; ese código no se modificó y se usaron los contratos ya generados para compilar directamente los paquetes afectados. Un intento con Vite del workspace utilizó la versión 8, incompatible con un plugin de workers existente; se resolvió usando el ejecutable de Vite fijado por `apps/web`, sin cambiar dependencias ni el plugin.

El instalador local.3 entregado previamente no contiene esta ampliación. Esta entrega actualiza fuentes, bundles y frontend del workspace; no se regenera un EXE completo ni se inicia la app que el usuario había cerrado para instalar. No se afirma validación visual o funcional adicional. Telemetría y envío de sesiones siguen apagados; RTX 2050 y política de motores sin cambios.
