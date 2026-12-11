import { reportIncident } from "@/lib/incidents";
import { NextResponse } from "next/server";
import { checkWebhookToken } from "@/lib/webhookAuth";
import { solicitudDesdeRetell } from "@/lib/retellSolicitud";

export const dynamic = "force-dynamic";

// Herramienta «registrar_solicitud» del agente de voz (Retell): registra la solicitud de consulta sin fecha.
export async function POST(request: Request) {
  const denied = checkWebhookToken(request);
  if (denied) return denied;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch (error) {
    reportIncident("api/solicitud", error);
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { status, body } = await solicitudDesdeRetell(raw, request.url);
  return NextResponse.json(body, { status });
}
