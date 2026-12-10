# Registro de cambios en lenguaje sencillo

Pedido por: Buffalo AI (checklist de repositorios, apartado «Registro de cambios»).

## Qué se cambió

Se crea la carpeta `cambios/`, con su índice `cambios/README.md`, donde cada cambio del sistema se explica en un archivo propio y en lenguaje sencillo. El MCP de socios la puede leer con una herramienta nueva, `ver_cambios`.

## Por qué

Buffalo quiere que cualquiera, aunque no sepa programar, pueda saber qué se cambió, cuándo y por qué, y poder revisar desde el MCP qué ha cambiado en cada proyecto y cómo comprobar que funciona.

## Antes

- Los cambios solo quedaban en los mensajes de los commits y en las PR de GitHub, escritos para programadores.
- El `README.md` y `docs/` explican cómo es el sistema, pero no cuentan qué cambió ni cuándo.

## Ahora

- Cada cambio tiene su archivo `cambios/AAAA-MM-DD-nombre.md` con cinco apartados: qué se cambió, por qué, antes, ahora y cómo comprobarlo.
- `cambios/README.md` los lista, el más reciente arriba, una línea cada uno, y explica cómo añadir uno.
- La explicación se sube en el mismo commit que el cambio. Las antiguas no se editan ni se borran.
- El MCP de socios tiene `ver_cambios`: la lista de cambios (con `desde` para ver solo los de un día en adelante) y cada cambio entero, de la versión que está en marcha. El Dockerfile copia la carpeta en la imagen.
- `npm test` falla si un archivo no tiene el nombre o los apartados correctos, o si no está en el índice.

## Cómo comprobarlo

1. Abre `cambios/README.md` en GitHub: este cambio aparece en la lista.
2. Con el MCP «Elías y Muñoz» conectado a la versión desplegada, pide «enséñame los cambios desde el 10-12-2026». Usa `ver_cambios` y devuelve los dos cambios del 10/12/2026.
3. Pide «enséñame entero el cambio 2026-12-10-registro-de-cambios»: devuelve este texto.
