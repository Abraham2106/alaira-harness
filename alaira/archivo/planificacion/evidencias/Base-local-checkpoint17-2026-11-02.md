# Checkpoint 17 — QVAC real y diagnóstico coherente

## Observación real

SDK instalado0.22.0 Apache-2.0, runtime gestionado existente. Estado inicial sin comprobar no inicia SDK. Acción explícita /engine/probe pasó en45.829s con worker Bare real; checkedtrue/availabletrue. Evidencia Qvac-probe-2026-11-02.json: se conservaron IDs/nombres de biblioteca y se retiraron rutas personales y estimaciones completas del archivo de evidencia.

Load por chat de TinyStories ya instalado (1.2MB) con contexto512 enviado, maxTokens32/temperature0.2/topP0.9 configurados: residencia native-ready confirmada,5.828s. Configuración informa requested y submitted CPU512, appliednull con lectura nativa no disponible. Unload confirmó unloaded/canSendfalse. Evidencia Qvac-load-unload-2026-11-02.json. No se generó texto ni se ejecutaron herramientas con este fixture; no certifica instruct/tool calling. QVAC conservó su política CPU existente: no fue una prueba de GPU2050 ni hubo uso de AMD integrada.

## Correcciones

El panel QVAC reutilizaba fits/colocación de llama.cpp y ofrecía modelos cuya definición excluía QVAC. Ahora el selector/candidato QVAC filtra esas exclusiones; la respuesta del panel no copia el fit de llama.cpp. Ornith receta declara llama.cpp/Ollama, por tanto no se anuncia en QVAC. Las filas sin declaración siguen siendo candidatos, no compatibilidad certificada. Native fit solo mediante acción explícita.

Mensajes de engine/start y stop para QVAC remiten a Load/Unload de chat: se retiró texto obsoleto que afirmaba descarga tras cada petición, contrario a handles retenidos.

Ran: tipos host exit0, bundle recompilado. Validaciones de filtro y mensajes son revisión de fuente y tipos; observación Load/Unload se hizo antes de estos cambios de presentación y no se repitió. Sin suites de tests ni capturas visuales. QVAC no expone suficiente readback para afirmar perfil nativo plenamente verificado. No inventar engine/version/context real a partir de una solicitud.

Pendiente del objetivo: validaciones negativas/binding persistente de perfiles, LM Studio backend real cuando exista, revisión visual y build global final con cambios integrados. La tabla de compatibilidad de Ornith en checkpoint16 permanece válida; no extender resultados a QVAC por este fixture.
