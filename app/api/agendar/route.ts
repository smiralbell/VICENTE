import { reportIncident } from "@/lib/incidents";
import { NextResponse } from "next/server";
import { checkWebhookToken } from "@/lib/webhookAuth";
import { solicitudDesdeRetell } from "@/lib/retellSolicitud";

export const dynamic = "force-dynamic";

// Antigua herramienta de agendar del agente de voz. Desde el 11/12/2026 la IA ya no agenda citas:
// si un agente todavía la usa, no se guarda ninguna cita y se registra la solicitud sin fecha (igual que /api/solicitud).
// Se mantiene para que un agente sin actualizar no deje al cliente sin registrar.
export async function POST(request: Request) {
  const denied = checkWebhookToken(request);
  if (denied) return denied;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch (error) {
    reportIncident("api/agendar", error);
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { status, body } = await solicitudDesdeRetell(raw, request.url);
  return NextResponse.json(body, { status });
}
