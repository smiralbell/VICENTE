# Agentes de voz (Retell): la IA deja de agendar

Cambio del 11/12/2026. Prompts nuevos y herramientas para los dos agentes de voz del despacho. Se aplican a mano en el panel de Retell, **después** de desplegar la versión del código que los acompaña.

| Agente | Prompt nuevo |
|---|---|
| INBOUND «María» (llamadas al despacho) | [maria-inbound-prompt.md](maria-inbound-prompt.md) |
| OUTBOUND «Alejandro» (llamadas al formulario) | [alejandro-outbound-prompt.md](alejandro-outbound-prompt.md) |

Los ids de los agentes y de sus LLM están en el panel de Retell y en el MCP (`ver_agente_voz`). Aquí no se escriben tokens ni URLs con `?token=`.

## Antes de tocar nada: copia de seguridad

1. En Retell, duplica cada agente (INBOUND y OUTBOUND) **sin número de teléfono asociado**. Ponle de nombre el original más «(copia 11-12-2026, agenda citas)».
2. Comprueba que la copia tiene el mismo prompt, las mismas herramientas y que no tiene número.
3. Para volver atrás basta con publicar otra vez la versión anterior del agente (o copiar el prompt de la copia).

## Herramientas

En los dos agentes:

| Herramienta | Qué hacer |
|---|---|
| `agendar_consulta` | **Quitar.** Si se queda por error, ya no agenda: `/api/agendar` registra la solicitud sin fecha. |
| `registrar_solicitud` | **Añadir** (abajo). |
| `derivar_interno` | Desde el 15/12, descripción nueva de `clientName` (abajo). |
| `sistema_rag` | Desde el 15/12, sin frase durante la ejecución («Talk while waiting» apagado) y con «Play typing sound». Descripción nueva (abajo). |
| `end_call` | Sin cambios. |

En OUTBOUND, desde el 12/12, «Agent Handbook» sin «Natural Filler Words», «Echo Verification» ni «Speech Normalization»: metían muletillas en inglés, repetían el nombre y leían los números al estilo inglés.

### Saludo de María: `{{pregunta_inicial}}`

Desde el 15/12, el mensaje inicial de INBOUND es:

> Hola, soy María, la IA del despacho Elías y Muñoz. Esta llamada puede ser grabada. {{pregunta_inicial}}

El servidor (`/api/retell/inbound`, `lib/saludoVoz.ts`) envía «¿Hablo con [nombre de pila]?» si ya conoce el número, o «¿Me dice su nombre, por favor?» si no. **Antes de usar la variable en el saludo:** desplegar el código y poner en INBOUND el valor por defecto (Security & fallback settings → Default Dynamic Variables): `pregunta_inicial` = `¿Me dice su nombre, por favor?`. Sin él, si el servidor no responde, el agente leería la variable en voz alta.

### Ajustes de escucha (desde el 15/12)

En «Realtime transcription settings», los dos agentes llevan Denoising Mode «No denoising» y Transcription Mode «Optimize for accuracy». En INBOUND, además, en «Speech settings»: Interruption Sensitivity 0,45 (antes 0,75) y Reminder Message Frequency a 8 segundos, 1 vez.

- No volver a los filtros sin probar antes respuestas cortas en voz baja. «Remove noise + background speech» perdió un «sí» en una llamada real; «Remove noise» perdió cuatro en otra, con la voz del cliente muy baja. En las copias, con ese mismo volumen, «Remove noise» perdió 5 de 5 y «No denoising» ninguna (Alejandro) y una (María). La documentación de Retell lo avisa.
- No bajar mucho la sensibilidad: en la única prueba con 0,24, sin eco, perdió un «No» tres veces seguidas.
- Eco (manos libres o un teléfono por ordenador sin auriculares): el prompt de INBOUND empieza con una regla para que María no se conteste a sí misma. `NO_RESPONSE_NEEDED` es un marcador de Retell: el agente se queda callado y no lo dice en voz alta. Reduce el problema, no lo elimina.
- Aviso de grabación: en un agente de un solo prompt, Retell no permite bloquear las interrupciones del saludo. Si se corta, el prompt pide decir el aviso en la primera respuesta.

### Voz (desde el 15/12)

En el selector de voz, «More Settings». INBOUND: velocidad 1,00 y temperatura 0,98. OUTBOUND: velocidad 1,04 y temperatura 0,80. Los dos estaban a 1,10 de velocidad y sonaban rápidos; Alejandro a 1,00 arrastraba la voz, y con temperatura 1,10 el tono no gustaba.

### Textos de las herramientas (desde el 15/12)

- `sistema_rag`, principio de la descripción (la lista de categorías no cambia): «Usa sistema_rag SOLO para una pregunta concreta de la persona sobre un abogado, un plazo o un trámite cuya respuesta no esté en tus instrucciones. Indica query (la pregunta) y category (la categoría). NO la uses para saber si el despacho lleva un asunto ni para decidir el área: eso está en tus instrucciones.»
- `name` de `registrar_solicitud` (OUTBOUND): «El nombre del formulario, «{{name}}», tal cual, aunque sea solo el de pila; o el que haya dicho en la llamada. No pidas los apellidos. Si no hay ninguno, cadena vacía. Solo si se ha negado a darlo, «No lo ha facilitado».»
- `name` de `registrar_solicitud` y `clientName` de `derivar_interno` (INBOUND): igual, empezando por «El nombre que ha confirmado o dicho en la llamada, aunque sea solo el de pila.»

Antes pedían «Nombre y apellidos».

Variable dinámica `{{huecos_libres}}`: el código ya no la envía. Los prompts nuevos no la usan.

### `registrar_solicitud`

- Tipo: custom. Método: POST. Parámetros como `form` (no «args at root»), igual que `agendar_consulta`.
- URL: `https://eliasymunoz.buffaloia.com/api/solicitud?token=` + el mismo token que lleva hoy `agendar_consulta` (cópialo de su URL en el panel; no lo pegues en ningún archivo ni mensaje).
- Mensaje durante la ejecución: texto fijo «Un momento, por favor, voy a registrar su consulta.» (static_text), hablar durante y después de la ejecución.
- Timeout: 120000 ms, sin reintentos (como las demás).
- Descripción:

> Registra la solicitud de consulta para que un abogado revise el caso y llame al cliente. NO agenda ninguna cita ni fecha. Requisito: ya le has dicho que la consulta cuesta 50 euros y ha dicho que sí después de oírlo; que quiera que un abogado valore su caso no basta. Úsala una sola vez por llamada, en cuanto lo acepte. Si responde que falta algo, haz lo que te indica y vuelve a usarla.

- Parámetros (INBOUND):

| Nombre | Tipo | Descripción |
|---|---|---|
| `name` | string | Ver «Textos de las herramientas». |
| `phone` | string | Teléfono del cliente. |
| `email` | string | Solo si el cliente lo menciona. |
| `summaryCase` | string | Resumen del caso con lo que ha contado el cliente. Si lo dijo, su preferencia de día, hora o modalidad. En un cambio de cita, empieza por «CAMBIO DE CITA:». |
| `source` | const | `{{source}}` |

Obligatorios: `name`, `phone`, `summaryCase`.

- Parámetros (OUTBOUND): los mismos, salvo `phone`, que es const `{{phone}}`.

## Qué responde la herramienta

- Registrada: «Solicitud registrada. … No confirmes ningún día ni hora: todavía no hay cita, la acordará el abogado.» El despacho recibe el correo «NUEVA SOLICITUD DE CONSULTA».
- Sin haber dicho los 50 euros, o sin esperar la respuesta: no registra y le pide a la IA que los diga (`lib/costeVoz.ts`). Necesita «Payload: args only» apagado: así Retell envía la conversación.
- Sin nombre: pide el nombre con amabilidad, como mucho 3 veces; luego se usa «No lo ha facilitado» y el correo dice «Se le ha pedido el nombre 3 veces y no ha querido darlo».
- Si la persona cuelga después de contar su caso y antes de registrarlo, el despacho recibe igualmente el correo «LLAMADA SIN TERMINAR» con el teléfono y el caso (lo decide la auditoría de la llamada, al terminar).

## Orden de los pasos

1. Ejecutar la migración `sql/2026-12-11-lead-valoracion.sql` en la base de producción.
2. Desplegar el código.
3. Copia de seguridad de los dos agentes (arriba).
4. Cambiar prompt y herramientas de INBOUND y OUTBOUND y publicar.
5. Probar en el panel de Retell con texto (céntimos). Las llamadas reales las hacen Santi o Sergi.

Entre el paso 2 y el 4 los agentes siguen con el prompt antiguo: ofrecerán horas, pero `agendar_consulta` ya no guarda la cita y responde que no se confirme ningún día. Conviene que pase poco tiempo entre los dos pasos.
