# Dependencias internas de Alaira y del host

Medición en 7bd984c293 desde la raíz con pnpm y Python 3.

```sh
python3 alaira/scripts/dependencies.py > /tmp/alaira-graph.json
python3 -B alaira/scripts/test_dependencies.py
node alaira/eficiencia/round/schedule.test.mjs
```

| Alcance acumulado sobre 488 paquetes | Aristas únicas | Sin entradas | Tamaños de componentes con ciclos |
| --- | ---: | ---: | --- |
| dependencies y optionalDependencies | 1786 | 66 | ninguno |
| más peerDependencies | 3593 | 59 | 3 |
| más devDependencies | 7389 | 22 | 2, 3, 3, 4, 273 |

Se unen nombres exactos de manifiestos sin resolver alias, versiones ni imports dinámicos.
El JSON contiene adyacencias, componentes fuertemente conexos y paquetes sin entradas
por alcance. El núcleo independiente queda fuera del inventario pnpm.

## Decisiones

- **KEEP** El único ciclo al sumar pares agrupa Cordis, include y loader. Conservar
  los contratos hasta demostrar un fallo de carga. Ningún paquete Alaira participa.
- **PROTECT** El único Alaira sin entradas incluso contando desarrollo es
  [remote-control](../../../packages/alaira/remote-control/package.json).
  Su activación Tailscale es opcional y ofrece una interfaz publicada.
  Eliminarlo por este indicador rompería potenciales consumidores externos.
- **INVESTIGATE** Diez paquetes Alaira comparten el componente de 273 nodos al
  sumar desarrollo. Antes de dividirlo hay que contrastar las aristas con imports
  de pruebas y con la compilación incremental. El tamaño por sí solo no demuestra
  un bloqueo del bucle RSI.
- **SIMPLIFY** Conservar una sola condición de agotamiento en el planificador.
  Con reloj y proveedor simulados, tanto el límite transitorio como el diario
  terminaron en siete intentos y seis esperas. La prueba verifica también el
  código de salida 3 y la duración de las esperas.

Véanse [operación](OPERACION.md), [limpieza de upstream](UPSTREAM.md) y
[experimentos de evolución](EVOLUCION.md).
