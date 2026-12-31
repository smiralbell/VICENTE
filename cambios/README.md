# Registro de cambios

Aquí se explica, en lenguaje sencillo, todo lo que va cambiando en el sistema de IA de G. Elías y Muñoz Abogados (el panel, el chat web, los agentes de voz, la base de conocimiento y el MCP): qué se cambió, cuándo y por qué. Lo puede leer cualquiera, aunque no sepa programar.

- `docs/` y el `README.md` cuentan cómo es el sistema hoy; `cambios/` cuenta cómo ha llegado hasta ahí.
- El MCP de socios lo sirve con la herramienta `ver_cambios` (el de la versión que está en marcha).

## Cambios

El más reciente arriba, una línea por cambio.

- 31/12/2026 · [Las incidencias dicen qué ha pasado, a quién afecta y qué hacer](2026-12-31-incidencias-claras.md): el mismo fallo es una sola incidencia, sin datos de clientes, y avisan fallos que antes no avisaban.
- 30/12/2026 · [La IA usa un solo criterio para saber qué casos lleva el despacho](2026-12-30-criterio-unico-de-casos.md): la columna, el chat y los agentes de voz descartan los mismos asuntos, ahora también jubilación, pensiones y paro.
- 21/12/2026 · [Si la IA falla, contesta un respaldo y el despacho recibe igualmente el aviso](2026-12-21-avisos-si-falla-la-ia.md): OpenRouter atiende si OpenAI no responde y, si fallan los dos, el chat guarda el mensaje y pide el teléfono, las llamadas sin analizar se envían para revisarlas y las incidencias dicen la causa.
- 15/12/2026 · [María oye las respuestas cortas y avisar a un abogado es más rápido](2026-12-15-maria-oye-respuestas-cortas.md): ya no se pierden los «sí» y los «no», pregunta siempre si la persona es cliente y el aviso al abogado no deja a nadie esperando.
- 15/12/2026 · [María empieza por el nombre y las llamadas tienen menos esperas](2026-12-15-voz-nombre-en-el-saludo.md): el nombre va en el saludo, se consulta menos la base de conocimiento, los 50 euros no se pagan en la llamada y no se registra nada sin haberlos dicho.
- 14/12/2026 · [Registrar la solicitud es más rápido y el chat ya no envía correos repetidos](2026-12-14-solicitud-rapida-sin-duplicados.md): la IA confirma en cuanto el caso está guardado y el correo sale justo después; en el chat, el mismo caso registrado dos veces ya no manda dos correos.
- 12/12/2026 · [Los agentes de voz se repiten menos y confirman el nombre que ya tenían](2026-12-12-voz-sin-repeticiones.md): «le paso su caso a un abogado» se dice una sola vez y, con un número conocido, María pregunta «¿Hablo con…?».
- 11/12/2026 · [La IA valora también los leads que ya había](2026-12-11-valoracion-del-historico.md): «Caso» y «Según la IA» se rellenan para los leads anteriores, sin que salgan datos del servidor.
- 11/12/2026 · [Tres columnas nuevas en los leads: Caso, Según la IA y Según el despacho](2026-12-11-valoracion-de-casos-en-el-panel.md): la IA resume y valora cada caso y el despacho marca si lo acepta.
- 11/12/2026 · [Todos los correos al despacho llevan nombre y teléfono](2026-12-11-nombre-obligatorio-en-los-correos.md): la IA pide el nombre hasta 3 veces y, si la persona cuelga antes, el despacho recibe igualmente el aviso.
- 11/12/2026 · [La IA deja de agendar citas: registra la solicitud y un abogado llama](2026-12-11-la-ia-deja-de-agendar.md): el chat y los agentes de voz ya no ponen día ni hora.
- 10/12/2026 · [El MCP devuelve enteros los fragmentos de la base de conocimiento](2026-12-10-mcp-rag-fragmentos-enteros.md): `consultar_rag` enseña lo que encuentra la búsqueda, `ver_documentos_rag` abre un fragmento entero y el MCP solo puede leer.
- 10/12/2026 · [Registro de cambios en lenguaje sencillo](2026-12-10-registro-de-cambios.md): se crea esta carpeta y el MCP la sirve con `ver_cambios`.

## Cómo se añade un cambio

1. Crea `cambios/AAAA-MM-DD-nombre-claro.md`: la fecha del cambio y un nombre corto, en minúsculas y con guiones (por ejemplo, `2026-12-10-aviso-legal-primer-mensaje.md`).
2. Copia la plantilla de abajo y rellena los cinco apartados con frases cortas.
3. Añade una línea al principio de la lista de arriba: fecha, enlace y una frase.
4. Súbelo en el mismo commit que el cambio. Sin explicación, el cambio no está terminado.

Reglas:

- Un archivo por cambio.
- Los archivos antiguos no se editan ni se borran: si algo vuelve a cambiar, se crea otro.
- Sin datos personales de clientes (nombres, teléfonos, emails, conversaciones).
- `npm test` comprueba el nombre de cada archivo, sus apartados y que esté en esta lista, en orden.

Plantilla:

```markdown
# Título claro del cambio

Pedido por: quién lo pidió.

## Qué se cambió

El cambio, en una o dos frases.

## Por qué

El problema o la petición.

## Antes

Cómo se comportaba el sistema.

## Ahora

Cómo se comporta desde el cambio.

## Cómo comprobarlo

Los pasos para ver que funciona.
```
