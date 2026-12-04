# El blob de Ollama es otra copia del Nemotron — 2026-11-01 12:34

En Library hay una fila Ollama, `alaira-nemotron-e4b-q4:latest`, 5,8 GiB, y la fila llama.cpp del mismo GGUF, 6.180.446.208 bytes. No se pulsó Use in chat.

En disco hay dos archivos con ese tamaño y el mismo SHA-256 `c8af2b8a…`:

- `.runtime\alaira-smoke-home\models\c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612.gguf`
- `.runtime\alaira-smoke-home\models\ollama\blobs\sha256-c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612`

Sus file ID son distintos: `0x60000002cd3d1` y `0xa0000001ed7a1`. No es un vínculo al mismo archivo. Los otros blobs pesan 155, 31 y 640 bytes. El manifiesto `alaira-nemotron-e4b-q4:latest` pesa 640 bytes.

El porcentaje no sube: la carpeta guarda dos veces los pesos de 6 GB. El selector sigue en el Nemotron, con Load y Full access.
