# Corrección de Load ausente

El usuario detectó que el backend exigía Load pero el chat no mostraba el control. LocalChatControls, LocalChatController y LocalModelsSection ya existían y estaban documentados, pero el entry apply del cliente no los registraba. Por eso las pruebas del componente aislado no acreditaban que estuvieran montados en el producto.

Se restauraron el registro de recursos locales, el menú Local models y el slot conversation.input.right con el control existente. Cada binding de sesión posee un controlador; el teardown de su scope y del plugin libera la observación y su bloqueo. Se declaran las dos dependencias de módulos cliente. No se reescribieron motores ni estilos.

Evidencia: tipos del paquete aprobados; apply/client y local-chat/client 23/23; bundle del paquete reconstruido. En la pestaña real recargada de 127.0.0.1:3080 el árbol accesible muestra Load junto al selector Nemotron y editor/Send message deshabilitados con instrucción de cargar. Captura: Load-restaurado-2026-11-03.jpg. La pestaña anterior conservaba una versión vieja de assets y mostraba Service version changed: se recargó. No se cargó el modelo ni se ejecutó una inferencia para esta corrección de registro.

Los controles de carga/reposo/error/reactivación conservan su implementación y las pruebas existentes. No se afirma un nuevo benchmark de GPU. La selección/configuración NVIDIA RTX 2050 permanece intacta. El usuario debe refrescar su pestaña de Firefox para recibir el cliente reconstruido; los errores de turnos anteriores siguen en el historial.

La verificación visual se hizo con el navegador local. Los reportes de la skill de estados son análisis de texto, no sustituyen esa observación. React Doctor no se ejecutó: revisión automática bloqueó el posible envío de código privado. Se usaron los tipos, lint,23pruebas y captura local; no se pidió ampliar permisos.
