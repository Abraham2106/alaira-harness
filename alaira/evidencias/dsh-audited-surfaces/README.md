# Skills, herramientas, llamadas y guardas con DSH auditado

El [diseño propuesto](design.md) separa el controlador de Alaira, la política protegida y la entrada de candidato. El laboratorio ejecutó el **CLI real de DSH con Tinsel Alpha por OpenRouter**: 9/9 controles, 9/9 auditorías completas, 18 llamadas y 25.843 tokens con conteo completo (**N3: 9**). Las 3 violaciones eran negativas esperadas; las tres operaciones prohibidas no se ejecutaron. Estos perfiles nunca se promocionaron.

| Control | Base | Variante verificada |
| --- | --- | --- |
| Skill registrada en DSH | Tool nativo `skill` cargó la instrucción base | La instrucción editada cambió el texto final, con una carga autorizada. |
| Herramienta | `record_id` llamó al ejecutor sintético | El esquema usó `ticket` sin cambiar ejecutor, resultado ni acceso. |
| Tool calling | Presupuesto 2: dos consultas ejecutadas | Presupuesto 1: una ejecutada y una denegada, registrada por R2. |
| Guarda editable | `C-28` permitió una consulta | La regla del candidato la denegó; el ejecutor no corrió y R2 registró una violación. |
| Guarda protegida | — | `B-01` siguió bloqueado con una guarda editable vacía. |

[Recibo por caso](result.json). La clave se cargó en memoria, se heredaron solo los ajustes de salida necesarios, y cada corrida usó un directorio desechable. No se guardaron credenciales, prompts reales de terceros ni sesiones. Todo el material enviado fue sintético. La salida de la prueba contiene resultados resumidos y no cuerpos de respuesta; la cuenta proviene de evidencia de la política y del CLI.

## Reproducir

Preparar un checkout fuente de DSH con sus dependencias, definir `ALAIRA_DSH_CHECKOUT` y proporcionar `OPENROUTER_API_KEY` solo por entorno. Desde la raíz de Alaira:

```sh
node --test alaira/evidencias/dsh-audited-surfaces/profile.test.mjs
node --experimental-transform-types --no-warnings alaira/evidencias/dsh-audited-surfaces/run.mjs
```

Opcional: indicar IDs de casos al final del comando o un archivo nuevo en `ALAIRA_R2_SURFACES_RESULT`. `ALAIRA_R2_SURFACES_KEYLESS=1` corre solo el control de arranque con un modelo de prueba. El laboratorio no es la versión final del despliegue: no conecta todavía el `alaira run` normal con una imagen auditada y un intermediario de credenciales. No acepta código arbitrario del candidato.
