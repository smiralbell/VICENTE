# La IA valora también los leads que ya había

Pedido por: G. Elías y Muñoz Abogados (reunión con Buffalo AI del 11/12/2026).

## Qué se cambió

Hay una tarea que rellena «Caso» y «Según la IA» de todos los leads anteriores al cambio, a partir de lo que escribieron en el formulario, sus conversaciones del chat y las transcripciones de sus llamadas. «Según el despacho» se queda en N/A.

## Por qué

Para que el despacho pueda revisar y marcar también los casos que ya tenía, y para tener desde el principio datos con los que comparar la IA.

## Antes

Los leads anteriores no tenían caso resumido ni valoración.

## Ahora

- La tarea la lanza Buffalo una vez desde el servidor, por tandas de 50 leads, con una clave que solo está en el servidor. La respuesta solo trae cifras (cuántos se valoraron, cuántos no tenían texto y cuántos fallaron): ningún dato de clientes sale del servidor.
- Usa el mismo modelo de OpenAI que el chat. Para unos 620 leads, el coste estimado es de menos de 1 euro; el coste real queda registrado en el apartado de costes.
- Solo valora los leads que aún no tienen valoración: se puede repetir sin duplicar nada. Si OpenAI falla en una tanda entera, para y abre una incidencia.

## Cómo comprobarlo

1. En el panel, los leads anteriores al 11/12/2026 deben tener «Caso» y «Según la IA» (o «—» si no había nada que valorar).
2. «Según el despacho» debe estar en N/A en todos ellos.
3. En el apartado de costes debe aparecer el gasto de OpenAI de ese día.
