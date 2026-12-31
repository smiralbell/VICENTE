import { reportIncident } from "../incidents";
import { query } from "../db";
import { requireEnv } from "../env";
import { chatCompletion, createEmbedding, type ToolDefinition } from "../openai";
import { validatePhone } from "../phone";
import { handleDerivar } from "../derivar";
import { ASK_NAME, NAME_REFUSED, NOMBRE_MAX_INTENTOS, emailOrFromSummary, isRealName, knownContact, pickEmail, pickName } from "../leadData";
import { anularCitaSolicitada } from "../citas";
import { registrarSolicitud } from "../solicitud";
import { TOOL_DESCRIPTIONS } from "./prompt";
import { describeChatDatos, getChatDatos, saveChatDatos } from "./datos";

const VECTORS_TABLE = "eliasymunozabogados_vectors";
// Fragmentos que recibe la IA en cada consulta a la base de conocimiento.
export const RAG_TOP_K = 10;

const RAG_SYSTEM_PROMPT =
  "You are an assistant for question-answering tasks. Use the following pieces of retrieved context to answer the question.\n" +
  "It is mandatory that you always use the retrieved context to answer.\n" +
  "If you don't know the answer, just say that you don't know, don't try to make up an answer.\n" +
  "----------------\nContext: ";

export const CATEGORIES = [
  "equipo",
  "derecho-laboral",
  "derecho-de-familia",
  "derecho-civil",
  "derecho-mercantil",
  "derecho-penal",
  "accidentes-de-trafico",
  "reclamacion-de-cantidad",
  "indemnizaciones",
  "defectos-de-la-construccion",
  "derecho-inmobiliario",
  "procedimientos-judiciales",
] as const;

// Definiciones de herramientas para OpenAI, con las mismas descripciones que en n8n.
export const CHAT_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "sistema_rag",
      description: TOOL_DESCRIPTIONS.sistema_rag,
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "La consulta del cliente" },
          category: { type: "string", enum: [...CATEGORIES], description: "La categoría correspondiente" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "registrar_solicitud",
      description: TOOL_DESCRIPTIONS.registrar_solicitud,
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: `Nombre del cliente, o cadena vacía si no se conoce. Si después de pedírselo ${NOMBRE_MAX_INTENTOS} veces no quiere darlo, «${NAME_REFUSED}».`,
          },
          phone: { type: "string", description: "Teléfono del cliente. Obligatorio." },
          email: { type: "string", description: "Email del cliente, o cadena vacía si no se conoce" },
          summaryCase: { type: "string", description: "Resumen del caso con toda la información relevante para el abogado" },
        },
        required: ["phone", "summaryCase"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "anular_cita",
      description:
        "Usa anular_cita cuando el cliente pida anular o cancelar una cita que ya tenía, sin pedir otra. " +
        "Si quiere cambiarla de día u hora no la uses: usa registrar_solicitud y di en summaryCase que quiere cambiar su cita; el despacho le llamará para acordar el nuevo día. " +
        "Necesitas su teléfono y su nombre.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Nombre del cliente" },
          phone: { type: "string", description: "Teléfono del cliente" },
          email: { type: "string", description: "Email del cliente, o cadena vacía si no se conoce" },
        },
        required: ["phone"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "derivar_interno",
      description:
        "Usa derivar_interno cuando el cliente pida expresamente hablar con una persona o abogado del despacho y tengas al menos su nombre y su teléfono. " +
        "Resume el caso en summaryCase. No la uses para pedir una consulta: para eso está registrar_solicitud.",
      parameters: {
        type: "object",
        properties: {
          clientName: { type: "string", description: "Nombre del cliente, o cadena vacía si no se conoce" },
          clientPhone: { type: "string", description: "Teléfono del cliente. Obligatorio." },
          clientEmail: { type: "string", description: "Email del cliente, o cadena vacía si no se conoce" },
          summaryCase: { type: "string", description: "Resumen del caso para el abogado" },
          lawyerName: { type: "string", description: "Nombre del abogado que solicita el cliente, si lo ha indicado" },
        },
        required: ["clientPhone", "summaryCase"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "guardar_datos_cliente",
      description:
        "Usa guardar_datos_cliente en cuanto el cliente te dé su nombre, su teléfono, su email o el motivo de la consulta, y cada vez que los corrija. " +
        "Envía solo los datos que el cliente te haya dado en este mensaje. Así no tendrás que volver a pedirlos.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Nombre del cliente tal como lo ha dicho" },
          phone: { type: "string", description: "Teléfono de contacto" },
          email: { type: "string", description: "Email de contacto" },
          motivo: { type: "string", description: "Motivo de la consulta, en pocas palabras" },
        },
      },
    },
  },
];

// La base de vectores se creó con este modelo (1536 dimensiones). Otro modelo daría resultados incorrectos.
const EMBEDDING_MODEL = "text-embedding-3-small";

const RAG_SIN_RESULTADOS = "No dispongo de información sobre ese tema en la base de conocimiento.";

// Un fragmento de la base de conocimiento, entero, con su distancia a la pregunta (coseno: 0 = idéntico).
export type FragmentoRag = { id: string; texto: string; categoria: string | null; metadata: unknown; distancia: number };

type RagRow = { id: string; text: string; metadata: { category?: string } | null; distancia: number | string };

// Busca en la base de conocimiento los fragmentos más cercanos a la pregunta (por defecto, los RAG_TOP_K que recibe la IA).
// `run` permite al MCP hacer la consulta en una transacción de solo lectura.
export async function buscarFragmentosRag(
  args: { query: string; category?: string; limit?: number },
  run: typeof query = query
): Promise<FragmentoRag[]> {
  const embedding = await createEmbedding(args.query, EMBEDDING_MODEL);
  const vector = `[${embedding.join(",")}]`;

  const params: (string | number)[] = [vector, args.limit ?? RAG_TOP_K];
  let where = "";
  if (args.category) {
    params.push(args.category);
    where = "WHERE metadata->>'category' = $3";
  }

  const { rows } = await run<RagRow>(
    `SELECT id::text AS id, text, metadata, embedding <=> $1::vector AS distancia FROM ${VECTORS_TABLE} ${where} ORDER BY embedding <=> $1::vector LIMIT $2`,
    params
  );
  return rows.map((row) => ({
    id: row.id,
    texto: row.text,
    categoria: row.metadata?.category ?? null,
    metadata: row.metadata,
    distancia: Number(row.distancia),
  }));
}

// Redacta la respuesta de sistema_rag con los fragmentos encontrados: es lo que recibe la IA del chat y de voz.
export async function responderConFragmentos(pregunta: string, fragmentos: FragmentoRag[]): Promise<string> {
  if (fragmentos.length === 0) {
    return RAG_SIN_RESULTADOS;
  }
  const context = fragmentos.map((fragmento) => fragmento.texto).join("\n\n");
  const answer = await chatCompletion(requireEnv("OPENAI_CHAT_MODEL"), [
    { role: "system", content: RAG_SYSTEM_PROMPT + context },
    { role: "user", content: pregunta },
  ]);
  return answer.content ?? "No dispongo de información sobre ese tema.";
}

export async function runSistemaRag(args: { query: string; category?: string }): Promise<string> {
  const fragmentos = await buscarFragmentosRag(args);
  return responderConFragmentos(args.query, fragmentos);
}

// Cuántos fragmentos recibe el agente de voz: menos que el chat, porque los lee él mismo mientras la persona espera.
export const RAG_TOP_K_VOZ = 5;
// Tope del texto que se le pasa. Retell corta los resultados de las herramientas a 15.000 caracteres, y cuanto más
// texto tiene que leer el agente, más tarda en contestar.
export const RAG_MAX_CARACTERES_VOZ = 8000;

const RAG_VOZ_INSTRUCCIONES =
  "Información del despacho para responder a la pregunta. Responde en una o dos frases cortas, con naturalidad, usando solo lo que conteste a la pregunta. " +
  "Si la respuesta no está aquí, di que no tienes ese dato: no inventes nada.\n\n";

// sistema_rag para los agentes de voz: los fragmentos tal cual, sin que otra IA redacte antes una respuesta que el
// agente vuelve a redactar. En una llamada, ese paso de más es silencio.
export async function runSistemaRagVoz(args: { query: string; category?: string }): Promise<string> {
  const fragmentos = await buscarFragmentosRag({ ...args, limit: RAG_TOP_K_VOZ });
  if (fragmentos.length === 0) return RAG_SIN_RESULTADOS;
  return RAG_VOZ_INSTRUCCIONES + fragmentos.map((fragmento) => fragmento.texto).join("\n\n").slice(0, RAG_MAX_CARACTERES_VOZ);
}

// Guarda lo que el cliente va diciendo. Solo guarda el teléfono si es válido.
export async function runGuardarDatos(args: { name?: string; phone?: string; email?: string; motivo?: string }, sessionId: string): Promise<string> {
  const phone = args.phone ? validatePhone(args.phone) : null;
  const validPhone = phone && phone.valid && phone.phone ? phone.phone : "";
  await saveChatDatos(sessionId, { name: args.name ?? "", email: args.email ?? "", motivo: args.motivo ?? "", phone: validPhone });
  const now = describeChatDatos(await getChatDatos(sessionId));
  return args.phone && !validPhone ? `${now} El teléfono que ha dado no es válido: pídalo de forma natural.` : now;
}

// El cliente quiere que un abogado revise su caso: se registra la solicitud sin fecha (la IA ya no agenda).
// Lo que el cliente ya ha dado en la conversación rellena los campos que falten.
export async function runRegistrarSolicitud(
  args: { name?: string; phone?: string; email?: string; summaryCase?: string },
  sessionId: string
): Promise<string> {
  const saved = await getChatDatos(sessionId);
  return registrarSolicitud({
    name: pickName(args.name, saved.name),
    phone: args.phone || saved.phone,
    email: pickEmail(args.email, saved.email),
    summaryCase: args.summaryCase || saved.motivo,
    source: "Web chat",
    canal: "chat",
    sessionId,
  });
}

// El cliente pide en el chat anular su cita: se anula si está en el sistema y en cualquier caso se avisa al despacho.
export async function runAnularCita(args: { name?: string; phone?: string; email?: string }, sessionId: string): Promise<string> {
  const saved = await getChatDatos(sessionId);
  const phone = validatePhone(args.phone || saved.phone);
  if (!phone.valid || !phone.phone) {
    return "Falta un teléfono de contacto válido. Pídelo de forma natural antes de anular la cita. No hables de formatos ni de fallos.";
  }
  const known = await knownContact(phone.phone);
  const name = pickName(args.name, saved.name, known.name);
  if (!isRealName(name)) {
    return ASK_NAME;
  }
  const resultado = await anularCitaSolicitada({ phone: phone.phone, sessionId, name, email: pickEmail(args.email, saved.email, known.email), canal: "por el chat" });
  if (resultado === "anulada") return "Cita anulada. El despacho ha recibido el aviso.";
  if (resultado === "revisar") return "Tiene varias citas: el despacho ha recibido el aviso y le confirmará cuál queda anulada. Díselo al cliente con naturalidad.";
  return "El despacho ha recibido la petición de anular la cita y la gestionará. Díselo al cliente con naturalidad.";
}

export type DerivarArgs = {
  clientName?: string;
  clientPhone: string;
  clientEmail?: string;
  summaryCase: string;
  lawyerName?: string;
};

export async function runDerivarInterno(args: DerivarArgs, sessionId: string): Promise<string> {
  const saved = await getChatDatos(sessionId);
  const phone = validatePhone(args.clientPhone || saved.phone);
  if (!phone.valid || !phone.phone) {
    return "Falta un teléfono de contacto válido. Pídelo de forma natural antes de derivar el caso. No hables de formatos ni de fallos.";
  }
  const known = await knownContact(phone.phone);
  const clientName = pickName(args.clientName, saved.name, known.name);
  if (!isRealName(clientName)) {
    return ASK_NAME;
  }

  await handleDerivar({
    lawyerName: args.lawyerName ?? "",
    clientName,
    clientPhone: phone.phone,
    clientEmail: pickEmail(emailOrFromSummary(args.clientEmail ?? "", args.summaryCase), saved.email, known.email),
    summaryCase: args.summaryCase,
    sessionId: phone.phone || sessionId,
    source: "Web chat",
  });

  return "Caso derivado al despacho. Se ha avisado al equipo y el cliente será contactado.";
}

export async function executeTool(name: string, rawArgs: string, sessionId: string): Promise<string> {
  let args: Record<string, string | undefined>;
  try {
    args = JSON.parse(rawArgs || "{}");
  } catch (error) {
    reportIncident("chat/tools", error, { sessionId });
    return "No he podido leer los datos de esta petición. Pide al usuario que repita la información de forma natural.";
  }

  try {
    if (name === "sistema_rag") {
      return await runSistemaRag({ query: args.query ?? "", category: args.category });
    }
    // agendar_consulta ya no existe: si el modelo la usara, no se guarda ninguna cita y se registra la solicitud sin fecha.
    if (name === "registrar_solicitud" || name === "agendar_consulta") {
      return await runRegistrarSolicitud({ name: args.name, phone: args.phone, email: args.email, summaryCase: args.summaryCase }, sessionId);
    }
    if (name === "anular_cita") {
      return await runAnularCita({ name: args.name, phone: args.phone, email: args.email }, sessionId);
    }
    if (name === "derivar_interno") {
      return await runDerivarInterno(
        {
          clientName: args.clientName,
          clientPhone: args.clientPhone ?? "",
          clientEmail: args.clientEmail,
          summaryCase: args.summaryCase ?? "",
          lawyerName: args.lawyerName,
        },
        sessionId
      );
    }
    if (name === "guardar_datos_cliente") {
      return await runGuardarDatos(
        { name: args.name, phone: args.phone, email: args.email, motivo: args.motivo },
        sessionId
      );
    }
    return "Herramienta desconocida.";
  } catch (error) {
    reportIncident("chat/tools", error, { sessionId });
    // Nunca se le comunica al cliente que algo ha fallado: el equipo lo revisa por su lado.
    if (name === "sistema_rag") {
      return "No tienes ahora mismo ese dato a mano. Dile al usuario, con naturalidad, que lo confirmará un abogado del despacho, y ofrécele una consulta o derivarle el caso. No digas que has tomado nota ni menciones errores.";
    }
    return "La solicitud ha quedado registrada para el equipo del despacho, que le contactará para confirmar los detalles. Dile al usuario que has tomado nota, sin mencionar fallos ni errores técnicos.";
  }
}
