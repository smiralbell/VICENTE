import { query } from "../db";
import { reportIncident } from "../incidents";
import { sendAviso, type MotivoAviso } from "../avisos";
import { extractDatos, getChatDatos, saveChatDatos } from "./datos";
import { saveTurn } from "./memory";

const CHAT_TABLE = "eliasymunozabogados_chat_histories";

// Widget con el sistema apagado o con la IA caída: no contesta la IA, sino un mensaje fijo, y el despacho recibe el aviso (correo gris).
// La pregunta lleva «nombre» y «?» para que la respuesta del cliente se guarde como su nombre (extractDatos).
export const OFFLINE_ASK =
  "Gracias por escribirnos. En este momento nuestro asistente no está disponible, pero su mensaje ya ha llegado al despacho " +
  "y una persona del equipo se pondrá en contacto con usted lo antes posible. ¿Me indica su nombre y un teléfono de contacto?";
export const OFFLINE_THANKS =
  "Muchas gracias, ya tenemos sus datos. Una persona del despacho se pondrá en contacto con usted lo antes posible.";

async function previousTurns(sessionId: string): Promise<{ humans: string[]; lastAi: string; avisado: boolean }> {
  const { rows } = await query<{ message: { type?: string; content?: string } }>(
    `SELECT message FROM ${CHAT_TABLE} WHERE session_id = $1 ORDER BY id ASC`,
    [sessionId]
  );
  const humans = rows.filter((r) => r.message?.type === "human").map((r) => r.message.content ?? "");
  const ais = rows.filter((r) => r.message?.type === "ai").map((r) => r.message.content ?? "");
  // Si ya se contestó con un mensaje fijo en esta conversación, el despacho ya recibió el aviso.
  return { humans, lastAi: ais[ais.length - 1] ?? "", avisado: ais.some((ai) => ai === OFFLINE_ASK || ai === OFFLINE_THANKS) };
}

export async function handleOfflineChat(sessionId: string, text: string, motivo: MotivoAviso = "sistema_apagado"): Promise<string> {
  const { humans, lastAi, avisado } = await previousTurns(sessionId);
  const before = await getChatDatos(sessionId);
  const found = extractDatos(text, lastAi);
  if (found.name || found.phone || found.email) await saveChatDatos(sessionId, found);
  const after = { ...before, ...Object.fromEntries(Object.entries(found).filter(([, v]) => v)) };

  const hasContact = Boolean(after.phone || after.email);
  const reply = hasContact ? OFFLINE_THANKS : OFFLINE_ASK;
  await saveTurn(sessionId, text, reply);

  // Un aviso al primer mensaje sin IA (aunque la conversación hubiera empezado con ella) y otro cuando deja un teléfono
  // o un correo después de pedírselo; no uno por cada mensaje.
  const newContact = lastAi === OFFLINE_ASK && hasContact;
  if (!avisado || newContact) {
    const conversation = [...humans, text].join("\n");
    sendAviso({
      motivo,
      canal: "widget",
      name: after.name,
      phone: after.phone,
      email: after.email,
      mensaje: conversation,
      nota: !avisado ? undefined : "Ahora ha dejado sus datos de contacto.",
    }).catch((error) => reportIncident("chat/offline", error, { sessionId }));
  }
  return reply;
}
