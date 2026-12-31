// Qué deja de funcionar en el sistema del despacho cuando falla cada pieza, a quién afecta y qué hacer.
// Lo usa reportIncident para explicar la incidencia en el CRM de Buffalo. `origen` es su primer argumento;
// se usa la primera regla que encaja, así que lo concreto va antes que lo general.
// Un aviso nuevo necesita aquí su regla: scripts/test-incidencias.mjs falla si a un reportIncident le falta.
import type { IncidentRule } from "./incidentFormat";

// Errores que da la propia conexión con la base de datos (los de OpenAI, Retell y el correo llevan otro texto delante).
const SIN_BASE_DE_DATOS =
  /^(connect E|ECONNREFUSED|getaddrinfo|password authentication|sorry, too many|too many (clients|connections)|remaining connection slots|no pg_hba|timeout (exceeded|expired)|could not extend file)/i;
// El fallo es de la cuenta o del servidor de correo, no de un correo concreto: no sale ninguno.
const CORREO_CAIDO = /^Correo NO enviado.*(EAUTH|invalid login|missing credentials|\b535\b|ENOTFOUND|EAI_AGAIN|ECONNREFUSED)/i;
const CORREO = /^Correo NO enviado/;
const JSON_ILEGIBLE = /is not valid JSON|Unexpected (token|end)|Invalid body|JSON (input|Parse)/i;
const FALTA_VARIABLE = /^Falta la variable/;

const BASE = "la base de datos";
const SERVIDOR_CORREO = "el servidor de correo";
const IA = "OpenAI";
const CRM = "el CRM de Buffalo";
const UNA = "Afecta a la persona de esa conversación o llamada";
const PANEL = "Afecta a quien usa el panel del despacho. Los clientes no lo notan";
const NADIE = "Los clientes no lo notan";
const LLAMAR = "Buscar a la persona en el panel (Leads) y pedir al despacho que la llame.";

export const INCIDENT_RULES: readonly IncidentRule[] = [
  // ── Base de datos ──
  {
    origen: /^db\/conexion$/,
    que: "Se ha cortado una conexión con la base de datos",
    afectacion: "ninguna",
    quien: "El sistema abre otra conexión por su cuenta",
    servicio: BASE,
    solucion: "Si se repite, comprobar que la base de datos está en marcha.",
  },
  {
    mensaje: SIN_BASE_DE_DATOS,
    que: "El sistema no puede usar la base de datos, y sin ella no funciona casi nada",
    afectacion: "total",
    quien: "Afecta al chat de la web, a las llamadas, al formulario y al panel",
    servicio: BASE,
  },

  // ── Correos al despacho ──
  {
    mensaje: CORREO_CAIDO,
    que: "No sale ningún correo y el despacho no recibe los avisos de casos nuevos",
    afectacion: "parcial",
    quien: "Afecta a todas las personas que contactan. Sus casos siguen guardados en el panel",
    servicio: SERVIDOR_CORREO,
    solucion: "Mientras tanto, revisar en el panel los leads nuevos y avisar al despacho.",
  },
  {
    mensaje: CORREO,
    que: "El despacho no ha recibido el correo de un caso",
    afectacion: "conversacion",
    quien: UNA,
    servicio: SERVIDOR_CORREO,
    solucion: LLAMAR,
  },
  {
    origen: /^email\/registro$/,
    que: "Un correo no se ha apuntado en el historial de correos",
    afectacion: "ninguna",
    quien: "Solo falta en el historial. El envío del correo va aparte",
    servicio: BASE,
  },

  // ── Accesos y configuración ──
  {
    origen: /^webhook\/token$/,
    mensaje: /CRON_SECRET/,
    que: "Las tareas programadas del sistema no se ejecutan",
    afectacion: "parcial",
    quien: NADIE,
    servicio: "el servidor",
  },
  {
    origen: /^webhook\/token$/,
    mensaje: /\/api\/(web|chat)/,
    que: "El sistema rechaza lo que llega de la web del despacho",
    afectacion: "parcial",
    quien: "Afecta a quien usa el chat o el formulario de la web: su mensaje no llega",
    motivo: "la clave que usa la web no es la del servidor",
    solucion: "Comprobar en Dokploy la variable que indica el error y poner la misma clave en la web.",
  },
  {
    origen: /^webhook\/token$/,
    que: "El sistema rechaza lo que envían los agentes de voz",
    afectacion: "parcial",
    quien: "Afecta a todas las personas que llaman: el agente les atiende, pero su caso no se registra",
    motivo: "el token que usa Retell no es el del servidor",
    solucion: "Comprobar WEBHOOK_TOKEN en Dokploy y ponerlo igual en las direcciones de los agentes de Retell.",
  },

  // ── Inteligencia artificial ──
  {
    origen: /^openai$/,
    que: "La IA principal ha fallado y está contestando la de respaldo",
    afectacion: "ninguna",
    quien: "El chat y las llamadas siguen atendiéndose con normalidad",
    servicio: IA,
    solucion: "Arreglarlo pronto: si también falla el respaldo, el chat deja de contestar.",
  },
  {
    origen: /^(api\/chat|chat\/answer|api\/web\/chat)$/,
    mensaje: JSON_ILEGIBLE,
    que: "Ha llegado al chat un mensaje que no se puede leer",
    afectacion: "conversacion",
    quien: "Afecta solo a quien lo envió, si era una persona",
    motivo: "los datos venían incompletos o con otro formato",
    solucion: "Suele ser puntual. Si se repite, revisar el chat de la web.",
  },
  {
    origen: /^api\/chat$/,
    mensaje: /respondió (401|402|403|429|5\d\d)|no respondió|saldo/,
    que: "La IA del chat no contesta. El chat pide nombre y teléfono y avisa al despacho por correo",
    afectacion: "parcial",
    quien: "Afecta a todas las personas que escriben en el chat de la web",
    servicio: IA,
    solucion: "Atender desde el despacho los correos «Mensaje en el chat sin atender».",
  },
  {
    origen: /^(api\/chat|chat\/answer|api\/web\/chat)$/,
    que: "El chat de la web no ha podido contestar a una persona",
    afectacion: "conversacion",
    quien: UNA,
    servicio: IA,
    solucion: "Mirar la conversación en el panel y, si dejó su teléfono, llamarla.",
  },
  {
    origen: /^chat\/offline$/,
    que: "El despacho no ha recibido el aviso de un mensaje del chat sin atender",
    afectacion: "conversacion",
    quien: UNA,
    servicio: SERVIDOR_CORREO,
    solucion: "Mirar la conversación en el panel y, si dejó su teléfono, llamarla.",
  },
  {
    origen: /^chat\/tools$/,
    que: "La IA del chat no ha podido completar una acción (consultar un dato o registrar el caso)",
    afectacion: "conversacion",
    quien: UNA,
    servicio: BASE,
    solucion: "Mirar la conversación en el panel y, si falta registrar el caso, avisar al despacho.",
  },
  {
    origen: /^api\/rag$/,
    que: "El agente de voz no ha podido consultar la información del despacho",
    afectacion: "conversacion",
    quien: "Afecta a quien estaba en la llamada: la llamada sigue, pero sin ese dato",
    servicio: IA,
  },
  {
    origen: /^valoracion$|^api\/admin\/valorar-historico$/,
    que: "Un caso se ha quedado sin el resumen y la valoración de la IA",
    afectacion: "ninguna",
    quien: `En el panel faltan «Caso» y «Según la IA». ${NADIE}`,
    servicio: IA,
  },
  {
    origen: /^usage$/,
    mensaje: /^Sin tarifa/,
    que: "Se usa un modelo de IA sin precio apuntado y su coste no se calcula",
    afectacion: "ninguna",
    quien: "Solo faltan esos costes",
    motivo: "falta su tarifa en el código",
    solucion: "Añadir en lib/usage.ts la tarifa del modelo que indica el error.",
  },
  {
    origen: /^usage$/,
    que: "No se ha guardado el coste de una petición a la IA",
    afectacion: "ninguna",
    quien: "Solo faltan esos costes",
    servicio: BASE,
  },

  // ── Casos y llamadas ──
  {
    origen: /^(api\/(agendar|solicitud|derivar)|retell\/(inbound|call-result))$/,
    mensaje: JSON_ILEGIBLE,
    que: "Retell ha enviado unos datos que no se pueden leer",
    afectacion: "conversacion",
    quien: "Afecta a una llamada: puede faltar su caso en el panel",
    motivo: "los datos venían incompletos o con otro formato",
    solucion: "Buscar en Retell la llamada de esa hora y comprobar que el caso está en el panel.",
  },
  {
    origen: /^api\/derivar$/,
    mensaje: /sin teléfono/,
    que: "El agente de voz iba a avisar a un abogado sin tener el teléfono del cliente",
    afectacion: "conversacion",
    quien: "Afecta a quien estaba en la llamada. La IA le pide el teléfono y vuelve a intentarlo",
    motivo: "la llamada llegó sin número, por ejemplo oculto",
    solucion: "Comprobar en el panel que el caso acabó registrado.",
  },
  {
    origen: /^(api\/)?derivar$/,
    que: "No se ha podido avisar a un abogado del caso de un cliente",
    afectacion: "conversacion",
    quien: UNA,
    servicio: BASE,
    solucion: LLAMAR,
  },
  {
    origen: /^(api\/(solicitud|agendar)|solicitud)$/,
    que: "Una solicitud de consulta no se ha registrado bien",
    afectacion: "conversacion",
    quien: UNA,
    servicio: BASE,
    solucion: "Comprobar en el panel si el caso está guardado y pedir al despacho que llame a la persona.",
  },
  {
    origen: /^llamada-sin-terminar$/,
    que: "El despacho no ha recibido el aviso de una llamada que se cortó antes de registrar el caso",
    afectacion: "conversacion",
    quien: UNA,
    servicio: SERVIDOR_CORREO,
    solucion: LLAMAR,
  },
  {
    origen: /^retell\/inbound$/,
    que: "Una llamada ha entrado sin poder consultar los datos de quien llama",
    afectacion: "conversacion",
    quien: "Afecta a quien llama: el agente le atiende, pero no le reconoce",
    servicio: BASE,
  },
  {
    origen: /^(retell\/call-result|callFlows)$/,
    que: "Una llamada ha terminado, pero no se ha podido completar su registro",
    afectacion: "conversacion",
    quien: `${UNA}: puede faltar el resumen, la cita o el aviso al despacho`,
    servicio: "Retell, la IA o la base de datos",
    solucion: "Revisar la llamada en el panel y, si falta algo, avisar al despacho.",
  },
  {
    origen: /^outbound$/,
    que: "Alguien ha rellenado el formulario de la web y la IA no le ha podido llamar",
    afectacion: "conversacion",
    quien: "Afecta a la persona que rellenó el formulario",
    servicio: "Retell",
    solucion: LLAMAR,
  },
  {
    origen: /^(api\/web\/formulario|api\/outbound)$/,
    que: "Un formulario de la web no se ha podido procesar",
    afectacion: "conversacion",
    quien: "Afecta a la persona que lo rellenó, y puede que su caso no esté en el panel",
    servicio: BASE,
    solucion: "Buscar el formulario en la web del despacho y llamar a la persona.",
  },

  // ── Panel, tickets y consultas internas ──
  {
    origen: /^db\/ajustes$/,
    que: "No se han podido leer los ajustes del panel y la IA sigue encendida por defecto",
    afectacion: "parcial",
    quien: "Afecta solo si el despacho la había apagado: contestará igualmente",
    servicio: BASE,
  },
  {
    origen: /^api\/webhook-(offwork|system)$/,
    que: "No se ha guardado un cambio en los ajustes del panel (encender, apagar u horario de la IA)",
    afectacion: "parcial",
    quien: "Afecta al despacho: la IA sigue como estaba",
    servicio: BASE,
    solucion: "Volver a cambiarlo en el panel y comprobar que se queda guardado.",
  },
  {
    origen: /^api\/leads\//,
    que: "No se ha podido guardar o cargar un dato de un lead en el panel",
    afectacion: "conversacion",
    quien: `Afecta a quien usaba ese lead en el panel. ${NADIE}`,
    servicio: BASE,
    solucion: "Volver a intentarlo en el panel.",
  },
  {
    origen: /^api\/tickets\/\[id\]$/,
    que: "No se ha podido abrir o borrar un ticket en el panel",
    afectacion: "ninguna",
    quien: `Afecta solo a ese ticket. ${NADIE}`,
    servicio: CRM,
    solucion: "Volver a intentarlo en el panel.",
  },
  {
    origen: /^api\/tickets$/,
    que: "La página de tickets ha fallado y puede que un ticket no haya llegado a Buffalo",
    afectacion: "parcial",
    quien: PANEL,
    servicio: CRM,
    solucion: "Mirar los tickets del panel y comprobar que están también en el CRM.",
  },
  {
    origen: /^webhooks\/buffalo-tickets$/,
    que: "Una respuesta de Buffalo a un ticket no ha llegado al panel",
    afectacion: "parcial",
    quien: `Afecta a quien espera respuesta a un ticket. ${NADIE}`,
    servicio: BASE,
  },
  {
    origen: /^(api\/mcp|mcp\/costes-retell)$/,
    que: "Ha fallado una consulta interna con el MCP",
    afectacion: "ninguna",
    quien: "Solo lo nota la persona que consultaba",
    servicio: "la base de datos o Retell",
  },
  {
    origen: /^interfaz/,
    que: "Una pantalla del panel ha dado error",
    afectacion: "parcial",
    quien: PANEL,
    servicio: "el panel",
    solucion: "Recargar la página. Si sigue, revisar la pantalla que indica el error.",
  },
  {
    mensaje: FALTA_VARIABLE,
    que: "Una parte del sistema no funciona porque falta un dato de configuración",
    afectacion: "parcial",
    quien: "Depende de la variable que indica el error",
    servicio: "el servidor",
  },
];
