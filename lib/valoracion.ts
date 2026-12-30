// Prefiltro de casos: la IA resume el caso en una frase, dice de qué tipo de derecho es y si, según ella, el despacho lo aceptaría.
// Rellena las columnas «Caso» y «Según la IA» del dashboard. La columna «Según el despacho» la marca el despacho
// (lib/valoracionDespacho.ts) y sirve para comparar y afinar la IA. Este módulo nunca toca las columnas del despacho.
import { query } from "./db";
import { requireEnv } from "./env";
import { reportIncident } from "./incidents";
import { chatCompletion } from "./openai";
import { listaNoAtendidos, listaQueSi } from "./criterioCasos";

const LEADS_TABLE = "eliasymunozabogados_leads";
const TRANSCRIPTIONS_TABLE = "eliasmunozabogados_transcripciones";
const CHAT_TABLE = "eliasymunozabogados_chat_histories";

// Tipos de derecho: los del despacho (las categorías del RAG) más dos para lo que no se puede aceptar.
export const AREAS: Record<string, string> = {
  "derecho-laboral": "Derecho laboral",
  "derecho-de-familia": "Derecho de familia",
  "derecho-civil": "Derecho civil",
  "derecho-mercantil": "Derecho mercantil",
  "derecho-penal": "Derecho penal",
  "accidentes-de-trafico": "Accidentes de tráfico",
  "reclamacion-de-cantidad": "Reclamación de cantidad",
  indemnizaciones: "Indemnizaciones",
  "defectos-de-la-construccion": "Defectos de la construcción",
  "derecho-inmobiliario": "Derecho inmobiliario",
  "procedimientos-judiciales": "Procedimientos judiciales",
  "fuera-de-areas": "No lo lleva el despacho",
  "sin-caso": "Sin caso",
};
const NO_ACEPTABLES = new Set(["fuera-de-areas", "sin-caso"]);

const CASO_MAX = 160;
const MOTIVO_MAX = 300;
// Texto máximo que se manda a la IA por lead (formulario, llamadas y chat): basta para entender el caso y acota el gasto.
const TEXTO_MAX = 20000;
const LLAMADAS_MAX = 5;
const MENSAJES_CHAT_MAX = 80;
// Relleno del histórico: leads por petición y cuántos a la vez.
export const PENDIENTES_MAX = 100;
const A_LA_VEZ = 3;

export const INSTRUCCIONES =
  "Haces el prefiltro de casos de G. Elías y Muñoz Abogados (Madrid). Lee lo que ha contado la persona (formulario de la web, llamadas y chat) " +
  "y di si el despacho aceptaría su caso. Fíjate en lo que cuenta la persona, no en lo que le contestó la IA: que la IA dijera que el despacho lo lleva no significa que lo lleve.\n\n" +
  "ASUNTOS QUE EL DESPACHO NO LLEVA (area fuera-de-areas), aunque se parezcan a un área que sí lleva o la persona los llame «laboral» o «civil»:\n" +
  `${listaNoAtendidos()}.\n` +
  `SÍ LLEVA, aunque se parezca a lo anterior: ${listaQueSi()}.\n` +
  "Lo que decide es lo que la persona quiere conseguir. Si trae varios asuntos y el despacho lleva alguno, elige ese. " +
  "Calcular la jubilación, pedir una prestación o saber qué ventajas da una discapacidad no es laboral, aunque venga de un trabajo.\n\n" +
  "NO HAY CASO (area sin-caso):\n" +
  "- Llamada vacía, número equivocado, ventas o colaboraciones, o no se entiende qué le pasa.\n" +
  "- Quien ya es cliente, o alguien de otra empresa o despacho, que solo quiere hablar con un abogado, dejar un recado o pedir cita sin contar un problema jurídico.\n" +
  "- Quien se ofrece para un trabajo o busca empleo o alojamiento, aunque pregunte por el contrato que firmaría.\n" +
  "Una persona nueva que pide un abogado de un área que el despacho lleva, o que quiere presentar una demanda, sí es un caso, aunque no dé detalles.\n\n" +
  "Responde SOLO con un JSON con estas claves:\n" +
  "- caso: una frase corta en español (máximo 15 palabras) que resuma el caso, sin nombres, teléfonos ni emails. " +
  "Si no hay caso, di qué pasó (por ejemplo «Llamada sin contenido», «Número equivocado» o «Propuesta comercial»).\n" +
  "- motivo: una frase breve en español que explique por qué lo aceptaría o no.\n" +
  "- area: una de estas claves: derecho-laboral, derecho-de-familia, derecho-civil, derecho-mercantil, derecho-penal, accidentes-de-trafico, " +
  "reclamacion-de-cantidad, indemnizaciones, defectos-de-la-construccion, derecho-inmobiliario, procedimientos-judiciales, fuera-de-areas, sin-caso.\n" +
  "- acepta: true si es una consulta jurídica real de una persona que puede ser cliente y es de un área que lleva el despacho; false en cualquier otro caso. " +
  "Si la persona ya es cliente y cuenta su asunto, valora ese asunto con el mismo criterio.";

export type Valoracion = { caso: string; area: string; iaAcepta: boolean; motivo: string };

export type LeadParaValorar = { id: number; session_id: string | null; phone: string | null; summary: string | null; resumen_llamada: string | null };

const recortar = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function parseValoracion(content: string | null): Valoracion {
  const json = (content ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(json) as { caso?: unknown; area?: unknown; acepta?: unknown; motivo?: unknown };
  const area = typeof parsed.area === "string" ? parsed.area.trim() : "";
  const caso = typeof parsed.caso === "string" ? parsed.caso.trim() : "";
  if (!Object.hasOwn(AREAS, area) || !caso) {
    throw new Error(`La valoración del caso no tiene el formato esperado (área «${recortar(area, 40)}»)`);
  }
  return {
    caso: recortar(caso, CASO_MAX),
    area: AREAS[area],
    // Un área que el despacho no lleva nunca es un Sí, diga lo que diga el modelo.
    iaAcepta: !NO_ACEPTABLES.has(area) && parsed.acepta === true,
    motivo: typeof parsed.motivo === "string" ? recortar(parsed.motivo.trim(), MOTIVO_MAX) : "",
  };
}

// Valora un texto. Si la IA falla o responde algo que no se entiende, devuelve null (no se inventa nada) y avisa al equipo.
export async function valorarTexto(texto: string): Promise<Valoracion | null> {
  try {
    const reply = await chatCompletion(requireEnv("OPENAI_CHAT_MODEL"), [
      { role: "system", content: INSTRUCCIONES },
      { role: "user", content: texto },
    ]);
    return parseValoracion(reply.content);
  } catch (error) {
    reportIncident("valoracion", error);
    return null;
  }
}

type MensajeChat = { message: { type?: string; role?: string; content?: unknown } | null };

// Todo lo que ha contado la persona: el resumen o formulario, sus llamadas (por teléfono) y su chat (por sesión).
export async function textoDelLead(lead: LeadParaValorar): Promise<string> {
  const partes: string[] = [];
  if (lead.summary?.trim()) partes.push(`Resumen o formulario:\n${lead.summary.trim()}`);
  if (lead.resumen_llamada?.trim()) partes.push(`Resumen de la última llamada:\n${lead.resumen_llamada.trim()}`);

  const digitos = (lead.phone ?? "").replace(/\D/g, "").slice(-9);
  if (digitos.length === 9) {
    const { rows } = await query<{ transcription: string | null }>(
      `SELECT transcription FROM ${TRANSCRIPTIONS_TABLE}
       WHERE regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') LIKE $1 ORDER BY fecha DESC NULLS LAST LIMIT $2`,
      [`%${digitos}`, LLAMADAS_MAX]
    );
    rows.filter((r) => r.transcription?.trim()).forEach((r, i) => partes.push(`Llamada ${i + 1}:\n${r.transcription!.trim()}`));
  }

  // Las solicitudes que van en un lead aparte llevan «#...» detrás de la sesión del chat.
  const sesion = (lead.session_id ?? "").split("#")[0];
  if (sesion) {
    const { rows } = await query<MensajeChat>(`SELECT message FROM ${CHAT_TABLE} WHERE session_id = $1 ORDER BY id LIMIT $2`, [sesion, MENSAJES_CHAT_MAX]);
    const chat = rows
      .filter((r) => typeof r.message?.content === "string" && (r.message.content as string).trim())
      .map((r) => `${r.message!.type === "human" || r.message!.role === "user" ? "Cliente" : "IA"}: ${(r.message!.content as string).trim()}`);
    if (chat.length) partes.push(`Chat de la web:\n${chat.join("\n")}`);
  }
  return recortar(partes.join("\n\n"), TEXTO_MAX);
}

export type ResultadoValoracion = "valorado" | "sin_texto" | "error";

// Si se valora dos veces el mismo lead a la vez (p. ej. la solicitud y el final de la llamada, o el histórico),
// gana la que empezó más tarde, que ha leído más información: ia_valorado_at guarda cuándo empezó cada una.
const SOLO_SI_MAS_NUEVA = "AND (ia_valorado_at IS NULL OR ia_valorado_at <= $2)";

export async function valorarLead(lead: LeadParaValorar): Promise<ResultadoValoracion> {
  const inicio = new Date().toISOString();
  const texto = await textoDelLead(lead);
  if (!texto.trim()) {
    // Nada que valorar (p. ej. una llamada sin respuesta): se marca para no volver a intentarlo en el histórico.
    await query(
      `UPDATE ${LEADS_TABLE} SET caso_resumen = NULL, caso_area = NULL, ia_acepta = NULL, ia_motivo = NULL, ia_valorado_at = $2 WHERE id = $1 ${SOLO_SI_MAS_NUEVA}`,
      [lead.id, inicio]
    );
    return "sin_texto";
  }
  const valoracion = await valorarTexto(texto);
  if (!valoracion) return "error";
  await query(
    `UPDATE ${LEADS_TABLE} SET caso_resumen = $3, caso_area = $4, ia_acepta = $5, ia_motivo = $6, ia_valorado_at = $2 WHERE id = $1 ${SOLO_SI_MAS_NUEVA}`,
    [lead.id, inicio, valoracion.caso, valoracion.area, valoracion.iaAcepta, valoracion.motivo]
  );
  return "valorado";
}

const LEAD_COLS = "id, session_id, phone, summary, resumen_llamada";

// Valora el lead de una sesión. Nunca lanza: un fallo aquí no puede afectar al chat ni a las llamadas.
export async function valorarPorSesion(sessionId: string): Promise<void> {
  try {
    const { rows } = await query<LeadParaValorar>(`SELECT ${LEAD_COLS} FROM ${LEADS_TABLE} WHERE session_id = $1 LIMIT 1`, [sessionId]);
    if (rows[0]) await valorarLead(rows[0]);
  } catch (error) {
    reportIncident("valoracion", error);
  }
}

// En segundo plano: el cliente no espera a la valoración.
export function programarValoracion(sessionId: string): void {
  void valorarPorSesion(sessionId);
}

// El histórico no toca leads de los últimos minutos: los está valorando el flujo normal y puede faltar la transcripción.
const MINUTOS_LEAD_RECIENTE = 10;

export type ResumenValoracion = { procesados: number; valorados: number; sin_texto: number; errores: number };

// Relleno del histórico: valora los leads que aún no tienen valoración, como mucho PENDIENTES_MAX por llamada.
// Devuelve solo cifras: ningún dato de clientes sale de aquí.
export async function valorarPendientes(limite: number): Promise<ResumenValoracion> {
  const cuantos = Math.min(Math.max(Math.trunc(limite) || 1, 1), PENDIENTES_MAX);
  const { rows } = await query<LeadParaValorar>(
    `SELECT ${LEAD_COLS} FROM ${LEADS_TABLE} WHERE ia_valorado_at IS NULL AND created_at < NOW() - interval '${MINUTOS_LEAD_RECIENTE} minutes' ORDER BY id LIMIT $1`,
    [cuantos]
  );
  const resumen: ResumenValoracion = { procesados: 0, valorados: 0, sin_texto: 0, errores: 0 };
  for (let i = 0; i < rows.length; i += A_LA_VEZ) {
    const resultados = await Promise.all(
      rows.slice(i, i + A_LA_VEZ).map((lead) =>
        valorarLead(lead).catch((error): ResultadoValoracion => {
          reportIncident("valoracion", error);
          return "error";
        })
      )
    );
    for (const resultado of resultados) {
      resumen.procesados += 1;
      if (resultado === "valorado") resumen.valorados += 1;
      else if (resultado === "sin_texto") resumen.sin_texto += 1;
      else resumen.errores += 1;
    }
    // Si falla una tanda entera (p. ej. OpenAI caído), se para: así no se abren decenas de incidencias iguales.
    if (resultados.every((r) => r === "error")) break;
  }
  return resumen;
}
