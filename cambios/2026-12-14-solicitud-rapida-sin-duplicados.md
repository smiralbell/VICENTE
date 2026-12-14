# Registrar la solicitud es más rápido y el chat ya no envía correos repetidos

Pedido por: Sergi (Buffalo AI), tras probar los dos agentes por teléfono el 14/12/2026. Lo de los correos repetidos se vio al revisar los correos de esos días.

## Qué se cambió

Al registrar una solicitud de consulta, el sistema responde a la IA en cuanto el caso queda guardado, y el correo al despacho sale justo después. En el chat de la web, si la IA vuelve a registrar el mismo caso en la misma conversación, el despacho ya no recibe un segundo correo.

## Por qué

En las llamadas, la espera con el sonido de teclear después de «Un momento, por favor, voy a registrar su consulta» se hacía larga: el sistema no contestaba hasta haber enviado el correo. Son segundos de llamada que paga el despacho en cada solicitud.

En el chat, cuando el cliente preguntaba «¿ya tenéis mi caso?» después de registrarlo, la IA lo volvía a registrar con el resumen escrito con otras palabras. El filtro de repetidos lo tomaba por un caso nuevo y el despacho recibía dos correos iguales en el mismo minuto (pasó el 12/12 y el 14/12).

## Antes

- Llamada: la IA esperaba a que el correo al despacho saliera antes de decir «Listo, ya he pasado su caso al despacho».
- Chat: un segundo registro de la misma conversación con otras palabras enviaba otro correo.

## Ahora

- Llamada y chat: la IA confirma en cuanto el caso está guardado. El correo sale justo después, igual que antes: si falla, queda una incidencia y una nota en el lead para que alguien llame.
- Chat: en los 10 minutos siguientes a un correo, otro registro de la misma conversación actualiza el resumen del lead pero no envía otro correo. Además, la IA tiene la instrucción de registrar una sola vez y, si le preguntan si ya tenemos el caso, responder que sí sin repetirlo.
- Voz: sin cambios en los repetidos. Si alguien llama y después rellena el formulario con otro caso, salen los dos correos.
- Si la base de datos no responde, el correo se envía antes de contestar, como hasta ahora.

## Cómo comprobarlo

1. Llame al despacho, cuente un caso y acepte la consulta: tras «Un momento, por favor, voy a registrar su consulta» la confirmación debe llegar casi al momento.
2. En el chat de la web, registre una consulta y después pregunte «¿ya tenéis mi caso?»: la IA debe decir que sí, y al despacho (y a la copia de la agencia) debe llegar un solo correo.
