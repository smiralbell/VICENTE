# Tres columnas nuevas en los leads: Caso, Según la IA y Según el despacho

Pedido por: G. Elías y Muñoz Abogados (reunión con Buffalo AI del 11/12/2026).

## Qué se cambió

La tabla de leads del panel tiene tres columnas nuevas, cada una con un icono (i) que explica qué es:

- «Caso»: una frase que resume el caso y, debajo, el tipo de derecho.
- «Según la IA»: Sí o No, si la IA cree que el despacho puede llevarlo. Al pasar el ratón se ve el motivo.
- «Según el despacho»: empieza en N/A. El despacho elige Sí o No y puede añadir una nota.

## Por qué

El despacho quiere decidir qué casos acepta antes de que la IA deje de agendar (siguiente cambio). Comparar lo que dice la IA con lo que decide el despacho sirve para afinar la IA.

## Antes

La tabla solo enseñaba el nombre, el teléfono, el origen, el estado, la gestión, el horario de la reunión, la modalidad y la fecha.

## Ahora

- Cuando entra un lead nuevo (formulario, chat, llamada o derivación), la IA rellena sola «Caso» y «Según la IA» con lo que la persona escribió o contó. Tarda unos segundos y usa el mismo modelo de OpenAI que el chat; cada lead cuesta una fracción de céntimo.
- Si no hay nada que valorar (por ejemplo, una llamada sin conversación), las dos columnas quedan con «—».
- «Según el despacho» se guarda al momento. Volver a N/A borra la nota.
- La IA nunca toca «Según el despacho», y el despacho no cambia lo que dijo la IA.
- Para que todo quepa sin cortar el nombre en una pantalla normal, la tabla ya no enseña el horario de la reunión ni la modalidad. Los dos siguen en la ficha de cada lead y en el calendario. El nombre largo ocupa dos líneas en vez de cortarse.
- En el móvil, los tres datos salen en la tarjeta de cada lead (y la tarjeta ya no repite el horario ni la modalidad).
- El MCP de socios también los devuelve en `listar_leads` y `ver_lead`.
- Las columnas nuevas de la base de datos se crean con `sql/2026-12-11-lead-valoracion.sql`, que hay que ejecutar antes de desplegar.

## Cómo comprobarlo

1. Entre en el panel, en Leads. Deben salir las tres columnas, cada una con su (i); al pasar el ratón por el (i) sale la explicación.
2. Rellene el formulario web de prueba (marcado como PRUEBA). Al poco, el lead debe tener «Caso» y «Según la IA».
3. En «Según el despacho», elija Sí, añada una nota y recargue la página: deben seguir ahí. Vuelva a N/A: la nota desaparece.
