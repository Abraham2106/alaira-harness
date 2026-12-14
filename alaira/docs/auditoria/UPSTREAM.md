# Auditoría de las superficies compartidas

Se retiraron dos archivos temporales de Typert que Git seguía por error. La prueba
[de generación](../../../packages/typert/generator/tests/type-model.spec.ts)
crea un directorio aleatorio junto al test, escribe e importa `host.mjs` y registra
su eliminación. Los directorios con sufijos `O7FJNT` y `qwn8sk` contenían copias
idénticas, 26 354 bytes en total. La exclusión local cubre únicamente directorios
`.generated-model-*` de esas pruebas. Se conservan las instantáneas.

## Inventario previo a la limpieza

Se enumeraron las rutas versionadas con `git ls-files` en las siete carpetas,
excluyendo `packages/alaira/`. Se incluyen pruebas, archivos generados y scripts
de Alaira en carpetas compartidas. Cada manifiesto es un archivo llamado
`package.json`, incluso en datos de prueba.

| Carpeta | Archivos | Código | Manifiestos |
| --- | ---: | ---: | ---: |
| apps | 1848 | 982 | 27 |
| packages | 13924 | 7541 | 447 |
| scripts | 567 | 499 | 1 |
| native | 79 | 31 | 6 |
| python | 70 | 46 | 1 |
| website | 37 | 18 | 1 |
| vendor | 375 | 189 | 18 |

Se contó como código cada archivo con extensión ts, tsx, mjs, js, cjs, py, c,
sh, vue, rs o swift. La comparación byte a byte de los de más de 500 bytes
detectó cuatro grupos idénticos. Tras retirar los temporales quedan tres.

- Las tres pruebas `entry.client.spec.ts` de ui-dockkit, ui-primitives y ui-slots
  ejercitan paquetes distintos. Lo mismo ocurre con las dos pruebas
  `win32.spec.ts` de persistencia JSONL y SQLite.
- Los dos módulos `engine-brand-assets.ts` tienen consumidores en
  `ModelSelect.tsx` y `LocalEnginePanel.tsx`. Unificarlos requiere decidir qué
  paquete publica los recursos y verificar ambos clientes por separado.

## Entradas y comprobaciones locales

- En los 222 comandos del manifiesto raíz se encontraron 113 rutas literales
  distintas con segmento `scripts/` y extensión ts, mjs, py o sh. Existen
  113/113, incluidas las de instaladores y proveedores en subpaquetes.
  La búsqueda no resuelve comandos dinámicos ni certifica que se use cada opción.
- `node --import tsx scripts/verify-application-entrypoints.ts` confirmó
  `dsh` como único lanzador Node admitido. Se conserva el evento obsoleto
  `agent/request` por compatibilidad documentada en el catálogo Cordis.
- Python aceptó 83/83 archivos py de las siete carpetas con `ast.parse`.
  No se ejecutaron los SDK, los binarios nativos, el sitio ni proveedores reales.
  Se respetaron las exportaciones separadas de bloqueo y Landlock, la proyección
  de páginas desde `website/docs.ts` y los manifiestos de vendor.
- `vitest run packages/typert/generator/tests/type-model.spec.ts -t 'emits runnable Zod'`
  pasó 1/1 pruebas seleccionadas con datos sintéticos y Zod real. Se omitieron
  las otras 62. Con `git check-ignore --no-index` se verificó que se ignora un
  módulo temporal de ejemplo y que la prueba fuente sigue visible.
