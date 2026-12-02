import { reportIncident } from "@/lib/incidents";
import { NextResponse } from "next/server";
import { handleDerivar } from "@/lib/derivar";
import { checkWebhookToken } from "@/lib/webhookAuth";
import { clean, parseRetellTool, resolvePhones, withOtherPhone } from "@/lib/retellTool";
import { ASK_NAME, emailOrFromSummary, isRealName, knownContact, pickEmail, pickName } from "@/lib/leadData";

export const dynamic = "force-dynamic";

// Herramienta de derivar a un abogado para el agente de voz (Retell).
type DerivarArgs = {
  lawyerName?: string;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  summaryCase?: string;
  sessionId?: string;
  source?: string;
};

export async function POST(request: Request) {
  const denied = checkWebhookToken(request);
  if (denied) return denied;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch (error) {
    reportIncident("api/derivar", error);
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { args, call, callPhone } = parseRetellTool<DerivarArgs>(raw, request);
  // El teléfono de la llamada manda: así el correo siempre lleva teléfono aunque la IA no lo rellene.
  const { phone, otro } = resolvePhones(args.clientPhone, callPhone);
  if (!phone) {
    // Sin teléfono el despacho no puede contactar: se registra para revisarlo y se pide el número al cliente.
    reportIncident("api/derivar", new Error("Derivación sin teléfono: Retell no envió los datos de la llamada y la IA no dio un teléfono válido"), {
      call_id: clean(call.call_id),
      clientPhone: clean(args.clientPhone),
    });
    return NextResponse.json({ result: "Falta un teléfono de contacto válido. Pídelo de forma natural, por ejemplo: «¿Me indica un teléfono de contacto, por favor?», y vuelve a derivar el caso. No hables de formatos ni de fallos." });
  }

  // Lo que no rellene la IA sale de las variables de la llamada (formulario o lead que llama) o del lead con su teléfono.
  const vars = call.retell_llm_dynamic_variables ?? {};
  const known = await knownContact(phone);
  // Sin nombre real el abogado no sabe a quién llama: la IA se lo pide al cliente y vuelve a derivar.
  const clientName = pickName(clean(args.clientName), clean(vars.name), known.name);
  if (!isRealName(clientName)) {
    return NextResponse.json({ result: ASK_NAME });
  }
  const summaryCase = clean(args.summaryCase);

  try {
    const enviado = await handleDerivar({
      lawyerName: clean(args.lawyerName),
      clientName,
      clientPhone: phone,
      clientEmail: pickEmail(emailOrFromSummary(clean(args.clientEmail), summaryCase), clean(vars.email), known.email),
      summaryCase: withOtherPhone(summaryCase, otro),
      // La sesión del lead de voz es su teléfono, igual que al agendar.
      sessionId: phone,
      source: clean(args.source) || "Llamada de voz",
    });
    if (!enviado) {
      // El cliente repite la petición: el aviso ya salió hace unos minutos y no se reenvía.
      return NextResponse.json({ ok: true, result: "Ya se avisó al despacho hace un momento y no hace falta repetirlo. No vuelvas a usar esta herramienta en esta llamada: dile al cliente, una sola vez y con amabilidad, que el aviso ya está dado, que no se le puede pasar la llamada y que le contactarán lo antes posible." });
    }
    return NextResponse.json({ ok: true, result: "Caso derivado al despacho. Se ha avisado al abogado y el cliente será contactado." });
  } catch (error) {
    reportIncident("api/derivar", error);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
