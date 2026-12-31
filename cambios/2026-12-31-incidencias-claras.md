# Las incidencias dicen qué ha pasado, a quién afecta y qué hacer

Pedido por: Santi (Buffalo AI).

## Qué se cambió

Los avisos de fallos que llegan al CRM de Buffalo traen una explicación sencilla, una posible solución y el nivel de afectación. Además, el sistema avisa de fallos que antes no avisaban.

## Por qué

El aviso solo traía el error técnico y, como llevaba la hora, cada repetición era una incidencia nueva: el 21/12/2026 un solo fallo de OpenAI llenó el panel de incidencias iguales.

## Antes

- La incidencia era un texto técnico con la hora, y podía llevar el nombre de un cliente.
- Si la web o los agentes de voz usaban una clave antigua, lo que enviaban se rechazaba sin aviso.
- Si el CRM no aceptaba un ticket, llegaba un formulario que no se podía leer o faltaba una variable de los tickets, no se avisaba.
- Si la base de datos no contestaba, el aviso podía no salir.

## Ahora

- Cada incidencia dice qué ha pasado con palabras sencillas, el motivo, qué hacer, si afecta a todo, a una parte, a una conversación o a nadie, a quién y desde cuándo.
- El mismo fallo repetido es una sola incidencia. Si llega a tres conversaciones distintas, sube de nivel.
- Los fallos anteriores también avisan, y el aviso sale aunque la base de datos no conteste.
- Al CRM no llegan nombres, teléfonos ni correos. El detalle técnico completo sigue en el registro del sistema.
- Está escrita para quien no programa: explica qué es cada programa que nombra y quién puede arreglarlo, y añade el código técnico para quien lo necesite.
- Las explicaciones están escritas de antemano, sin IA.

## Cómo comprobarlo

1. Abra una incidencia nueva del despacho en el CRM de Buffalo: debe traer explicación, posible solución y afectación.
2. Con el MCP, `listar_logs` enseña el mismo fallo con el detalle técnico.
