# El MCP devuelve enteros los fragmentos de la base de conocimiento

Pedido por: Buffalo AI (checklist de repositorios, apartado «MCP del proyecto»: se le puede preguntar a la base de conocimiento del asistente y devuelve completo lo que encuentra, siempre en solo lectura).

## Qué se cambió

- `consultar_rag` devuelve enteros los fragmentos que encuentra la búsqueda, además de la respuesta redactada.
- `ver_documentos_rag` abre cualquier fragmento entero por su id.
- Todas las consultas a la base de datos del MCP van ahora en modo de solo lectura.

## Por qué

El chat web y el agente de voz consultan la base de conocimiento del despacho (850 fragmentos de su web, en 12 categorías) antes de responder muchas preguntas. Desde el MCP no se podía ver qué encuentra esa búsqueda ni leer un fragmento entero, y Buffalo necesita revisarlo.

## Antes

- `consultar_rag` solo devolvía la respuesta que redacta un modelo de OpenAI con los 10 fragmentos encontrados. Los fragmentos no se veían.
- `ver_documentos_rag` daba el recuento por categoría y, de cada fragmento, solo los primeros 300 caracteres. No había forma de leer uno entero.
- Las consultas del MCP usaban la conexión normal a la base de datos: solo hacían lecturas, pero la base no lo impedía.

## Ahora

- `consultar_rag` busca igual que la herramienta `sistema_rag` de la IA: el mismo modelo de vectores, la misma tabla y el mismo orden. Con 10 resultados, que es lo que pide por defecto, devuelve los mismos fragmentos que recibe la IA, enteros, con su id, su categoría y su distancia a la pregunta (0 = idéntico). También devuelve la respuesta de `sistema_rag`, que es lo que lee la IA del chat y de voz.
- Con `solo_fragmentos` no redacta la respuesta: es más barato. Con `resultados` se piden menos fragmentos (de 1 a 10). Una categoría que no existe da un error claro (antes se ignoraba y se buscaba en todas).
- `ver_documentos_rag` da el total además del recuento por categoría. Por categoría enseña el tamaño de cada fragmento y, con `id`, el fragmento entero.
- Todas las consultas SQL del MCP van en una transacción de solo lectura que se deshace al terminar: si alguna intentara escribir, la base de datos la rechazaría. La única escritura que queda es el registro del coste de OpenAI de cada pregunta al RAG, como antes.
- Lo que reciben el chat web y el agente de voz no cambia.
- Cada pregunta cuesta una fracción de céntimo de OpenAI.

## Cómo comprobarlo

1. Con el MCP «Elías y Muñoz» conectado a la versión desplegada, pide «consulta en el RAG, solo los fragmentos: ¿qué procedimientos civiles tramitáis, como un proceso monitorio o un juicio cambiario?». Entre los primeros resultados debe salir el fragmento de la categoría `procedimientos-judiciales` que empieza por «- k) Proceso monitorio» y sigue con «- l) Juicio cambiario», con todo su texto.
2. Copia su id y pide «enséñame entero el fragmento del RAG con id …». `ver_documentos_rag` debe devolver exactamente el mismo texto y el mismo número de caracteres.
3. Pide «¿cuántos fragmentos tiene la base de conocimiento?». Debe dar 850 en total (el 10/12/2026), con el recuento por categoría.
4. Repite la pregunta 1 sin «solo los fragmentos»: además de los fragmentos llega `respuesta_sistema_rag`, la respuesta que habría recibido la IA.
