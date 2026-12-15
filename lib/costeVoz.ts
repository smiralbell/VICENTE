// Control del coste en las llamadas: antes de registrar una solicitud, la IA tiene que haber dicho los 50 euros y el
// cliente tiene que haber contestado. Está en el prompt, pero alguna vez se lo salta, así que lo comprueba el servidor.
import type { RetellToolCall } from "./retellTool";

type Turno = { role: string; content: string };

const COSTE = /\b(50|cincuenta)\s*(€|euros)/i;

export const FALTA_COSTE =
  "Todavía no está enviada: falta decirle el coste y que lo acepte. Díselo ahora y espera su respuesta: «La consulta cuesta 50 euros. " +
  "No se pagan ahora: se los cobrará el despacho cuando acuerden el día. Yo no le agendo la cita, le paso su caso a un abogado y, si podemos " +
  "ayudarle, le llamará a este número. ¿Le parece bien?». Si acepta, vuelve a usar la herramienta. No hables de fallos ni digas que ya está enviada.";

// Retell manda la conversación hasta el momento de usar la herramienta: por turnos y, además, en un solo texto.
function turnosDe(call: RetellToolCall): Turno[] {
  if (Array.isArray(call.transcript_object) && call.transcript_object.length) {
    return call.transcript_object.map((turno) => ({ role: turno.role ?? "", content: turno.content ?? "" }));
  }
  return (call.transcript ?? "")
    .split("\n")
    .map((linea) => linea.match(/^(Agent|User):\s*(.*)$/))
    .flatMap((partes) => (partes ? [{ role: partes[1].toLowerCase(), content: partes[2] }] : []));
}

// true si falta informar del coste. Sin transcripción no se puede saber: se deja pasar, para no perder una solicitud.
export function faltaCoste(call: RetellToolCall, summaryCase: string): boolean {
  if (/^\s*CAMBIO DE CITA/i.test(summaryCase)) return false;
  const turnos = turnosDe(call);
  if (turnos.length === 0) return false;

  // Se junta lo que dice la IA: si la interrumpen, «cincuenta» y «euros» quedan en turnos distintos.
  let dicho = "";
  const informado = turnos.findIndex((turno) => {
    if (turno.role !== "agent") return false;
    dicho = `${dicho} ${turno.content}`;
    return COSTE.test(dicho);
  });
  return informado < 0 || !turnos.slice(informado + 1).some((turno) => turno.role === "user" && turno.content.trim() !== "");
}
