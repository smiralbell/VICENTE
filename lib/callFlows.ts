import { reportIncident } from "./incidents";
import { query, transaction } from "./db";
import { isSystemOn } from "./availability";
import { auditCall, isAppointmentTool, type AuditResult, type TranscriptEntry } from "./callAudit";
import { anularCitaSolicitada, anularCitas, getCitasFuturas, sameTime, sendCitaModificadaEmail, withCitasLock } from "./citas";
import { formatMadrid, parseMadridLocal } from "./dateFormat";
import { validatePhone } from "./phone";
import { createPhoneCall } from "./retell";
import { requireEnv } from "./env";
import { sendAviso, type MotivoAviso } from "./avisos";
import { programarValoracion } from "./valoracion";
import { avisarLlamadaSinTerminar } from "./solicitud";
import { pickName } from "./leadData";
import { variablesEntrantes } from "./saludoVoz";

const LEADS_TABLE = "eliasymunozabogados_leads";
const NOTAS_TABLE = "eliasymunozabogados_lead_notas";
const TRANSCRIPTIONS_TABLE = "eliasmunozabogados_transcripciones";
const INBOUND_SOURCE = "Llamada directa al teléfono del despacho";
// Motivos por los que la persona no contestó (buzón, ocupado, fallo de línea...). No cuentan como "Contestó".
const NO_ANSWER_REASONS = new Set([
  "dial_no_answer",
  "dial_busy",
  "dial_failed",
  "voicemail_reached",
  "invalid_destination",
  "telephony_provider_unavailable",
]);

export type RetellCall = {
  call_id?: string;
  agent_id?: string;
  transcript_with_tool_calls?: TranscriptEntry[];
  call_status?: string;
  disconnection_reason?: string;
  to_number?: string;
  transcript?: string;
  retell_llm_dynamic_variables?: { name?: string; phone?: string; email?: string };
  call_analysis?: { call_summary?: string; in_voicemail?: boolean };
};

export type RetellWebhookPayload = {
  event?: string;
  call?: RetellCall;
};

export type InboundPayload = {
  call_inbound?: { from_number?: string; agent_id?: string; call_id?: string };
};

function phoneOf(call: RetellCall): string {
  return call.retell_llm_dynamic_variables?.phone || call.to_number || "";
}

type LeadForRetry = { name: string | null; email: string | null; summary: string | null; call_attempts: number | null };

async function getLeadForRetry(phone: string): Promise<LeadForRetry | undefined> {
  const { rows } = await query<LeadForRetry>(
    `SELECT name, email, summary, call_attempts FROM ${LEADS_TABLE} WHERE session_id = $1 LIMIT 1`,
    [phone]
  );
  return rows[0];
}

async function setStatus(phone: string, status: string): Promise<void> {
  await query(`UPDATE ${LEADS_TABLE} SET status = $2 WHERE session_id = $1`, [phone, status]);
}

async function markNoAnswer(phone: string, attempts: number): Promise<void> {
  await query(
    `UPDATE ${LEADS_TABLE} SET status = 'no_answer', call_attempts = $2, last_call_at = NOW() WHERE session_id = $1`,
    [phone, attempts]
  );
}

// Si la persona no contesta, se vuelve a llamar en el momento, una sola vez.
// Si tampoco contesta (o el sistema está apagado), queda como "No contesta" y no se llama más.
async function retryOnceOrGiveUp(call: RetellCall, phone: string): Promise<void> {
  const lead = await getLeadForRetry(phone);
  const attempts = lead?.call_attempts ?? 0;

  if (attempts >= 1) {
    await markNoAnswer(phone, 2);
    return;
  }
  if (!(await isSystemOn())) {
    await markNoAnswer(phone, attempts);
    return;
  }

  await query(
    `UPDATE ${LEADS_TABLE} SET status = 'retry_pending', call_attempts = 1, last_call_at = NOW() WHERE session_id = $1`,
    [phone]
  );
  try {
    await createPhoneCall({
      fromNumber: requireEnv("RETELL_FROM_NUMBER"),
      toNumber: phone,
      agentId: requireEnv("RETELL_OUTBOUND_AGENT_ID"),
      dynamicVariables: {
        name: lead?.name ?? call.retell_llm_dynamic_variables?.name ?? "",
        phone,
        email: lead?.email ?? "",
        summaryCase: lead?.summary ?? "",
        source: "Formulario",
      },
    });
  } catch (error) {
    reportIncident("callFlows", error);
    await markNoAnswer(phone, 1);
  }
}

async function setSummary(phone: string, summary: string): Promise<void> {
  await query(`UPDATE ${LEADS_TABLE} SET resumen_llamada = $2 WHERE session_id = $1`, [phone, summary]);
}

// Texto de la llamada: el campo transcript, o si viene vacío, las intervenciones de agente y cliente.
function transcriptText(call: RetellCall): string {
  if (call.transcript?.trim()) return call.transcript.trim();
  return (call.transcript_with_tool_calls ?? [])
    .filter((e) => (e.role === "agent" || e.role === "user") && e.content?.trim())
    .map((e) => `${e.role === "agent" ? "Agente" : "Cliente"}: ${e.content!.trim()}`)
    .join("\n");
}

async function insertTranscript(run: typeof query, call: RetellCall, phone: string, text: string): Promise<void> {
  await run(
    `INSERT INTO ${TRANSCRIPTIONS_TABLE} (transcription, name, phone, mail, fecha) VALUES ($1, $2, $3, $4, NOW())`,
    [
      text,
      call.retell_llm_dynamic_variables?.name ?? null,
      phone,
      call.retell_llm_dynamic_variables?.email ?? null,
    ]
  );
}

// Guarda la transcripción una sola vez. Se llama al terminar la llamada y al analizarla (el que llegue primero).
async function saveTranscriptOnce(call: RetellCall, phone: string): Promise<void> {
  const text = transcriptText(call);
  const voicemail = call.call_analysis?.in_voicemail === true || call.disconnection_reason === "voicemail_reached";
  const notConnected = call.call_status === "not_connected";
  const noAnswer = NO_ANSWER_REASONS.has(call.disconnection_reason ?? "");
  if (!text || voicemail || notConnected || noAnswer) {
    console.log(`[transcripción] no guardada: motivo=${call.disconnection_reason ?? ""} buzón=${voicemail} no_conectada=${notConnected} texto=${text ? "sí" : "no"} call=${call.call_id ?? ""}`);
    return;
  }
  // call_ended y call_analyzed llegan casi a la vez: el bloqueo por teléfono hace que el segundo
  // espere al primero y vea su transcripción, en lugar de guardarla otra vez.
  await transaction(async (run) => {
    await run(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`transcripcion:${phone}`]);
    const { rows } = await run(
      `SELECT 1 FROM ${TRANSCRIPTIONS_TABLE} WHERE phone = $1 AND transcription = $2 LIMIT 1`,
      [phone, text]
    );
    if (rows.length) return;
    await insertTranscript(run, call, phone, text);
  });
}

// Eventos de Retell: call_started (no hace nada), call_ended (estado),
// call_analyzed (resumen y transcripción).
export async function handleRetellCallEvent(payload: RetellWebhookPayload): Promise<void> {
  const call = payload.call ?? {};
  const phone = phoneOf(call);
  if (!phone) return;

  if (payload.event === "call_ended") {
    if (NO_ANSWER_REASONS.has(call.disconnection_reason ?? "")) {
      await retryOnceOrGiveUp(call, phone);
    } else {
      await setStatus(phone, "contacted");
    }
    await saveTranscriptOnce(call, phone);
    return;
  }

  if (payload.event === "call_analyzed") {
    const summary = call.call_analysis?.call_summary;
    if (summary) {
      await setSummary(phone, summary);
    }

    await saveTranscriptOnce(call, phone);
    // Con el resumen y la transcripción ya guardados, la IA rellena «Caso» y «Según la IA» del lead (no espera).
    programarValoracion(phone);

    // Doble confirmación: comprueba si el agente usó la herramienta que el cliente necesitaba.
    const entries = call.transcript_with_tool_calls ?? [];
    try {
      await applySameCallRebooking(entries, phone);
    } catch (error) {
      reportIncident("callFlows", error);
    }
    if (entries.length) {
      const toolNames = Array.from(new Set(entries.filter((e) => e.role === "tool_call_invocation").map((e) => e.name ?? "").filter(Boolean)));
      let audit: AuditResult | null = null;
      try {
        audit = await auditCall({ callId: call.call_id ?? "", phone, agentId: call.agent_id ?? "", transcript: entries, toolNames, disconnectionReason: call.disconnection_reason });
        const booked = bookedInCall(entries, phone);
        if (audit.cancelled_booking_in_call && booked.length) {
          // Agendó y en la misma llamada dijo que no la quería: se anula la que se acaba de agendar, no otras que tuviera.
          await applyCitaAnulada(call, booked[booked.length - 1].phone, booked.map((b) => b.when));
        } else if (audit.user_requested_appointment_change && booked.length) {
          await applyCitaModificada(entries, phone);
        } else if (!booked.length && (audit.user_requested_appointment_cancel || (audit.user_requested_appointment_change && !seAvisoEnLlamada(entries)))) {
          // Anulación sin cita nueva (o «posponer» sin fecha nueva): no hay herramienta en Retell, se detecta aquí y se avisa al despacho.
          // Desde el 11/12/2026, un cambio de cita se registra como solicitud («CAMBIO DE CITA: …») y el despacho llama para
          // acordar el nuevo día: la cita que tenía se mantiene hasta entonces.
          await applyCitaAnulada(call, phone);
        }
      } catch (error) {
        reportIncident("callFlows", error);
        // Un fallo en la auditoría no debe afectar al resto del evento.
      }
      // Aparte: si falla la gestión de la cita, el despacho tiene que enterarse igualmente de que la persona colgó.
      // Y si falla la propia auditoría (p. ej. OpenAI sin saldo), se avisa sin ella para que una persona revise la llamada.
      try {
        if (audit) await avisarSiColgoAntes(call, phone, entries, audit);
        else await avisarSinAuditoria(call, phone, entries);
      } catch (error) {
        reportIncident("callFlows", error);
      }
    }
  }
}

// Textos con los que responden las herramientas cuando el despacho ya quedó avisado en la llamada (solicitud, derivación o cita).
// Sin anclar: Retell puede guardar la respuesta entera en JSON ({"result": "..."}).
const AVISO_YA_DADO = /Solicitud registrada|Caso derivado al despacho|Ya se avisó al despacho|Consulta agendada|Cita modificada|Nueva cita registrada/i;

function seAvisoEnLlamada(entries: TranscriptEntry[]): boolean {
  return entries.some((e) => e.role === "tool_call_result" && AVISO_YA_DADO.test(e.content ?? ""));
}

// La persona contó su caso y colgó antes de que se registrara la solicitud (p. ej. sin dar el nombre):
// el despacho recibe igualmente el correo, con el teléfono y lo que contó. No se avisa si dijo que no quería la consulta.
async function avisarSiColgoAntes(call: RetellCall, phone: string, entries: TranscriptEntry[], audit: AuditResult): Promise<void> {
  if (!audit.caso_contado || audit.rechazo_consulta || seAvisoEnLlamada(entries)) return;
  const dyn = call.retell_llm_dynamic_variables ?? {};
  await avisarLlamadaSinTerminar({
    name: pickName(audit.nombre_cliente ?? "", dyn.name ?? ""),
    phone,
    email: dyn.email ?? "",
    resumen: audit.resumen_caso || call.call_analysis?.call_summary || "",
  });
}

// Con menos palabras del cliente que estas no hay un caso que revisar (saludos, llamadas cortadas).
const PALABRAS_MIN_SIN_AUDITORIA = 6;

async function avisarSinAuditoria(call: RetellCall, phone: string, entries: TranscriptEntry[]): Promise<void> {
  if (seAvisoEnLlamada(entries)) return;
  const dicho = entries.filter((e) => e.role === "user").map((e) => e.content ?? "").join(" ");
  if (dicho.split(/\s+/).filter(Boolean).length < PALABRAS_MIN_SIN_AUDITORIA) return;
  const dyn = call.retell_llm_dynamic_variables ?? {};
  await avisarLlamadaSinTerminar({
    name: dyn.name ?? "",
    phone,
    email: dyn.email ?? "",
    resumen: call.call_analysis?.call_summary?.trim() || transcriptText({ transcript_with_tool_calls: entries }),
    sinAnalizar: true,
  });
}

type AgendarToolArgs = { name?: string; phone?: string; email?: string; horario?: string; consultation_day_time?: string; modalidad?: string };

// Llamadas cuya anulación ya se procesó (call_analyzed puede llegar más de una vez): así el despacho recibe un solo aviso.
const cancelledCalls = new Set<string>();

async function applyCitaAnulada(call: RetellCall, phone: string, soloEstas?: Date[]): Promise<void> {
  const callId = call.call_id ?? "";
  if (callId && cancelledCalls.has(callId)) return;
  if (callId) cancelledCalls.add(callId);
  await anularCitaSolicitada({
    phone: validatePhone(phone).phone || phone,
    sessionId: phone,
    name: call.retell_llm_dynamic_variables?.name ?? "",
    email: call.retell_llm_dynamic_variables?.email ?? "",
    canal: soloEstas ? "en la misma llamada en la que la agendó" : "por llamada",
    soloEstas,
  });
}

// Citas que el agente dejó agendadas en esta llamada (la herramienta respondió que se agendó), en orden.
function bookedInCall(entries: TranscriptEntry[], callPhone: string): { horario: string; when: Date; phone: string }[] {
  const booked: { horario: string; when: Date; phone: string }[] = [];
  entries.forEach((entry, i) => {
    if (entry.role !== "tool_call_invocation" || !isAppointmentTool(entry.name ?? "")) return;
    const result = entries.slice(i + 1).find((e) => e.role === "tool_call_result" && (!entry.tool_call_id || e.tool_call_id === entry.tool_call_id));
    if (!/agendada|modificada|nueva cita registrada/i.test(result?.content ?? "")) return;
    let args: AgendarToolArgs;
    try {
      args = JSON.parse(entry.arguments ?? "{}");
    } catch {
      return;
    }
    const horario = args.horario || args.consultation_day_time || "";
    const when = parseMadridLocal(horario);
    if (when) booked.push({ horario, when, phone: validatePhone(args.phone || callPhone).phone || callPhone });
  });
  return booked;
}

// En una misma llamada el cliente a veces corrige la hora («martes a las 12… no, mejor a las 10») y el agente agenda dos veces.
// Vale la última: las anteriores de esta llamada se anulan. Es una regla fija, no depende de que la IA lo interprete.
async function applySameCallRebooking(entries: TranscriptEntry[], callPhone: string): Promise<void> {
  const booked = bookedInCall(entries, callPhone);
  if (booked.length < 2) return;
  const final = booked[booked.length - 1];
  const earlier = booked.slice(0, -1).filter((b) => b.when.getTime() !== final.when.getTime());
  if (!earlier.length) return;

  const outcome = await withCitasLock(final.phone, async (run) => {
    const { rows } = await run<{ name: string | null; email: string | null; modalidad: string | null }>(
      `SELECT name, email, modalidad FROM ${LEADS_TABLE} WHERE (phone = $1 OR session_id = $1) AND cita_inicio = $2 LIMIT 1`,
      [final.phone, final.when.toISOString()]
    );
    const nueva = rows[0];
    if (!nueva) return null;
    // Solo las de esta llamada: otras citas futuras de la persona no se tocan aquí.
    const earlierTimes = new Set(earlier.map((b) => b.when.getTime()));
    const anular = (await getCitasFuturas(run, final.phone, final.phone)).filter((cita) => earlierTimes.has(new Date(cita.cita_inicio).getTime()));
    if (!anular.length) return null;
    await anularCitas(run, anular, final.horario);
    return { nueva, anular };
  });
  if (!outcome) return;

  await sendCitaModificadaEmail({
    name: outcome.nueva.name ?? "",
    phone: final.phone,
    email: outcome.nueva.email ?? "",
    modalidad: outcome.nueva.modalidad ?? "",
    antes: outcome.anular.map((cita) => cita.cita_inicio),
    ahora: final.horario,
    canal: "en la misma llamada",
  });
}

// El cliente llamó para cambiar su cita: el agente de voz agendó la nueva con la herramienta de siempre,
// y aquí se anula la anterior para que no queden dos. Si pidió otra cita para otro asunto, no se llega aquí.
async function applyCitaModificada(entries: TranscriptEntry[], callPhone: string): Promise<void> {
  const booking = [...entries].reverse().find((e) => e.role === "tool_call_invocation" && isAppointmentTool(e.name ?? ""));
  if (!booking) return;

  let args: AgendarToolArgs;
  try {
    args = JSON.parse(booking.arguments ?? "{}");
  } catch {
    return;
  }
  const horario = args.horario || args.consultation_day_time || "";
  const when = parseMadridLocal(horario);
  if (!when) return;
  const phone = validatePhone(args.phone || callPhone).phone || callPhone;

  const outcome = await withCitasLock(phone, async (run) => {
    // Solo se anula la anterior si la nueva quedó guardada.
    const { rows } = await run<{ name: string | null; email: string | null; modalidad: string | null }>(
      `SELECT name, email, modalidad FROM ${LEADS_TABLE} WHERE (phone = $1 OR session_id = $1) AND cita_inicio = $2 LIMIT 1`,
      [phone, when.toISOString()]
    );
    const nueva = rows[0];
    if (!nueva) return null;

    // Si ya se anuló (este evento llega a veces dos veces) no queda ninguna otra y no se hace nada.
    const otras = (await getCitasFuturas(run, phone, phone)).filter((cita) => !sameTime(cita, when));
    if (!otras.length) return null;

    // Con varias citas anteriores no se sabe cuál quería cambiar: no se anula ninguna y lo revisa el despacho.
    const revisar = otras.length > 1;
    if (!revisar) {
      await anularCitas(run, otras, horario);
    }
    return { nueva, otras, revisar };
  });
  if (!outcome) return;

  await sendCitaModificadaEmail({
    name: outcome.nueva.name ?? "",
    phone,
    email: outcome.nueva.email ?? "",
    modalidad: outcome.nueva.modalidad ?? "",
    antes: outcome.otras.map((cita) => cita.cita_inicio),
    ahora: horario,
    canal: "por llamada",
    revisar: outcome.revisar,
  });
}

type LeadRow = { name: string | null; email: string | null; summary: string | null };

// Llamada entrante: devuelve las variables dinámicas al agente de voz y crea el lead si no existe.
// El lead de quien llama (se crea si es la primera vez que llama).
async function findOrCreateInboundLead(fromNumber: string): Promise<LeadRow & { id: number | null }> {
  const { rows } = await query<LeadRow & { id: number }>(
    `SELECT id, name, email, summary FROM ${LEADS_TABLE} WHERE session_id = $1 OR phone = $1 ORDER BY created_at DESC LIMIT 1`,
    [fromNumber]
  );
  if (rows[0]) return rows[0];
  const inserted = await query<{ id: number }>(
    `INSERT INTO ${LEADS_TABLE} (session_id, phone, source, status) VALUES ($1, $1, $2, 'pending_contact')
     ON CONFLICT (session_id) DO NOTHING RETURNING id`,
    [fromNumber, INBOUND_SOURCE]
  );
  return { id: inserted.rows[0]?.id ?? null, name: null, email: null, summary: null };
}

// Llamadas cuyo aviso ya se envió: Retell reintenta el webhook y no queremos varios correos por la misma llamada.
const missedCalls = new Set<string>();

// Llamada entrante que la IA no atiende (sistema apagado o horario laboral): queda en el lead y se avisa al despacho.
export async function handleUnattendedInbound(payload: InboundPayload, motivo: MotivoAviso): Promise<void> {
  const fromNumber = payload.call_inbound?.from_number ?? "";
  const callId = payload.call_inbound?.call_id ?? "";
  if (!fromNumber || (callId && missedCalls.has(callId))) return;
  if (callId) missedCalls.add(callId);

  const lead = await findOrCreateInboundLead(fromNumber);
  if (lead.id) {
    const reason = motivo === "horario_laboral" ? "es horario laboral y está el modo «solo fuera de horario»" : "el sistema está apagado";
    await query(`INSERT INTO ${NOTAS_TABLE} (lead_id, texto, autor) VALUES ($1, $2, 'Sistema')`, [
      lead.id,
      `Llamada del ${formatMadrid(new Date())} sin atender por la IA: ${reason}. Se ha avisado al despacho.`,
    ]);
  }
  await sendAviso({ motivo, canal: "llamada", name: lead.name ?? "", phone: fromNumber, email: lead.email ?? "", mensaje: lead.summary ?? "" });
}

export async function handleInboundCall(payload: InboundPayload) {
  const fromNumber = payload.call_inbound?.from_number;
  if (!fromNumber) {
    throw new Error("Falta call_inbound.from_number");
  }

  const lead = await findOrCreateInboundLead(fromNumber);

  return {
    call_inbound: {
      dynamic_variables: variablesEntrantes({ phone: fromNumber, name: lead.name, email: lead.email, summary: lead.summary }),
    },
  };
}
