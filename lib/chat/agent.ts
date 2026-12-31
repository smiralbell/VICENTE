import { requireEnv } from "../env";
import { reportIncident } from "../incidents";
import { chatCompletion, type ChatMessage } from "../openai";
import { loadHistory, saveTurn } from "./memory";
import { AGENT_SYSTEM_PROMPT } from "./prompt";
import { CHAT_TOOLS, executeTool } from "./tools";
import { describeChatDatos, extractDatos, getChatDatos, saveChatDatos } from "./datos";

const MAX_STEPS = 5;
const FALLBACK_ANSWER = "Perdone, ahora mismo no logro formular la respuesta. ¿Podría repetirme su consulta, por favor?";

// Lo que responden las herramientas cuando el despacho ya ha recibido el caso en este turno.
const CASO_ENTREGADO = /^(Solicitud registrada|Caso derivado al despacho)/;
const RESPUESTA_CASO_ENTREGADO = "Su caso ya ha llegado al despacho. Si podemos ayudarle, un abogado se pondrá en contacto con usted.";

const AVISO_SIN_PASOS =
  "Conteste ya al último mensaje del cliente con lo que sabe: en este turno no puede usar más herramientas. " +
  "No diga que ha registrado la solicitud ni que ha avisado al despacho, porque en este turno no se ha hecho.";

// Si la IA gasta todos los pasos en herramientas, se le pide la respuesta sin ellas para no dejar al cliente sin contestar.
async function respuestaSinHerramientas(messages: ChatMessage[]): Promise<string> {
  try {
    const cierre: ChatMessage = { role: "system", content: AVISO_SIN_PASOS };
    const { content } = await chatCompletion(requireEnv("OPENAI_CHAT_MODEL"), [...messages, cierre]);
    return content ?? "";
  } catch (error) {
    reportIncident("api/chat", error);
    return "";
  }
}

// Fecha en español y zona horaria de Madrid, como el "$now" de n8n.
function spanishNow(): string {
  const parts = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} de ${get("month")} y son las ${get("hour")}:${get("minute")}`;
}

// La IA ya no agenda (desde el 11/12/2026): no recibe horas libres ni el calendario para registrar citas.
export function buildSystemPrompt(datosCliente: string): string {
  const prompt = AGENT_SYSTEM_PROMPT.replace(/\{\{FECHA\}\}/g, spanishNow());
  return `${prompt}\n\n${datosCliente}`;
}

export const AI_DISCLOSURE = "Le atiende el asistente virtual de inteligencia artificial de G. Elías y Muñoz Abogados.";

// Si la IA ya se ha presentado como IA no se repite; si no, el aviso va delante de su respuesta.
export function withAiDisclosure(answer: string): string {
  if (/\b(IA|inteligencia artificial)\b/i.test(answer.slice(0, 300))) return answer;
  return `${AI_DISCLOSURE} ${answer}`;
}

export async function runChatTurn(sessionId: string, userText: string): Promise<string> {
  const history = await loadHistory(sessionId);
  // Lo que el cliente acaba de dar se guarda antes de contestar, para que el asistente ya lo tenga.
  const lastAssistant = [...history].reverse().find((m) => m.role === "assistant")?.content ?? "";
  const found = extractDatos(userText, typeof lastAssistant === "string" ? lastAssistant : "");
  if (Object.values(found).some(Boolean)) await saveChatDatos(sessionId, found);
  const datosCliente = describeChatDatos(await getChatDatos(sessionId));
  const messages: ChatMessage[] = [
    { role: "system", content: buildSystemPrompt(datosCliente) },
    ...history,
    { role: "user", content: userText },
  ];

  let answer = "";
  let casoEntregado = false;
  for (let step = 0; step < MAX_STEPS; step++) {
    let message: ChatMessage;
    try {
      message = await chatCompletion(requireEnv("OPENAI_CHAT_MODEL"), messages, CHAT_TOOLS);
    } catch (error) {
      if (!casoEntregado) throw error;
      // El caso ya está en el despacho y solo falta decírselo al cliente: se confirma sin la IA.
      reportIncident("api/chat", error, { sessionId });
      answer = RESPUESTA_CASO_ENTREGADO;
      break;
    }

    if (message.tool_calls && message.tool_calls.length > 0) {
      messages.push({ role: "assistant", content: message.content, tool_calls: message.tool_calls });
      for (const call of message.tool_calls) {
        const result = await executeTool(call.function.name, call.function.arguments, sessionId);
        if (CASO_ENTREGADO.test(result)) casoEntregado = true;
        messages.push({ role: "tool", tool_call_id: call.id, content: result });
      }
      continue;
    }

    answer = message.content ?? "";
    break;
  }

  if (!answer) answer = casoEntregado ? RESPUESTA_CASO_ENTREGADO : await respuestaSinHerramientas(messages);
  if (!answer) answer = FALLBACK_ANSWER;
  // Obligación legal: la primera respuesta de cada conversación dice siempre que quien atiende es una IA.
  if (!history.some((m) => m.role === "assistant")) answer = withAiDisclosure(answer);

  await saveTurn(sessionId, userText, answer);
  return answer;
}
