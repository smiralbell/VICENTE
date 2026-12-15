// Avisos por correo al despacho que salen después de responder a la IA: en la llamada, el cliente no espera al
// servidor de correo. Los usan la solicitud de consulta y la derivación a un abogado.
import { query, transaction } from "./db";
import { reportIncident } from "./incidents";

const NOTAS_TABLE = "eliasymunozabogados_lead_notas";

// Avisos que se están enviando. Las pruebas esperan a que terminen con avisosPendientes().
const pendientes = new Set<Promise<void>>();

export function enSegundoPlano(origen: string, aviso: Promise<void>): void {
  const tarea = aviso.catch((error) => reportIncident(origen, error));
  pendientes.add(tarea);
  void tarea.finally(() => pendientes.delete(tarea));
}

export async function avisosPendientes(): Promise<void> {
  await Promise.all(Array.from(pendientes));
}

// Comprobar si ya se avisó y enviar el aviso, de uno en uno por teléfono (ver saveTranscriptOnce en callFlows).
export async function conBloqueoDeAviso(telefono: string, fn: (run: typeof query) => Promise<void>): Promise<void> {
  await transaction(async (run) => {
    await run(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`aviso:${telefono}`]);
    await fn(run);
  });
}

export async function anotarEnLead(run: typeof query, leadId: number, texto: string): Promise<void> {
  await run(`INSERT INTO ${NOTAS_TABLE} (lead_id, texto, autor) VALUES ($1, $2, 'Sistema')`, [leadId, texto]);
}
