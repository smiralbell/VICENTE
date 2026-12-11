# La IA deja de agendar citas: registra la solicitud y un abogado llama

Pedido por: G. Elías y Muñoz Abogados (reunión con Buffalo AI del 11/12/2026).

## Qué se cambió

El chat web y los dos agentes de voz (María, que atiende las llamadas al despacho, y Alejandro, que llama a quien rellena el formulario) ya no ponen día ni hora a la consulta. Recogen el caso, informan del coste de 50 euros, piden los datos y registran la solicitud. Un abogado revisa el caso y, si el despacho puede ayudar, llama a la persona para acordar el día.

## Por qué

El despacho prefiere revisar cada caso antes de dar una cita: así no se reservan horas para casos que no va a llevar, y el abogado llama ya sabiendo de qué se trata.

## Antes

- La IA ofrecía las horas libres de la agenda, preguntaba si la consulta sería presencial o por videoconferencia y dejaba la cita agendada.
- El despacho recibía el correo de «NUEVA CITA» con el día y la hora.

## Ahora

- La IA dice algo como: «La consulta tiene un coste de 50 euros. Yo no le voy a agendar la cita ahora: le paso su caso a un abogado para que lo revise con lo que me ha contado y, si podemos ayudarle, le llamará para acordar un día.»
- No pregunta la modalidad ni propone horas. Si la persona dice qué día u hora le viene mejor, se anota en el resumen del caso.
- El lead se guarda igual y el despacho recibe el correo «NUEVA SOLICITUD DE CONSULTA», sin día ni hora.
- Ningún camino guarda ya una cita: ni el chat, ni la herramienta nueva de voz (`registrar_solicitud`), ni la antigua (`agendar_consulta`), que ahora registra la solicitud igual que la nueva.
- Si alguien quiere cambiar una cita que ya tenía, la IA avisa al despacho (el resumen del correo empieza por «CAMBIO DE CITA:») y el despacho le llama. La cita que tenía se mantiene hasta que el despacho la mueva. Las anulaciones siguen como antes.
- Las citas que ya estaban agendadas no se tocan.
- Los prompts nuevos de voz y la lista de herramientas están en `docs/retell/`.

## Cómo comprobarlo

1. En el chat web, cuente un caso (por ejemplo, un despido) y acepte la consulta. La IA no debe proponer horas: debe pedir nombre y teléfono y decir que un abogado le llamará.
2. En el panel debe aparecer el lead en «Pendiente», sin horario de reunión.
3. El despacho debe recibir el correo «NUEVA SOLICITUD DE CONSULTA» con el nombre, el teléfono y el caso, sin día ni hora.
4. Con los agentes de voz, lo mismo en una prueba de texto en el panel de Retell (y en una llamada real, que hacen Santi o Sergi).
