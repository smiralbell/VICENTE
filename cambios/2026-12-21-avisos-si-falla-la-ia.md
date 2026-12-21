# Si la IA falla, contesta un respaldo y el despacho recibe igualmente el aviso

Pedido por: Eddy (Buffalo AI), al revisar las incidencias del 21/12/2026, y Santi (Buffalo AI), que pidió el respaldo.

## Qué se cambió

Cuando el servicio de inteligencia artificial (OpenAI) no responde, las mismas peticiones pasan solas a otro proveedor de respaldo (OpenRouter). Si tampoco contesta, el chat de la web guarda el mensaje y avisa al despacho, y las llamadas que no quedaron registradas se envían para que las revise una persona. Los fallos de unos segundos se reintentan solos.

## Por qué

El 21/12/2026 OpenAI empezó a rechazar todas las peticiones a las 9:01. Quien escribía en el chat solo recibía «¿podría repetirme su consulta?», su mensaje no se guardaba y nadie se enteraba. Si alguien contaba su caso por teléfono y colgaba antes de registrarlo, tampoco salía el aviso.

## Antes

- Todo dependía de una sola cuenta de OpenAI.
- Con la IA caída, el mensaje del chat se perdía.
- Una llamada sin registrar solo se avisaba si la IA podía analizarla.
- Un fallo de un segundo se trataba igual que una avería larga.
- La incidencia decía «429», sin la causa.
- La consulta de costes no podía leer el gasto de las llamadas.

## Ahora

- Si OpenAI falla (sin saldo, clave rechazada, servicio caído o sin respuesta en 30 segundos, 5 en la base de conocimiento), contesta OpenRouter con el mismo modelo. Solo se usan servidores que no guardan las conversaciones ni entrenan con ellas. Funciona cuando está puesta la clave `OPENROUTER_API_KEY`; sin ella no hay respaldo.
- Mientras contesta el respaldo, la avería de OpenAI se avisa en el CRM una vez por hora.
- Si fallan los dos, el chat contesta que el asistente no está disponible, pide nombre y teléfono, y el despacho recibe un correo gris «MENSAJE EN EL CHAT SIN ATENDER · FALLO DE LA IA» con lo que ha escrito.
- Si una llamada no se puede analizar y no quedó registrada, llega el correo «LLAMADA POR REVISAR» con el resumen o la conversación. Puede llegar alguno de más, por ejemplo de quien no quería la consulta: es preferible a perder a alguien.
- Sin respaldo, los fallos pasajeros de OpenAI se reintentan hasta dos veces.
- La incidencia dice la causa y, si es de saldo o límite de gasto, lo indica.
- La consulta de costes usa la dirección actual de Retell.

## Cómo comprobarlo

1. En las incidencias del CRM, un fallo de OpenAI trae el motivo entre paréntesis.
2. Con el respaldo puesto y OpenAI caído, el chat contesta con normalidad y la incidencia dice «Está contestando el respaldo (OpenRouter)».
3. Si fallan los dos, escriba en el chat de la web: debe pedir nombre y teléfono, y el despacho debe recibir el correo gris.
4. Con el MCP, `ver_costes` debe enseñar las llamadas y los euros de Retell.
