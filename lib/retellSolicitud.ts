// Herramienta «registrar_solicitud» de los agentes de voz (Retell): guarda la solicitud de consulta sin fecha.
// La usan /api/solicitud y la antigua /api/agendar, que ya no agenda: si un agente todavía llama a agendar_consulta,
// la cita no se guarda y se registra la solicitud igual que con la herramienta nueva.
import { faltaCoste, FALTA_COSTE } from "./costeVoz";
import { reportIncident } from "./incidents";
import { pickEmail, pickName } from "./leadData";
import { clean, parseRetellTool, resolvePhones, withOtherPhone } from "./retellTool";
import { registrarSolicitud } from "./solicitud";

// Solo se leen estos campos. Los de la cita (horario, consultation_day_time, modalidad) se ignoran a propósito.
type SolicitudArgs = { name?: string; phone?: string; email?: string; summaryCase?: string; source?: string };

const NO_REGISTRADA =
  "La solicitud ha quedado anotada para el equipo del despacho, que le llamará. Díselo al cliente con naturalidad, sin mencionar errores. " +
  "No confirmes ningún día ni hora.";

export async function solicitudDesdeRetell(raw: unknown, url: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const { args, call, callPhone } = parseRetellTool<SolicitudArgs>(raw, new Request(url));
  // El teléfono de la llamada manda: lo da Retell, siempre es el real aunque la IA no lo rellene.
  const { phone, otro } = resolvePhones(args.phone, callPhone);
  if (faltaCoste(call, clean(args.summaryCase))) {
    console.info(`[solicitud] no registrada: falta informar del coste call=${clean(call.call_id)}`);
    return { status: 200, body: { result: FALTA_COSTE } };
  }
  const vars = call.retell_llm_dynamic_variables ?? {};
  try {
    const result = await registrarSolicitud({
      // Si la IA no los rellena, los de las variables de la llamada (formulario o lead que llama).
      name: pickName(clean(args.name), clean(vars.name)),
      phone,
      email: pickEmail(clean(args.email), clean(vars.email)),
      summaryCase: withOtherPhone(clean(args.summaryCase), otro),
      source: clean(args.source) || "Llamada de voz",
      canal: "llamada",
      // La sesión del lead de voz es su teléfono, igual que en la derivación.
      sessionId: phone || clean(call.call_id),
    });
    return { status: 200, body: { result } };
  } catch (error) {
    reportIncident("api/solicitud", error, { call_id: clean(call.call_id) });
    return { status: 500, body: { result: NO_REGISTRADA } };
  }
}
