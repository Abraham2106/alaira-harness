# Descarga corta verificada — 1 nov 2026, 03:05

Servidor en el proceso 27864, puerto 3080. No se tocó el Nemotron de 5,8 GiB ni se abrió el instalador.

## stories260K ya presente

`POST /download` de `ggml-org/test-model-stories260K`, revisión `479896ec924af6d40fd419ab8f4d1eb2101de00d`, archivo `stories260K-f32.gguf`, 1.185.376 bytes. El catálogo trae el digest publicado. El fichero ya estaba importado con el mismo SHA-256 `270cba1b…256d`. La cola no volvió a bajar los bytes: rehashó el archivo y dejó la fila `873b6a97-e298-49ed-987a-057d6184533a` en `completed`, 1.185.376 / 1.185.376. Sigue habiendo una sola entrada de biblioteca con ese digest.

En el navegador, Descargas pasó a 2. «Use in chat» de esa fila seleccionó llama.cpp con el id `88712261-ba6c-4039-9fcc-d8f3e7b5b248` y no cargó el modelo.

## Infill, descarga real

`POST /download` de `ggml-org/test-model-stories260K-infill`, revisión `8857f66c89ad5ee679cc52fd53ddeec7e12ca24b`, archivo `stories260K-infill-F32.gguf`. La fila nació en `queued` y terminó en `completed` en 3,9 s. Recibido 1.185.760. Digest del catálogo y del disco:

`102f2a00a5bfc56d0706467830bda9e39fa5d7df1cd55e47291dd25b4b509140`

Copia gestionada, no externa: `models/102f2a00….gguf`, id `3a7e59c3-a598-4137-a65c-3cc68f56f74b`. El navegador mostró Descargas 3 y la fila «Completed. 1.1 MiB / 1.1 MiB».

«Use in chat» de esa fila cambió el selector a `stories260K-infill-F32.gguf`. Load respondió: «This model declares too little context for the local chat bridge» (`model-factory.ts`, techo menor de 512). No hubo turno de chat.

## Vuelta al modelo que sí carga

En la biblioteca, «Use in chat» de `stories260K-f32.gguf` (contexto declarado 2048) seleccionó llama.cpp `88712261-…` y el control pasó a Unload. Unload lo devolvió a Load, con el mismo selector. No se envió un mensaje.

Sigue sin medirse la reanudación en vivo, el disco lleno, un nombre Unicode ni una unidad extraíble.
