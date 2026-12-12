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
| `derivar_interno` | Sin cambios. |
| `sistema_rag` | Desde el 12/12, mensaje durante la ejecución con texto fijo (Static Sentence) «Un momento, por favor.», en vez de Prompt «hmm,okey,vale,uh-huh» (improvisaba «voy a revisar la información…»). |
| `end_call` | Sin cambios. |

En OUTBOUND, desde el 12/12, «Agent Handbook» sin «Natural Filler Words», «Echo Verification» ni «Speech Normalization»: metían muletillas en inglés, repetían el nombre y leían los números al estilo inglés.

Variable dinámica `{{huecos_libres}}`: el código ya no la envía. Los prompts nuevos no la usan.

### `registrar_solicitud`

- Tipo: custom. Método: POST. Parámetros como `form` (no «args at root»), igual que `agendar_consulta`.
- URL: `https://eliasymunoz.buffaloia.com/api/solicitud?token=` + el mismo token que lleva hoy `agendar_consulta` (cópialo de su URL en el panel; no lo pegues en ningún archivo ni mensaje).
- Mensaje durante la ejecución: texto fijo «Un momento, por favor, voy a registrar su consulta.» (static_text), hablar durante y después de la ejecución.
- Timeout: 120000 ms, sin reintentos (como las demás).
- Descripción:

> Registra la solicitud de consulta para que un abogado revise el caso y llame al cliente. NO agenda ninguna cita ni fecha. Úsala una sola vez por llamada, cuando el cliente haya aceptado el coste y tengas su nombre (o se haya negado a darlo tras pedírselo 3 veces). Si responde que falta el nombre, pídeselo y vuelve a usarla.

- Parámetros (INBOUND):

| Nombre | Tipo | Descripción |
|---|---|---|
| `name` | string | Nombre y apellidos del cliente. Si tras pedirlo 3 veces no lo da, «No lo ha facilitado». Nunca «cliente», «sin nombre» ni «pendiente». |
| `phone` | string | Teléfono del cliente confirmado en la llamada. |
| `email` | string | Solo si el cliente lo menciona. |
| `summaryCase` | string | Resumen del caso con lo que ha contado el cliente. Si lo dijo, su preferencia de día, hora o modalidad. En un cambio de cita, empieza por «CAMBIO DE CITA:». |
| `source` | const | `{{source}}` |

Obligatorios: `name`, `phone`, `summaryCase`.

- Parámetros (OUTBOUND): los mismos, salvo `phone`, que es const `{{phone}}`.

## Qué responde la herramienta

- Registrada: «Solicitud registrada. … No confirmes ningún día ni hora: todavía no hay cita, la acordará el abogado.» El despacho recibe el correo «NUEVA SOLICITUD DE CONSULTA».
- Sin nombre: pide el nombre con amabilidad, como mucho 3 veces; luego se usa «No lo ha facilitado» y el correo dice «Se le ha pedido el nombre 3 veces y no ha querido darlo».
- Si la persona cuelga después de contar su caso y antes de registrarlo, el despacho recibe igualmente el correo «LLAMADA SIN TERMINAR» con el teléfono y el caso (lo decide la auditoría de la llamada, al terminar).

## Orden de los pasos

1. Ejecutar la migración `sql/2026-12-11-lead-valoracion.sql` en la base de producción.
2. Desplegar el código.
3. Copia de seguridad de los dos agentes (arriba).
4. Cambiar prompt y herramientas de INBOUND y OUTBOUND y publicar.
5. Probar en el panel de Retell con texto (céntimos). Las llamadas reales las hacen Santi o Sergi.

Entre el paso 2 y el 4 los agentes siguen con el prompt antiguo: ofrecerán horas, pero `agendar_consulta` ya no guarda la cita y responde que no se confirme ningún día. Conviene que pase poco tiempo entre los dos pasos.
