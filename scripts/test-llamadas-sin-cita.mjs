// Pruebas de las llamadas sin cita: si la persona cuelga antes de registrar la solicitud, el despacho recibe igualmente un correo.
// Ejecutar desde la raíz del proyecto:  node --test scripts/test-llamadas-sin-cita.mjs   (Node 22.18+ o 24)
//
// Sin llamadas ni correos reales: lib/db, lib/openai, lib/env, lib/email, lib/incidents, lib/valoracion y lib/retell
// se cambian por stubs. Nombres, teléfonos y casos inventados.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { useStubs } from "./test-stubs/loader.mjs";

const STUBS = new URL("./test-stubs/", import.meta.url);
useStubs({
  "lib/db.ts": new URL("mcp-db.ts", STUBS).href,
  "lib/openai.ts": new URL("mcp-openai.ts", STUBS).href,
  "lib/env.ts": new URL("env.ts", STUBS).href,
  "lib/email.ts": new URL("email.ts", STUBS).href,
  "lib/incidents.ts": new URL("incidents.ts", STUBS).href,
  "lib/valoracion.ts": new URL("valoracion.ts", STUBS).href,
  "lib/retell.ts": new URL("retell.ts", STUBS).href,
});

const db = await import("./test-stubs/mcp-db.ts");
const openai = await import("./test-stubs/mcp-openai.ts");
const email = await import("./test-stubs/email.ts");
const incidents = await import("./test-stubs/incidents.ts");
const valoracion = await import("./test-stubs/valoracion.ts");
const retell = await import("./test-stubs/retell.ts");
const { handleRetellCallEvent, handleInboundCall } = await import("../lib/callFlows.ts");
const { handleOutbound } = await import("../lib/outbound.ts");

const TELEFONO = "+34612345678";
let correoReciente = [];
function handler(text) {
  if (/FROM eliasymunozabogados_emails/.test(text)) return correoReciente;
  if (/SELECT id, name, email, summary FROM eliasymunozabogados_leads/.test(text)) return [{ id: 5, name: null, email: null, summary: null }];
  return [];
}

// Lo que responde la auditoría de la llamada (el modelo, simulado).
function auditoria(extra = {}) {
  openai.setReply(
    JSON.stringify({
      user_requested_derivation: false,
      user_requested_appointment: true,
      user_requested_appointment_change: false,
      user_requested_appointment_cancel: false,
      cancelled_booking_in_call: false,
      used_derivation_tool: false,
      used_appointment_tool: false,
      problem: null,
      explanation: "Contó su caso y colgó.",
      outcome: "cliente_desistio",
      caso_contado: true,
      rechazo_consulta: false,
      nombre_cliente: null,
      resumen_caso: "Le han despedido tras cuatro años.",
      ...extra,
    })
  );
}

const conversacion = [
  { role: "agent", content: "Hola, soy María, la IA del despacho. ¿En qué puedo ayudarle?" },
  { role: "user", content: "Me han despedido después de cuatro años" },
];

function llamadaAnalizada(entries = conversacion, call = {}) {
  return {
    event: "call_analyzed",
    call: {
      call_id: `call_${Math.random().toString(36).slice(2)}`,
      agent_id: "agent_entrante",
      to_number: TELEFONO,
      retell_llm_dynamic_variables: { phone: TELEFONO },
      transcript_with_tool_calls: entries,
      call_analysis: { call_summary: "The caller was dismissed." },
      disconnection_reason: "user_hangup",
      ...call,
    },
  };
}

const herramienta = (name, result) => [
  { role: "tool_call_invocation", name, arguments: "{}", tool_call_id: "t1" },
  { role: "tool_call_result", tool_call_id: "t1", content: result },
];

const avisosSinTerminar = () => email.sent.filter((c) => /^LLAMADA SIN TERMINAR/.test(c.subject));

beforeEach(() => {
  db.reset();
  db.setHandler(handler);
  openai.reset();
  email.reset();
  incidents.reset();
  valoracion.reset();
  retell.reset();
  correoReciente = [];
  auditoria();
});

test("cuelga antes de dar el nombre: el despacho recibe el correo con el teléfono y el caso", async () => {
  await handleRetellCallEvent(llamadaAnalizada());

  const avisos = avisosSinTerminar();
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].subject, /\+34612345678/);
  assert.match(avisos[0].html, /\+34612345678/);
  assert.match(avisos[0].html, /No ha dado su nombre: colgó antes/);
  assert.match(avisos[0].html, /Le han despedido tras cuatro años/);
  assert.ok(valoracion.programadas.includes(TELEFONO), "la IA valora el caso");
});

test("cuelga después de dar el nombre pero antes de registrar: el correo lleva su nombre", async () => {
  auditoria({ nombre_cliente: "Ana Prueba" });
  await handleRetellCallEvent(llamadaAnalizada());

  assert.match(avisosSinTerminar()[0].html, /Ana Prueba/);
  assert.match(avisosSinTerminar()[0].subject, /Ana Prueba/);
});

test("llamada de salida (formulario): el correo usa el nombre del formulario", async () => {
  await handleRetellCallEvent(llamadaAnalizada(conversacion, { agent_id: "agent_saliente", retell_llm_dynamic_variables: { phone: TELEFONO, name: "Marta Prueba" } }));

  assert.match(avisosSinTerminar()[0].html, /Marta Prueba/);
});

test("si la solicitud quedó registrada en la llamada, no sale un segundo correo", async () => {
  await handleRetellCallEvent(llamadaAnalizada([...conversacion, ...herramienta("registrar_solicitud", "Solicitud registrada. El despacho ha recibido el aviso.")]));
  assert.equal(avisosSinTerminar().length, 0);
});

test("si la herramienta solo pidió el nombre y la persona colgó, sí sale el correo", async () => {
  await handleRetellCallEvent(llamadaAnalizada([...conversacion, ...herramienta("registrar_solicitud", "Falta el nombre del cliente. Pídeselo...")]));
  assert.equal(avisosSinTerminar().length, 1);
});

test("si se derivó a un abogado, no sale el correo de llamada sin terminar", async () => {
  await handleRetellCallEvent(llamadaAnalizada([...conversacion, ...herramienta("derivar_interno", "Caso derivado al despacho. Se ha avisado al abogado y el cliente será contactado.")]));
  assert.equal(avisosSinTerminar().length, 0);
});

test("si rechaza la consulta o no contó ningún caso, no se avisa", async () => {
  auditoria({ rechazo_consulta: true });
  await handleRetellCallEvent(llamadaAnalizada());
  auditoria({ caso_contado: false });
  await handleRetellCallEvent(llamadaAnalizada());
  assert.equal(avisosSinTerminar().length, 0);
});

test("si ya salió un aviso de este teléfono hace poco (evento repetido), no se repite", async () => {
  correoReciente = [{ existe: 1 }];
  await handleRetellCallEvent(llamadaAnalizada());

  assert.equal(avisosSinTerminar().length, 0);
  const consulta = db.calls.find((c) => /FROM eliasymunozabogados_emails/.test(c.text));
  assert.match(consulta.text, /LLAMADA SIN TERMINAR/);
  assert.match(consulta.text, /NUEVA SOLICITUD/);
  assert.match(consulta.text, /DERIVACIÓN/);
});

test("fallo del correo: salta una incidencia", async () => {
  email.setFailing(true);
  await handleRetellCallEvent(llamadaAnalizada());

  assert.equal(incidents.reported.length, 1);
  assert.match(incidents.reported[0].message, /Correo NO enviado/);
});

test("call_ended no envía el aviso (lo hace call_analyzed, con la transcripción completa)", async () => {
  await handleRetellCallEvent({ ...llamadaAnalizada(), event: "call_ended" });
  assert.equal(email.sent.length, 0);
});

test("llamada entrante y saliente: los agentes ya no reciben horas libres para agendar", async () => {
  const entrante = await handleInboundCall({ call_inbound: { from_number: TELEFONO } });
  assert.ok(!("huecos_libres" in entrante.call_inbound.dynamic_variables));

  assert.equal(await handleOutbound({ name: "Marta Prueba", phone: "612345678", summaryCase: "Divorcio" }), "called");
  assert.equal(retell.llamadas.length, 1);
  assert.ok(!("huecos_libres" in retell.llamadas[0].dynamicVariables));
  assert.ok(valoracion.programadas.includes(TELEFONO), "el formulario también se valora");
});

const avisosAnulacion = () => email.sent.filter((c) => /ANULACI|CITA ANULADA/.test(c.subject));

test("cambio de cita registrado como solicitud: la cita que tenía NO se anula (el despacho llama para moverla)", async () => {
  auditoria({ user_requested_appointment_change: true, caso_contado: false });
  await handleRetellCallEvent(
    llamadaAnalizada([...conversacion, ...herramienta("registrar_solicitud", "Solicitud registrada. El despacho ha recibido el aviso.")])
  );
  assert.equal(avisosAnulacion().length, 0);
});

test("pide cambiar la cita pero cuelga sin registrar nada: se avisa al despacho como antes (anulación)", async () => {
  auditoria({ user_requested_appointment_change: true, caso_contado: false });
  await handleRetellCallEvent(llamadaAnalizada());
  assert.equal(avisosAnulacion().length, 1);
});

test("pide anular la cita: se avisa al despacho como antes", async () => {
  auditoria({ user_requested_appointment_cancel: true, caso_contado: false });
  await handleRetellCallEvent(llamadaAnalizada());
  assert.equal(avisosAnulacion().length, 1);
});

test("si la gestión de la cita falla, el aviso de «colgó antes» sale igualmente", async () => {
  auditoria({ user_requested_appointment_cancel: true });
  // Falla solo el bloqueo de citas (la anulación); el resto de la base responde normal.
  db.setHandler((text, params) => {
    if (/pg_advisory_xact_lock/.test(text) && String(params?.[0]).startsWith("citas:")) throw new Error("fallo en citas");
    return handler(text);
  });
  await handleRetellCallEvent(llamadaAnalizada());
  assert.equal(avisosSinTerminar().length, 1);
  assert.ok(incidents.reported.some((i) => /fallo en citas/.test(i.message)));
});
