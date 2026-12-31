/**
 * Convierte un error técnico en una incidencia que se entiende: qué ha pasado, qué hacer, a quién afecta y desde
 * cuándo. Es el cuerpo que espera el CRM de Buffalo (webhook de incidencias).
 *
 * Archivo común de los proyectos de Buffalo: es igual en todos y no importa nada. Lo propio de cada proyecto
 * (qué deja de funcionar cuando falla cada pieza) va aparte, en su lista de reglas (`IncidentRule[]`).
 * Los textos están escritos a mano, sin IA: el aviso tiene que salir también cuando lo que falla es la IA.
 */

/** total: no funciona nada · parcial: falla una parte · conversacion: solo una · ninguna: nadie lo ha notado. */
export type Afectacion = "total" | "parcial" | "conversacion" | "ninguna";

export interface IncidentFields {
  error: string;
  explicacion: string;
  posible_solucion: string;
  afectacion: Afectacion;
  afectacion_detalle: string;
}

/** Qué significa un fallo en este proyecto. Se usa la primera regla que encaja con el origen y con el mensaje. */
export interface IncidentRule {
  origen?: RegExp;
  mensaje?: RegExp;
  /** Qué ha dejado de funcionar, en una frase sin punto final. */
  que: string;
  afectacion: Afectacion;
  /** A quién afecta, en una frase sin punto final. */
  quien: string;
  /** Con quién se estaba hablando al fallar (OpenRouter, Redis...). Aparece en el motivo y en la solución. */
  servicio?: string;
  /** Motivo, cuando la regla ya lo sabe. Si falta, se deduce del mensaje. */
  motivo?: string;
  /** Qué hacer. Si la regla no trae motivo, se añade a la solución que corresponde a la causa. */
  solucion?: string;
}

interface Cause {
  test: RegExp;
  motivo: (servicio: string) => string;
  solucion: (servicio: string) => string;
}

// De lo más concreto a lo más general: se usa la primera que encaja. Los textos los lee gente que no programa:
// el motivo, sin jerga; la solución empieza por quién la puede hacer.
const CAUSES: Cause[] = [
  {
    test: /WRONGPASS|NOAUTH/,
    motivo: () => "Redis no deja entrar al sistema porque la contraseña no es correcta",
    solucion: () =>
      "Equipo técnico: comprobar en Dokploy que la contraseña de Redis es la misma que la de REDIS_URL y volver a desplegar.",
  },
  {
    test: /password authentication failed|28P01/i,
    motivo: () =>
      "la base de datos no deja entrar al sistema porque el usuario o la contraseña no son correctos",
    solucion: () =>
      "Equipo técnico: comprobar en Dokploy que el usuario y la contraseña de la base de datos son los de la variable de conexión.",
  },
  {
    test: /too many (clients|connections)|remaining connection slots|53300/i,
    motivo: () =>
      "hay demasiadas conexiones abiertas a la vez con la base de datos y no admite más",
    solucion: () =>
      "Equipo técnico: reiniciar la aplicación en Dokploy y revisar qué deja conexiones abiertas.",
  },
  {
    test: /ENOSPC|no space left|disk full|53100/i,
    motivo: () => "el servidor se ha quedado sin espacio en el disco",
    solucion: () => "Equipo técnico: liberar espacio en el servidor.",
  },
  {
    test: /(relation|column|table) .*does not exist|no existe la (relación|columna)|42P01|42703/i,
    motivo: () =>
      "a la base de datos le falta una parte que la última versión del programa necesita",
    solucion: () =>
      "Equipo técnico: comprobar que las migraciones de la última versión se han aplicado.",
  },
  {
    test: /ENOTFOUND|EAI_AGAIN/,
    motivo: (s) =>
      `el sistema busca ${s} en la red y no aparece: puede que no esté en marcha o que la dirección esté mal puesta`,
    solucion: (s) =>
      `Equipo técnico: comprobar que ${s} está en marcha y que la dirección configurada es correcta.`,
  },
  {
    test: /ECONNREFUSED/,
    motivo: (s) =>
      `el sistema intenta conectar con ${s} y no le abre la puerta: lo más probable es que no esté en marcha o se esté reiniciando`,
    solucion: (s) =>
      `Equipo técnico: comprobar que ${s} está en marcha y, si no, reiniciar el servicio.`,
  },
  {
    test: /insufficient_quota|credit_balance|insufficient credits|(spend|usage)_limit|\bbilling\b|\bsaldo\b|\b402\b|quota/i,
    motivo: (s) => `la cuenta de ${s} se ha quedado sin saldo o ha llegado a su límite de gasto`,
    solucion: (s) =>
      `Quien tenga acceso a la cuenta de ${s}: entrar y recargar saldo o subir el límite de gasto.`,
  },
  {
    test: /not configured|missing credentials|no configurad[ao]|falta la variable|no recipients|sin destinatarios/i,
    motivo: () => "falta por rellenar un dato de configuración en el servidor",
    solucion: () =>
      "Equipo técnico: añadir en Dokploy la variable que indica el error y volver a desplegar.",
  },
  {
    test: /\b40[13]\b|EAUTH|invalid login|\b535\b|unauthorized|forbidden|invalid api key|credenciales rechazadas/i,
    motivo: (s) =>
      `${s} no acepta la clave de acceso del sistema: puede estar cambiada, caducada o sin permiso`,
    solucion: (s) =>
      `Equipo técnico: revisar en Dokploy la clave de ${s} y, si hace falta, crear una nueva.`,
  },
  {
    test: /\b429\b|rate.?limit|too many requests/i,
    motivo: (s) =>
      `el sistema ha hecho demasiadas peticiones seguidas y ${s} le ha pedido que espere`,
    solucion: (s) =>
      `Suele arreglarse solo en unos minutos. Si sigue, el equipo técnico debe revisar los límites de la cuenta de ${s}.`,
  },
  {
    test: /ETIMEDOUT|ESOCKET|time(d)?.?out|\baborted\b|no respondió|greeting never received|\b408\b/i,
    motivo: (s) => `${s} ha tardado demasiado en contestar y el sistema ha dejado de esperar`,
    solucion: (s) =>
      `Suele ser algo pasajero. Si se repite, el equipo técnico debe comprobar el estado de ${s}.`,
  },
  {
    test: /ECONNRESET|EPIPE|terminating connection|socket (closed|hang up)|connection (terminated|closed)|fetch failed|unable to connect|connection error/i,
    motivo: (s) => `se ha cortado la conexión con ${s} a mitad`,
    solucion: (s) =>
      `Suele ser algo pasajero. Si se repite, el equipo técnico debe comprobar el estado de ${s}.`,
  },
  {
    test: /\b5\d\d\b/,
    motivo: (s) => `${s} tiene una avería por su lado, no es un fallo de nuestro sistema`,
    solucion: (s) =>
      `Esperar unos minutos. Si sigue, el equipo técnico debe mirar si ${s} ha anunciado una avería.`,
  },
  {
    test: /\b404\b/,
    motivo: (s) => `${s} dice que no existe lo que se le ha pedido`,
    solucion: () =>
      "Equipo técnico: revisar que la dirección, el identificador o la plantilla configurados siguen existiendo.",
  },
  {
    test: /\b4(00|13|22)\b/,
    motivo: (s) => `${s} ha rechazado los datos que se le han enviado porque algo no es válido`,
    solucion: () => "Equipo técnico: mirar en el error qué dato rechaza y corregirlo en el código.",
  },
  {
    test: /failed query|violates|duplicate key|invalid input syntax/i,
    motivo: () => "la base de datos no ha podido guardar o leer un dato",
    solucion: () => "Equipo técnico: buscar en el registro del servidor la consulta que falla.",
  },
  {
    test: /JSON|unexpected (token|end)/i,
    motivo: (s) => `${s} ha enviado una respuesta incompleta o que no se puede leer`,
    solucion: () =>
      "Suele ser puntual. Si se repite, el equipo técnico debe revisar qué respuesta llega.",
  },
];

// Qué es cada programa que nombran los textos. Se añade al final, una vez, para quien no lo conozca.
const GLOSSARY: readonly [name: string, meaning: string][] = [
  ["Redis", "el programa que guarda los mensajes mientras esperan respuesta"],
  ["OpenRouter", "la empresa que nos da acceso a la inteligencia artificial"],
  ["OpenAI", "la empresa de la inteligencia artificial que usa el sistema"],
  ["Retell", "la plataforma de las llamadas con voz de IA"],
  ["ElevenLabs", "el servicio que convierte el texto en voz"],
  ["Qdrant", "el buscador de la información que consulta la IA"],
  ["FFmpeg", "el programa que prepara los audios"],
  ["Nager.Date", "la web de donde sale el calendario de festivos"],
  ["MCP", "la conexión con la que el equipo consulta los datos desde su asistente de IA"],
  ["Dokploy", "el panel donde se gestiona el servidor"],
];

const withGlossary = (text: string, alreadyExplained = "") =>
  [
    text,
    ...GLOSSARY.filter(([name]) => text.includes(name) && !alreadyExplained.includes(name)).map(
      ([name, meaning]) => `(${name} es ${meaning}.)`
    ),
  ].join(" ");

const UNKNOWN_SERVICE = "el servicio externo";
const MAX_ERROR_CHARS = 2000;

// «de el proveedor» → «del proveedor»: los textos se montan por piezas.
const contract = (text: string) => text.replace(/\bde el\b/g, "del").replace(/\ba el\b/g, "al");

const digits = (text: string) => text.match(/\d/g)?.length ?? 0;

/**
 * El error tal cual, sin datos personales ni partes que cambien en cada repetición (el CRM agrupa por este texto):
 * emails, teléfonos, DNI, identificadores, fechas y horas pasan a «…». Se conservan los códigos HTTP, los puertos y
 * los códigos de error de los proveedores.
 */
export function cleanError(raw: unknown): string {
  return (
    String(raw)
      // Drizzle añade a cada error los valores de la consulta: mensajes, nombres y teléfonos de clientes.
      .replace(/\s*\n?params:[\s\S]*$/i, "")
      // Un JSON ilegible llega citado dentro del error, y puede ser lo que escribió el cliente.
      .replace(/(Unexpected token)[\s\S]*?(is not valid JSON)/, "$1 … $2")
      // Postgres cita el valor que no acepta.
      .replace(/(invalid input syntax for type [\w ]+: )"[^"]*"/i, '$1"…"')
      .replace(/(Key \([^)]*\)=)\([^)]*\)/g, "$1(…)")
      .replace(/("?fbtrace_id"?\s*[:=]\s*)"?[\w-]+"?/gi, "$1…")
      .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, "$1 …")
      .replace(/([?&](?:token|key|apikey|api_key|secret)=)[^&\s"]+/gi, "$1…")
      .replace(/:\/\/[^\s/@]+@/g, "://…@")
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "…")
      .replace(/\b(sk|key|whsec|pk)[-_][\w-]{8,}/g, "…")
      // Identificadores largos con números (llamadas, mensajes, UUID).
      .replace(/[\w-]{16,}/g, (word) => (digits(word) >= 4 ? "…" : word))
      .replace(/\b\d{1,2}:\d{2}:\d{2}(\.\d+)?Z?\b/g, "…")
      .replace(/\b[XYZ]\d{7}[A-Z]\b/gi, "…")
      // Teléfonos, DNI, fechas e IP. Se respetan los códigos de Meta: (#131030) o "code":131030.
      .replace(
        /(?<!#\d*)(?<!"(?:code|error_subcode)":\s*\d*)(?<![\d.])\+?\d(?:[\d .-]{5,}\d|\d{4,})[A-Z]?/g,
        "…"
      )
      .trim()
      .slice(0, MAX_ERROR_CHARS)
  );
}

// Una conexión rechazada puede llegar sin texto (AggregateError) y con la razón solo en `code`.
const errorText = (error: Error) =>
  error.message || (error as { code?: string }).code || String(error);

/** Mensaje de un error con su causa. Drizzle deja la razón verdadera (conexión, columna...) en `cause`. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? errorText(error.cause) : "";
  const isQuery = error.message.startsWith("Failed query");
  if (!cause) return isQuery ? "Failed query" : errorText(error);
  return isQuery ? `Failed query: ${cause}` : `${error.message} (causa: ${cause})`;
}

// ─── Desde cuándo y a cuántos ────────────────────────────────────────────

// Pasado este tiempo sin repetirse, el mismo fallo cuenta como uno nuevo.
const EPISODE_GAP_MS = 3 * 60 * 60 * 1000;
const MAX_EPISODES = 200;
// Un fallo «de una conversación» que ya alcanza a este número de ellas es de una parte del sistema.
const WIDESPREAD_FROM = 3;

export interface Episode {
  since: number;
  last: number;
  count: number;
  people: ReadonlySet<string>;
  /** Este fallo ha tocado una conversación que aún no estaba en la racha. */
  isNewReach: boolean;
}

// En memoria, por proceso: tras un reinicio, «desde» es el primer fallo visto desde el arranque.
const episodes = new Map<string, Episode>();

/** Apunta un fallo y devuelve su racha: desde cuándo, cuántas veces y a cuántas personas. */
export function trackEpisode(key: string, person?: string | null, now = Date.now()): Episode {
  const previous = episodes.get(key);
  const isSame = previous !== undefined && now - previous.last < EPISODE_GAP_MS;
  const people = new Set(isSame ? previous.people : []);
  const isNewReach = person ? !people.has(person) : people.size === 0;
  if (person) people.add(person);
  const episode: Episode = {
    since: isSame ? previous.since : now,
    last: now,
    count: isSame ? previous.count + 1 : 1,
    people,
    isNewReach,
  };
  episodes.delete(key);
  episodes.set(key, episode);
  if (episodes.size > MAX_EPISODES) {
    const oldest = episodes.keys().next().value;
    if (oldest !== undefined) episodes.delete(oldest);
  }
  return episode;
}

/** Cuántas conversaciones ha tocado: personas distintas si se sabe quiénes son; si no, veces. */
const reach = (episode: Episode) => episode.people.size || episode.count;

/** Olvida las rachas. Solo para los tests. */
export const resetEpisodes = () => episodes.clear();

const madridTime = (at: number) =>
  new Date(at).toLocaleString("es-ES", {
    timeZone: "Europe/Madrid",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function describeReach(episode: Episode): string {
  const since = `Desde el ${madridTime(episode.since)} (hora de Madrid)`;
  if (episode.count === 1) return `${since}.`;
  const people = episode.people.size > 1 ? `, ${episode.people.size} clientes` : "";
  return `${since}: ${episode.count} fallos${people}.`;
}

// ─── La incidencia ───────────────────────────────────────────────────────

const FALLBACK_RULE: IncidentRule = {
  que: "Ha fallado una parte del sistema que aún no tiene explicación propia",
  afectacion: "parcial",
  quien: "Sin determinar",
};

interface IncidentInput {
  origen: string;
  mensaje: string;
  episode: Episode;
  rules: readonly IncidentRule[];
  /** Texto fijo para `error`, cuando muchos errores distintos son el mismo problema. */
  errorFijo?: string;
}

const findRule = ({ origen, mensaje, rules }: IncidentInput) =>
  rules.find((r) => (r.origen?.test(origen) ?? true) && (r.mensaje?.test(mensaje) ?? true));

/** true justo cuando un fallo que era de una conversación alcanza a varias: hay que contarlo aunque ya se avisara. */
export const becameWidespread = (input: IncidentInput) =>
  findRule(input)?.afectacion === "conversacion" &&
  input.episode.isNewReach &&
  reach(input.episode) === WIDESPREAD_FROM;

/** Monta los campos de la incidencia que espera el CRM, sin `client_id`. */
export function buildIncident(input: IncidentInput): IncidentFields {
  const { origen, mensaje, episode, errorFijo } = input;
  const rule = findRule(input) ?? FALLBACK_RULE;
  const service = rule.servicio ?? UNKNOWN_SERVICE;
  const cause = rule.motivo ? undefined : CAUSES.find((c) => c.test.test(mensaje));
  const reason =
    rule.motivo ?? cause?.motivo(service) ?? "todavía no se sabe, hay que investigarlo";
  // El dato que buscará un técnico: el código o la palabra del error que delata el motivo.
  const clue = cause && cleanError(mensaje.match(cause.test)?.[0] ?? "");
  const steps = [cause?.solucion(service), rule.solucion].filter(Boolean).join(" ");
  const isWidespread = rule.afectacion === "conversacion" && reach(episode) >= WIDESPREAD_FROM;
  const detail = errorFijo ? ` Último error: ${cleanError(mensaje).slice(0, 300)}` : "";

  const explicacion = withGlossary(
    contract(`${rule.que}. Por qué: ${reason}${clue ? ` (código técnico: ${clue})` : ""}.`)
  );

  return {
    error: errorFijo ?? cleanError(`${origen}: ${mensaje}`),
    explicacion,
    posible_solucion: withGlossary(
      contract(steps) || "Equipo técnico: buscar el error en el registro del servidor a esa hora.",
      explicacion
    ),
    afectacion: isWidespread ? "parcial" : rule.afectacion,
    afectacion_detalle: `${rule.quien}. ${describeReach(episode)}${detail}`,
  };
}
