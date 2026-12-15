import { anotarEnLead, conBloqueoDeAviso, enSegundoPlano } from "./avisoDespacho";
import { query } from "./db";
import { requireEnv } from "./env";
import { sendMail } from "./email";
import { reportIncident } from "./incidents";
import { findLawyer, isSendableLawyerEmail, type Lawyer } from "./lawyers";
import { nombreParaCorreo } from "./leadData";
import { programarValoracion } from "./valoracion";

const LEADS_TABLE = "eliasymunozabogados_leads";
export const ASUNTO_DERIVACION = "DERIVACIÓN A ABOGADO";

export type DerivarPayload = {
  lawyerName?: string;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  summaryCase?: string;
  sessionId?: string;
  // Canal por el que llegó: "Web chat" (chatbot) o "Llamada de voz".
  source?: string;
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const LABEL_CELL = 'style="padding:12px; background:#f7f7fb; border:1px solid #e5e7eb; font-weight:bold; color:#070b2a; width:140px;"';
const VALUE_CELL = 'style="padding:12px; border:1px solid #e5e7eb;"';

// Mismo diseño que el correo de nuevo lead. Los campos vacíos se muestran como "No indicado".
// Solo lleva los datos del cliente: el correo va al propio abogado, que no necesita los suyos.
function renderDerivarEmail(payload: DerivarPayload, lawyer: Lawyer | null): string {
  const value = (text?: string) => (text && text.trim() ? escapeHtml(text.trim()) : "No indicado");
  const summary = value(payload.summaryCase).replace(/\n/g, "<br/>");
  // Si el abogado no está en el directorio, el correo va al aviso general y hay que reenviarlo a mano.
  // El aviso solo tiene sentido si el cliente pidió un abogado concreto y no se ha encontrado.
  // Si no pidió ninguno (p. ej. "quiero hablar con una persona" o "con administración"), el correo va al aviso general y es lo esperado.
  const pidioAbogado = Boolean(payload.lawyerName && payload.lawyerName.trim());
  const notFound = lawyer || !pidioAbogado
    ? ""
    : `<p style="margin:0 0 24px; color:#b45309;">El abogado solicitado (${value(payload.lawyerName)}) no está en el directorio: revisar a mano.</p>`;

  return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0; padding:0; background-color:#f4f6f8; font-family:Arial, sans-serif; color:#1f2937;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:30px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff; border-radius:14px; overflow:hidden; box-shadow:0 8px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background:#070b2a; padding:28px 32px; text-align:center;">
              <a href="https://www.eliasymunozabogados.com/" target="_blank" style="text-decoration:none;">
                <img src="https://www.eliasymunozabogados.com/themes/eliasymunoz/logo.svg" alt="G. Elías y Muñoz Abogados" width="220" style="display:block; margin:0 auto 18px; width:220px; max-width:220px; height:auto; border:0;" />
              </a>
              <p style="margin:8px 0 0; color:#d7d9e8; font-size:14px;">Caso derivado desde el asistente de IA</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <div style="background:#070b2a; color:#ffffff; padding:18px; border-radius:10px; text-align:center; margin-bottom:24px;">
                <p style="margin:0; font-size:13px; color:#d7d9e8;">Tipo de aviso</p>
                <p style="margin:5px 0 0; font-size:20px; font-weight:bold;">Derivación a abogado</p>
                <p style="margin:8px 0 0; font-size:15px; color:#d7d9e8;">Abogado: <strong style="color:#ffffff;">${pidioAbogado ? value(payload.lawyerName) : "Sin abogado concreto (aviso general)"}</strong></p>
              </div>
              ${notFound}
              <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin-bottom:24px;">
                <tr><td colspan="2" style="padding:12px; background:#070b2a; color:#ffffff; font-weight:bold;">Datos del cliente</td></tr>
                <tr><td ${LABEL_CELL}>Nombre</td><td ${VALUE_CELL}>${value(nombreParaCorreo(payload.clientName ?? ""))}</td></tr>
                <tr><td ${LABEL_CELL}>Teléfono</td><td ${VALUE_CELL}>${value(payload.clientPhone)}</td></tr>
                <tr><td ${LABEL_CELL}>Email</td><td ${VALUE_CELL}>${value(payload.clientEmail)}</td></tr>
              </table>
              <div style="background:#f7f7fb; border-left:4px solid #070b2a; padding:18px 20px; border-radius:8px;">
                <p style="margin:0 0 8px; font-weight:bold; color:#070b2a;">Resumen del caso:</p>
                <p style="margin:0; line-height:1.6; color:#374151;">${summary}</p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:#f7f7fb; padding:18px 32px; text-align:center; color:#6b7280; font-size:12px;">
              Este mensaje ha sido generado automáticamente por el asistente de IA.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ¿Ya salió un aviso igual (mismo teléfono y mismos destinatarios) en los últimos 10 minutos?
async function yaAvisado(run: typeof query, to: string, phone: string): Promise<boolean> {
  const { rows } = await run(
    `SELECT 1 FROM eliasymunozabogados_emails
     WHERE asunto = '${ASUNTO_DERIVACION}' AND estado = 'enviado' AND destinatarios = $1
       AND texto LIKE '%' || $2 || '%' AND created_at > NOW() - INTERVAL '10 minutes'
     LIMIT 1`,
    [to, phone]
  );
  return rows.length > 0;
}

// Derivación a un abogado interno: guarda el lead y responde; el resumen por correo sale justo después.
// Devuelve false si ya se había enviado el mismo aviso hace poco (cliente que repite la petición en la llamada).
export async function handleDerivar(payload: DerivarPayload): Promise<boolean> {
  const leadId = await guardarLead(payload);

  // Solo al abogado derivado. Si no se puede identificar (o su correo no es válido), al aviso general del despacho.
  const lawyer = findLawyer(payload.lawyerName);
  const to = lawyer && isSendableLawyerEmail(lawyer.email) ? lawyer.email : requireEnv("EMAIL_NOTIFY_TO");
  const phone = (payload.clientPhone ?? "").trim();
  const correo = { to, subject: ASUNTO_DERIVACION, html: renderDerivarEmail(payload, lawyer) };

  // Sin teléfono no se puede saber si está repetido ni hay bloqueo: se envía antes de responder.
  if (!phone) {
    await sendMail(correo);
    return true;
  }
  if (await yaAvisado(query, to, phone)) return false;

  // Con el lead guardado se responde ya a la IA: en la llamada, el cliente no espera al servidor de correo.
  enSegundoPlano("derivar", avisarAlAbogado(correo, phone, leadId));
  return true;
}

// Bloqueo por teléfono: si la IA repite la herramienta mientras sale el primer correo, la segunda vez espera y lo ve.
async function avisarAlAbogado(correo: { to: string; subject: string; html: string }, phone: string, leadId: number | null): Promise<void> {
  await conBloqueoDeAviso(phone, async (run) => {
    if (await yaAvisado(run, correo.to, phone)) return;
    try {
      await sendMail(correo);
    } catch (error) {
      // El lead ya está guardado: queda la incidencia y una nota visible en el panel para que alguien llame.
      reportIncident("derivar", error);
      if (leadId) {
        await anotarEnLead(run, leadId, "No se pudo enviar el correo de esta derivación. Avisad al abogado y llamad a esta persona.");
      }
    }
  });
}

async function guardarLead(payload: DerivarPayload): Promise<number | null> {
  // Un valor sin rellenar del agente de voz ("{{sessionId}}") no sirve como identificador: se usa el teléfono.
  const givenSession = payload.sessionId && !/^\{\{.*\}\}$/.test(payload.sessionId.trim()) ? payload.sessionId : "";
  const sessionId = givenSession || payload.clientPhone || "";

  const { rows } = await query<{ id: number }>(
    `INSERT INTO ${LEADS_TABLE} (session_id, name, phone, email, summary, source, status, gestion_estado)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending_contact', 'derivado')
     ON CONFLICT (session_id) DO UPDATE SET name = COALESCE(NULLIF(EXCLUDED.name, ''), eliasymunozabogados_leads.name), phone = EXCLUDED.phone, email = COALESCE(NULLIF(EXCLUDED.email, ''), eliasymunozabogados_leads.email), summary = EXCLUDED.summary, source = EXCLUDED.source, status = EXCLUDED.status, fecha = EXCLUDED.fecha, modalidad = EXCLUDED.modalidad, gestion_estado = EXCLUDED.gestion_estado, cita_inicio = EXCLUDED.cita_inicio
     RETURNING id`,
    [sessionId, payload.clientName ?? "", payload.clientPhone ?? "", payload.clientEmail ?? "", payload.summaryCase ?? "", payload.source || "Llamada de voz"]
  );
  programarValoracion(sessionId);
  return rows[0]?.id ?? null;
}
