// Solicitud de consulta sin fecha (desde el 11/12/2026 la IA ya no agenda citas).
// La IA recoge los datos y el caso, el lead se guarda y el despacho recibe un correo: un abogado revisa el caso
// y, si puede ayudar, llama al cliente para acordar el día. La usan el chat web y los agentes de voz.
import { query, transaction } from "./db";
import { citasRecipients, sendMail } from "./email";
import { reportIncident } from "./incidents";
import { validatePhone } from "./phone";
import { programarValoracion } from "./valoracion";
import { ASUNTO_DERIVACION } from "./derivar";
import { ASK_NAME, NOMBRE_NO_DADO, emailOrFromSummary, isNameRefused, isRealName, knownContact, nombreParaCorreo, pickEmail, pickName } from "./leadData";

const LEADS_TABLE = "eliasymunozabogados_leads";
const NOTAS_TABLE = "eliasymunozabogados_lead_notas";

export const ASUNTO_SOLICITUD = "NUEVA SOLICITUD DE CONSULTA";
export const ASUNTO_SIN_TERMINAR = "LLAMADA SIN TERMINAR";
// Retell repite a veces la herramienta y call_analyzed puede llegar dos veces: un aviso por persona en este tiempo.
const MINUTOS_SIN_REPETIR_SOLICITUD = 10;
const MINUTOS_SIN_REPETIR_SIN_TERMINAR = 30;

// Lo que recibe la IA cuando la solicitud queda guardada. Empieza siempre igual: callFlows lo usa para saber si se registró.
export const SOLICITUD_REGISTRADA =
  "Solicitud registrada. El despacho ha recibido el aviso: un abogado revisará el caso con lo que ha contado y, si puede ayudarle, " +
  "le llamará para acordar un día. Díselo al cliente con naturalidad. No confirmes ningún día ni hora: todavía no hay cita, la acordará el abogado.";

// En una llamada el proceso ya se ha explicado al decir el coste: si se repite aquí, la IA lo dice dos veces.
const SOLICITUD_REGISTRADA_VOZ =
  "Solicitud registrada. El despacho ha recibido el aviso. Confírmalo con la frase corta de tus instrucciones, " +
  "sin volver a explicar que un abogado revisará el caso y le llamará. No confirmes ningún día ni hora: todavía no hay cita.";

const FALTA_TELEFONO =
  "Falta un teléfono de contacto válido. Pídelo de forma natural, por ejemplo: «¿Me indica un teléfono de contacto, por favor?». No hables de formatos ni de fallos.";

export type CanalSolicitud = "chat" | "llamada";

export type SolicitudInput = {
  name?: string;
  phone: string;
  email?: string;
  summaryCase: string;
  // Origen que se guarda en el lead ("Web chat", "Llamada de voz"...).
  source: string;
  canal: CanalSolicitud;
  sessionId: string;
};

const CANAL_TEXTO: Record<CanalSolicitud, string> = { chat: "Chat de la web", llamada: "Llamada con la IA" };

export async function registrarSolicitud(input: SolicitudInput): Promise<string> {
  const phone = validatePhone(input.phone);
  if (!phone.valid || !phone.phone) return FALTA_TELEFONO;
  const telefono = phone.phone;

  // Lo que no rellene la IA se completa con lo que ya sabemos de esta persona (p. ej. el formulario).
  // Si la base de datos falla, se sigue: lo importante es que el despacho reciba el aviso.
  const known = await knownContact(telefono).catch((error) => {
    reportIncident("solicitud", error);
    return { name: "", email: "" };
  });
  const name = pickName(input.name, known.name);
  // Sin nombre el abogado no sabe a quién llama: la IA lo pide (hasta NOMBRE_MAX_INTENTOS veces) y vuelve a intentarlo.
  if (!isRealName(name)) return ASK_NAME;
  const email = pickEmail(emailOrFromSummary(input.email ?? "", input.summaryCase), known.email);
  const datos: DatosLead = { name, telefono, email, summary: input.summaryCase, source: input.source };

  const guardado = await guardarSolicitud(input.sessionId, datos).catch((error) => {
    reportIncident("solicitud", error);
    return null;
  });
  if (guardado) programarValoracion(guardado.sessionId);

  const correo = {
    to: citasRecipients(),
    subject: `${ASUNTO_SOLICITUD}: ${isNameRefused(name) ? telefono : name}`,
    html: renderAviso({
      cabecera: "Solicitud recibida desde el asistente de IA",
      titulo: "Nueva solicitud de consulta",
      detalle: "Un abogado debe revisar el caso y, si podéis ayudarle, llamarle para acordar un día. La IA no ha agendado ninguna cita.",
      nombre: nombreParaCorreo(name),
      telefono,
      email,
      canal: CANAL_TEXTO[input.canal],
      resumen: input.summaryCase,
    }),
  };

  const registrada = input.canal === "llamada" ? SOLICITUD_REGISTRADA_VOZ : SOLICITUD_REGISTRADA;

  // Sin base de datos no hay lead ni forma de evitar repetidos: se envía el correo antes de responder.
  if (!guardado) {
    await sendMail(correo); // si también falla, lanza: quien llama lo registra como incidencia
    return registrada;
  }

  // Con el lead guardado se responde ya a la IA y el correo sale justo después: en la llamada, el cliente no
  // espera al servidor de correo. Si el correo falla, la IA tampoco lo sabría: queda la incidencia y la nota.
  enSegundoPlano(avisarAlDespacho(telefono, name, correo, guardado, input.canal));
  return registrada;
}

// Avisos que se están enviando después de responder. Las pruebas esperan a que terminen con avisosPendientes().
const pendientes = new Set<Promise<void>>();

function enSegundoPlano(aviso: Promise<void>): void {
  const tarea = aviso.catch((error) => reportIncident("solicitud", error));
  pendientes.add(tarea);
  void tarea.finally(() => pendientes.delete(tarea));
}

export async function avisosPendientes(): Promise<void> {
  await Promise.all(Array.from(pendientes));
}

async function avisarAlDespacho(
  telefono: string,
  name: string,
  correo: { to: string; subject: string; html: string },
  guardado: SolicitudGuardada,
  canal: CanalSolicitud
): Promise<void> {
  // Bloqueo por teléfono: si llegan dos solicitudes a la vez (la IA repite la herramienta), la segunda espera
  // a la primera y ve su correo, en lugar de enviar otro.
  await conBloqueoDeAviso(telefono, async (run) => {
    // La misma solicitud repetida en poco tiempo no se vuelve a enviar; si el caso ha cambiado, sí.
    // En el chat, si la conversación ya tenía un caso, es la misma solicitud aunque la IA la haya escrito con otras palabras
    // (p. ej. el cliente pregunta «¿ya tenéis mi caso?» y la IA registra otra vez). El lead ya guarda el último resumen.
    const mismaSolicitud = !guardado.resumenCambiado || (canal === "chat" && guardado.teniaResumen);
    if (mismaSolicitud && (await avisoReciente(run, telefono, [ASUNTO_SOLICITUD], MINUTOS_SIN_REPETIR_SOLICITUD))) return;
    if (guardado.leadId && isNameRefused(name)) {
      await nota(run, guardado.leadId, `${NOMBRE_NO_DADO}.`);
    }
    try {
      await sendMail(correo);
    } catch (error) {
      // El lead ya está guardado: queda la incidencia y una nota visible en el panel para que alguien llame.
      reportIncident("solicitud", error);
      if (guardado.leadId) {
        await nota(run, guardado.leadId, "No se pudo enviar al despacho el correo de esta solicitud. Revisad el caso y llamad a esta persona.");
      }
    }
  });
}

async function nota(run: typeof query, leadId: number, texto: string): Promise<void> {
  await run(`INSERT INTO ${NOTAS_TABLE} (lead_id, texto, autor) VALUES ($1, $2, 'Sistema')`, [leadId, texto]);
}

// Comprobar si ya se avisó y enviar el aviso, de uno en uno por teléfono (ver saveTranscriptOnce en callFlows).
async function conBloqueoDeAviso(telefono: string, fn: (run: typeof query) => Promise<void>): Promise<void> {
  await transaction(async (run) => {
    await run(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`aviso:${telefono}`]);
    await fn(run);
  });
}

type DatosLead = { name: string; telefono: string; email: string; summary: string; source: string };
type SolicitudGuardada = { leadId: number | null; sessionId: string; resumenCambiado: boolean; teniaResumen: boolean };

// Guarda la solicitud en el lead de la sesión. Cada lead guarda una sola cita: si el de esta sesión ya tiene una
// (de antes de este cambio), la solicitud va en un lead aparte «<sesión>#solicitud-…», que se reutiliza después.
async function guardarSolicitud(sessionIdBase: string, datos: DatosLead): Promise<SolicitudGuardada> {
  const { rows } = await query<{ cita_inicio: Date | null; summary: string | null }>(
    `SELECT cita_inicio, summary FROM ${LEADS_TABLE} WHERE session_id = $1 LIMIT 1`,
    [sessionIdBase]
  );
  let sessionId = sessionIdBase;
  let anterior = rows[0]?.summary ?? null;
  if (rows[0]?.cita_inicio) {
    const previa = await query<{ session_id: string; summary: string | null }>(
      `SELECT session_id, summary FROM ${LEADS_TABLE}
       WHERE left(session_id, length($1) + 11) = $1 || '#solicitud-' AND cita_inicio IS NULL
       ORDER BY id DESC LIMIT 1`,
      [sessionIdBase]
    );
    sessionId = previa.rows[0]?.session_id ?? `${sessionIdBase}#solicitud-${Date.now()}`;
    anterior = previa.rows[0]?.summary ?? null;
  }
  const leadId = await guardarLead(sessionId, datos);
  const resumenAnterior = (anterior ?? "").trim();
  return { leadId, sessionId, resumenCambiado: resumenAnterior !== datos.summary.trim(), teniaResumen: resumenAnterior !== "" };
}

// Una solicitud nueva vuelve a dejar el lead como pendiente de gestionar. No toca citas ni la valoración del despacho.
async function guardarLead(sessionId: string, datos: DatosLead): Promise<number | null> {
  const { rows } = await query<{ id: number }>(
    `INSERT INTO ${LEADS_TABLE} (session_id, name, phone, email, summary, source, status, gestion_estado)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending_contact', 'pendiente')
     ON CONFLICT (session_id) DO UPDATE SET name = COALESCE(NULLIF(EXCLUDED.name, ''), ${LEADS_TABLE}.name), phone = EXCLUDED.phone,
       email = COALESCE(NULLIF(EXCLUDED.email, ''), ${LEADS_TABLE}.email), summary = EXCLUDED.summary, source = EXCLUDED.source,
       status = EXCLUDED.status, gestion_estado = EXCLUDED.gestion_estado
     RETURNING id`,
    [sessionId, datos.name, datos.telefono, datos.email, datos.summary, datos.source]
  );
  return rows[0]?.id ?? null;
}

// ¿Ya salió hace poco un aviso de alguno de estos tipos para este teléfono? Los asuntos son constantes del código.
async function avisoReciente(run: typeof query, telefono: string, asuntos: string[], minutos: number): Promise<boolean> {
  const tipos = asuntos.map((asunto) => `asunto LIKE '${asunto}%'`).join(" OR ");
  const { rows } = await run(
    `SELECT 1 FROM eliasymunozabogados_emails
     WHERE estado = 'enviado' AND (${tipos}) AND texto LIKE '%' || $1 || '%' AND created_at > NOW() - make_interval(mins => $2)
     LIMIT 1`,
    [telefono, minutos]
  );
  return rows.length > 0;
}

export type LlamadaSinTerminar = { name: string; phone: string; email: string; resumen: string };

// La persona contó su caso en la llamada pero colgó antes de que la IA registrara la solicitud: el despacho se entera igual.
export async function avisarLlamadaSinTerminar(llamada: LlamadaSinTerminar): Promise<void> {
  const telefono = validatePhone(llamada.phone).phone || llamada.phone;
  const conNombre = isRealName(llamada.name) && !isNameRefused(llamada.name);
  const asuntos = [ASUNTO_SOLICITUD, ASUNTO_SIN_TERMINAR, ASUNTO_DERIVACION];
  await conBloqueoDeAviso(telefono, async (run) => {
    if (await avisoReciente(run, telefono, asuntos, MINUTOS_SIN_REPETIR_SIN_TERMINAR)) return;

    try {
      await sendMail({
        to: citasRecipients(),
        subject: `${ASUNTO_SIN_TERMINAR}: ${conNombre ? llamada.name.trim() : telefono}`,
        html: renderAviso({
          cabecera: "Llamada atendida por el asistente de IA",
          titulo: "Colgó antes de dejar registrada la solicitud",
          detalle: "La persona contó su caso, pero la llamada terminó antes de registrarlo. Revisad el caso y, si podéis ayudarle, llamadle.",
          nombre: conNombre ? llamada.name.trim() : isNameRefused(llamada.name) ? NOMBRE_NO_DADO : "No ha dado su nombre: colgó antes",
          telefono,
          email: llamada.email,
          canal: CANAL_TEXTO.llamada,
          resumen: llamada.resumen,
        }),
      });
    } catch (error) {
      reportIncident("llamada-sin-terminar", error);
    }
  });
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

type Aviso = { cabecera: string; titulo: string; detalle: string; nombre: string; telefono: string; email: string; canal: string; resumen: string };

const LABEL_CELL = 'style="padding:12px; background:#f7f7fb; border:1px solid #e5e7eb; font-weight:bold; color:#070b2a; width:140px;"';
const VALUE_CELL = 'style="padding:12px; border:1px solid #e5e7eb;"';

// Mismo diseño que el resto de correos del despacho. Nombre y teléfono van siempre.
function renderAviso(aviso: Aviso): string {
  const value = (text: string) => (text.trim() ? escapeHtml(text.trim()) : "No indicado");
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
              <p style="margin:8px 0 0; color:#d7d9e8; font-size:14px;">${escapeHtml(aviso.cabecera)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <div style="background:#070b2a; color:#ffffff; padding:18px; border-radius:10px; text-align:center; margin-bottom:24px;">
                <p style="margin:0; font-size:20px; font-weight:bold;">${escapeHtml(aviso.titulo)}</p>
                <p style="margin:8px 0 0; font-size:14px; color:#d7d9e8;">${escapeHtml(aviso.detalle)}</p>
              </div>
              <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin-bottom:24px;">
                <tr><td ${LABEL_CELL}>Nombre</td><td ${VALUE_CELL}>${value(aviso.nombre)}</td></tr>
                <tr><td ${LABEL_CELL}>Teléfono</td><td ${VALUE_CELL}>${value(aviso.telefono)}</td></tr>
                <tr><td ${LABEL_CELL}>Email</td><td ${VALUE_CELL}>${value(aviso.email)}</td></tr>
                <tr><td ${LABEL_CELL}>Canal</td><td ${VALUE_CELL}>${value(aviso.canal)}</td></tr>
              </table>
              <div style="background:#f7f7fb; border-left:4px solid #070b2a; padding:18px 20px; border-radius:8px;">
                <p style="margin:0 0 8px; font-weight:bold; color:#070b2a;">Resumen del caso:</p>
                <p style="margin:0; line-height:1.6; color:#374151;">${value(aviso.resumen).replace(/\n/g, "<br/>")}</p>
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
