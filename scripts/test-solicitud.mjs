// Pruebas de la solicitud de consulta sin fecha (la IA ya no agenda): chat web y agentes de voz.
// Ejecutar desde la raíz del proyecto:  node --test scripts/test-solicitud.mjs   (Node 22.18+ o 24)
//
// Sin base de datos, sin correo, sin Retell y sin OpenAI: lib/db, lib/email, lib/incidents, lib/valoracion,
// lib/openai y lib/env se cambian por los stubs de scripts/test-stubs/. Nombres y teléfonos inventados.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { useStubs } from "./test-stubs/loader.mjs";

const STUBS = new URL("./test-stubs/", import.meta.url);
useStubs({
  "lib/db.ts": new URL("mcp-db.ts", STUBS).href,
  "lib/openai.ts": new URL("mcp-openai.ts", STUBS).href,
  "lib/env.ts": new URL("env.ts", STUBS).href,
  "lib/email.ts": new URL("email.ts", STUBS).href,
  "lib/incidents.ts": new URL("incidents.ts", STUBS).href,
  "lib/valoracion.ts": new URL("valoracion.ts", STUBS).href,
});

const db = await import("./test-stubs/mcp-db.ts");
const email = await import("./test-stubs/email.ts");
const incidents = await import("./test-stubs/incidents.ts");
const valoracion = await import("./test-stubs/valoracion.ts");
const { registrarSolicitud: registrarSinEsperar } = await import("../lib/solicitud.ts");
const { avisosPendientes } = await import("../lib/avisoDespacho.ts");
const { NAME_REFUSED, NOMBRE_MAX_INTENTOS } = await import("../lib/leadData.ts");
const { CHAT_TOOLS, executeTool: executeToolSinEsperar } = await import("../lib/chat/tools.ts");
const { AGENT_SYSTEM_PROMPT } = await import("../lib/chat/prompt.ts");
const { buildSystemPrompt } = await import("../lib/chat/agent.ts");
const { solicitudDesdeRetell: solicitudDesdeRetellSinEsperar } = await import("../lib/retellSolicitud.ts");

// El correo al despacho sale después de responder a la IA: estas pruebas esperan a que salga para revisarlo.
const yEsperarAvisos = (fn) => async (...args) => {
  const resultado = await fn(...args);
  await avisosPendientes();
  return resultado;
};
const registrarSolicitud = yEsperarAvisos(registrarSinEsperar);
const executeTool = yEsperarAvisos(executeToolSinEsperar);
const solicitudDesdeRetell = yEsperarAvisos(solicitudDesdeRetellSinEsperar);
const { handleDerivar: derivarSinEsperar } = await import("../lib/derivar.ts");
const handleDerivar = yEsperarAvisos(derivarSinEsperar);

const TELEFONO = "612345678";
const TELEFONO_E164 = "+34612345678";

// Respuestas de la base de datos falsa. Cada prueba puede cambiar lo que devuelve cada consulta.
let leadExistente = [];
let correoReciente = [];
let datosChat = [];
let solicitudPrevia = [];
let baseCaida = false;
function handler(text) {
  if (baseCaida && !/FROM eliasymunozabogados_chat_datos/.test(text)) throw new Error("base de datos caída");
  if (/FROM eliasymunozabogados_chat_datos/.test(text)) return datosChat;
  if (/SELECT name, email FROM eliasymunozabogados_leads/.test(text)) return [];
  if (/SELECT cita_inicio, summary FROM eliasymunozabogados_leads/.test(text)) return leadExistente;
  if (/SELECT session_id, summary FROM eliasymunozabogados_leads/.test(text)) return solicitudPrevia;
  if (/FROM eliasymunozabogados_emails/.test(text)) return correoReciente;
  if (/INSERT INTO eliasymunozabogados_leads/.test(text)) return [{ id: 7 }];
  return [];
}

const escrituras = () => db.calls.filter((c) => /^\s*(INSERT|UPDATE)/i.test(c.text));
const insercionLead = () => db.calls.find((c) => /INSERT INTO eliasymunozabogados_leads/.test(c.text));

beforeEach(() => {
  db.reset();
  db.setHandler(handler);
  email.reset();
  incidents.reset();
  valoracion.reset();
  leadExistente = [];
  solicitudPrevia = [];
  baseCaida = false;
  correoReciente = [];
  datosChat = [];
});

const base = { phone: TELEFONO, email: "", summaryCase: "Despido en noviembre, lleva 4 años en la empresa.", source: "Web chat", canal: "chat", sessionId: "sesion-1" };

test("lead con nombre: guarda el lead sin cita y el correo lleva nombre y teléfono", async () => {
  const respuesta = await registrarSolicitud({ ...base, name: "Laura Prueba" });

  assert.match(respuesta, /^Solicitud registrada/);
  const insert = insercionLead();
  assert.ok(insert, "se guarda el lead");
  assert.doesNotMatch(insert.text, /cita_inicio|fecha|modalidad/, "el lead no lleva cita, fecha ni modalidad");
  assert.equal(insert.params[0], "sesion-1");
  assert.equal(insert.params[1], "Laura Prueba");
  assert.equal(insert.params[2], TELEFONO_E164);

  assert.equal(email.sent.length, 1);
  const correo = email.sent[0];
  assert.match(correo.subject, /^NUEVA SOLICITUD DE CONSULTA/);
  assert.match(correo.html, /Laura Prueba/);
  assert.match(correo.html, /\+34612345678/);
  assert.match(correo.html, /Despido en noviembre/);
  assert.doesNotMatch(correo.html, /Fecha de la reunión/);
  assert.deepEqual(valoracion.programadas, ["sesion-1"], "la IA valora el caso en segundo plano");
});

test(`sin nombre: no registra y pide el nombre explicando que el abogado lo necesita (hasta ${NOMBRE_MAX_INTENTOS} veces)`, async () => {
  const respuesta = await registrarSolicitud({ ...base, name: "" });

  assert.match(respuesta, /abogado/i);
  assert.match(respuesta, new RegExp(`${NOMBRE_MAX_INTENTOS} veces`));
  assert.match(respuesta, new RegExp(NAME_REFUSED));
  assert.equal(escrituras().length, 0, "no se guarda nada");
  assert.equal(email.sent.length, 0, "no se envía correo");
});

test(`nombre rechazado tras ${NOMBRE_MAX_INTENTOS} intentos: registra y el correo lo dice`, async () => {
  const respuesta = await registrarSolicitud({ ...base, name: NAME_REFUSED });

  assert.match(respuesta, /^Solicitud registrada/);
  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].html, new RegExp(`Se le ha pedido el nombre ${NOMBRE_MAX_INTENTOS} veces y no ha querido darlo`));
  assert.match(email.sent[0].html, /\+34612345678/, "el teléfono va siempre");
  const nota = db.calls.find((c) => /INSERT INTO eliasymunozabogados_lead_notas/.test(c.text));
  assert.ok(nota, "queda una nota en el lead");
  assert.match(String(nota.params[1]), /no ha querido darlo/);
});

test("teléfono no válido: pide el teléfono y no guarda ni envía nada", async () => {
  const respuesta = await registrarSolicitud({ ...base, name: "Laura Prueba", phone: "123" });

  assert.match(respuesta, /teléfono/i);
  assert.equal(escrituras().length, 0);
  assert.equal(email.sent.length, 0);
});

test("fallo del correo: el lead queda guardado, salta una incidencia y a la IA no se le habla de fallos", async () => {
  email.setFailing(true);
  const respuesta = await registrarSolicitud({ ...base, name: "Laura Prueba" });

  assert.ok(insercionLead(), "el lead se guarda antes del correo");
  assert.equal(incidents.reported.length, 1, "salta una incidencia");
  assert.match(incidents.reported[0].message, /Correo NO enviado/);
  assert.match(respuesta, /^Solicitud registrada/);
  assert.doesNotMatch(respuesta, /error|fallo/i);
});

test("Retell repite la herramienta: no sale un segundo correo", async () => {
  correoReciente = [{ existe: 1 }];
  leadExistente = [{ cita_inicio: null, summary: base.summaryCase }];
  const respuesta = await registrarSolicitud({ ...base, name: "Laura Prueba" });

  assert.match(respuesta, /^Solicitud registrada/);
  assert.equal(email.sent.length, 0);
  const consulta = db.calls.find((c) => /FROM eliasymunozabogados_emails/.test(c.text));
  assert.match(consulta.text, /NUEVA SOLICITUD/);
  assert.ok(consulta.params.includes(TELEFONO_E164));
  assert.ok(db.calls.some((c) => /pg_advisory_xact_lock/.test(c.text) && c.params[0] === `aviso:${TELEFONO_E164}`), "comprueba y envía con bloqueo");
});

test("voz: otra llamada del mismo teléfono con otro caso en pocos minutos: sí sale el correo", async () => {
  correoReciente = [{ existe: 1 }];
  leadExistente = [{ cita_inicio: null, summary: "Otro asunto distinto" }];
  await registrarSolicitud({ ...base, canal: "llamada", source: "Llamada de voz", name: "Laura Prueba" });
  assert.equal(email.sent.length, 1);
});

test("chat: la IA vuelve a registrar la misma conversación con el resumen reescrito: no sale un segundo correo", async () => {
  // Caso real del 14/12: el cliente pregunta «¿ya tenéis mi caso?» y la IA registra otra vez con otras palabras.
  correoReciente = [{ existe: 1 }];
  leadExistente = [{ cita_inicio: null, summary: "Despido en noviembre. Lleva cuatro años en la empresa." }];
  const respuesta = await registrarSolicitud({ ...base, name: "Laura Prueba" });

  assert.match(respuesta, /^Solicitud registrada/);
  assert.equal(email.sent.length, 0, "el despacho no recibe el mismo caso dos veces");
  assert.equal(insercionLead().params[4], base.summaryCase, "el lead se queda con el último resumen");
});

test("chat: primera solicitud de la conversación aunque el teléfono tuviera un aviso reciente: sí sale el correo", async () => {
  correoReciente = [{ existe: 1 }];
  leadExistente = [];
  await registrarSolicitud({ ...base, name: "Laura Prueba" });
  assert.equal(email.sent.length, 1);
});

test("chat: la herramienta pide usarla una sola vez y no repetirla si preguntan si ya tenemos el caso", () => {
  const herramienta = CHAT_TOOLS.find((t) => (t.function?.name ?? t.name) === "registrar_solicitud");
  const descripcion = herramienta.function?.description ?? herramienta.description;
  assert.match(descripcion, /una sola vez por conversación/);
  assert.match(descripcion, /sin volver a usarla/);
});

test("responde a la IA sin esperar a que salga el correo (la espera de la llamada es más corta)", async () => {
  const soltarCorreo = email.setBlocked();
  const respuesta = await registrarSinEsperar({ ...base, name: "Laura Prueba" });

  assert.match(respuesta, /^Solicitud registrada/);
  assert.ok(insercionLead(), "el lead ya está guardado al responder");
  assert.equal(email.sent.length, 0, "el correo todavía no ha salido");
  soltarCorreo();
  await avisosPendientes();
  assert.equal(email.sent.length, 1, "y sale justo después");
});

test("correo en segundo plano que falla: incidencia y nota en el lead, sin romper nada", async () => {
  email.setFailing(true);
  const respuesta = await registrarSinEsperar({ ...base, name: "Laura Prueba" });
  await avisosPendientes();

  assert.match(respuesta, /^Solicitud registrada/);
  assert.ok(incidents.reported.some((i) => /Correo NO enviado/.test(i.message)));
  assert.ok(db.calls.some((c) => /INSERT INTO eliasymunozabogados_lead_notas/.test(c.text)));
});

test("si la base de datos falla, el despacho recibe igualmente el correo y salta una incidencia", async () => {
  baseCaida = true;
  const respuesta = await registrarSolicitud({ ...base, name: "Laura Prueba" });

  assert.match(respuesta, /^Solicitud registrada/);
  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].html, /Laura Prueba/);
  assert.ok(incidents.reported.some((i) => /base de datos caída/.test(i.message)));
});

test("si el correo falla, queda una nota en el lead para que alguien llame", async () => {
  email.setFailing(true);
  await registrarSolicitud({ ...base, name: "Laura Prueba" });

  const nota = db.calls.find((c) => /INSERT INTO eliasymunozabogados_lead_notas/.test(c.text));
  assert.match(nota.params[1], /No se pudo enviar al despacho el correo/);
});

test("si su lead ya tenía una cita, la solicitud va en un lead nuevo y la cita no se toca", async () => {
  leadExistente = [{ cita_inicio: new Date("2026-12-20T10:00:00Z"), summary: "Caso antiguo" }];
  await registrarSolicitud({ ...base, name: "Laura Prueba" });

  const insert = insercionLead();
  assert.match(insert.params[0], /^sesion-1#solicitud-\d+$/);
  assert.doesNotMatch(insert.text, /ON CONFLICT[\s\S]*cita_inicio/);
});

test("si ya hay un lead de solicitud aparte para esa persona, se reutiliza (no se crea otro cada vez)", async () => {
  leadExistente = [{ cita_inicio: new Date("2026-12-20T10:00:00Z"), summary: "Caso antiguo" }];
  solicitudPrevia = [{ session_id: "sesion-1#solicitud-1700000000000", summary: "Algo" }];
  await registrarSolicitud({ ...base, name: "Laura Prueba" });

  assert.equal(insercionLead().params[0], "sesion-1#solicitud-1700000000000");
});

test("chat: registrar_solicitud usa los datos que el cliente ya dio en la conversación", async () => {
  datosChat = [{ name: "Laura Prueba", phone: TELEFONO_E164, email: "laura@ejemplo.test", motivo: "despido" }];
  const respuesta = await executeTool("registrar_solicitud", JSON.stringify({ summaryCase: "Despido reciente" }), "chat-1");

  assert.match(respuesta, /^Solicitud registrada/);
  assert.equal(insercionLead().params[0], "chat-1");
  assert.match(email.sent[0].html, /laura@ejemplo\.test/);
  assert.match(email.sent[0].subject, /Laura Prueba/);
});

test("chat: la IA ya no tiene herramienta de agendar y el prompt no ofrece horas", () => {
  const nombres = CHAT_TOOLS.map((t) => t.function.name);
  assert.ok(nombres.includes("registrar_solicitud"));
  assert.ok(!nombres.includes("agendar_consulta"));

  assert.match(AGENT_SYSTEM_PROMPT, /registrar_solicitud/);
  assert.doesNotMatch(AGENT_SYSTEM_PROMPT, /agendar_consulta/);
  assert.match(AGENT_SYSTEM_PROMPT, /50 €|50 euros/);
  assert.match(AGENT_SYSTEM_PROMPT, /no le voy a agendar la cita ahora/i);
  assert.match(AGENT_SYSTEM_PROMPT, new RegExp(`${NOMBRE_MAX_INTENTOS} veces`));

  const sistema = buildSystemPrompt("Datos del cliente: ninguno.");
  assert.doesNotMatch(sistema, /Horas libres/);
  assert.doesNotMatch(sistema, /registrar una cita/);
});

test("chat: si el modelo intenta agendar_consulta, se registra la solicitud sin fecha", async () => {
  const args = { name: "Laura Prueba", phone: TELEFONO, summaryCase: "Herencia", horario: "15/12/2026 10:00", modalidad: "presencial" };
  const respuesta = await executeTool("agendar_consulta", JSON.stringify(args), "chat-2");

  assert.match(respuesta, /^Solicitud registrada/);
  for (const call of escrituras()) {
    assert.doesNotMatch(call.text, /cita_inicio|fecha|modalidad/);
    assert.ok(!call.params?.includes("15/12/2026 10:00"), "la hora no se guarda");
  }
  assert.doesNotMatch(email.sent[0].html, /15\/12\/2026/);
});

test("voz: /api/solicitud y la antigua /api/agendar registran la solicitud sin fecha", async () => {
  const raw = {
    call: { call_id: "call_1", direction: "inbound", from_number: TELEFONO_E164, retell_llm_dynamic_variables: {} },
    args: { name: "Pedro Prueba", summaryCase: "Herencia de su padre", consultation_day_time: "15/12/2026 10:00", modalidad: "presencial", source: "{{source}}" },
  };
  const { status, body } = await solicitudDesdeRetell(raw, "https://ejemplo.test/api/agendar");

  assert.equal(status, 200);
  assert.match(String(body.result), /^Solicitud registrada/);
  assert.match(String(body.result), /no (le )?confirmes ningún día ni hora/i);
  const insert = insercionLead();
  assert.equal(insert.params[0], TELEFONO_E164, "la sesión de voz es el teléfono");
  assert.equal(insert.params[5], "Llamada de voz");
  for (const call of escrituras()) assert.doesNotMatch(call.text, /cita_inicio|fecha|modalidad/);
  assert.match(email.sent[0].html, /Pedro Prueba/);
});

test("voz: la respuesta no pide volver a explicar que un abogado llamará (ya se dijo con el coste); el chat no cambia", async () => {
  const voz = await registrarSolicitud({ ...base, canal: "llamada", source: "Llamada de voz", name: "Laura Prueba" });
  assert.match(voz, /^Solicitud registrada/, "callFlows reconoce así que el despacho ya está avisado");
  assert.match(voz, /sin volver a explicar/);
  assert.match(voz, /No confirmes ningún día ni hora/);
  assert.doesNotMatch(voz, /Díselo al cliente/);

  const chat = await registrarSolicitud({ ...base, name: "Laura Prueba" });
  assert.match(chat, /le llamará para acordar un día\. Díselo al cliente/);
});

// La IA a veces toma «sí, que lo valore» por la aceptación del coste y registra sin haber dicho los 50 euros (pruebas del 15/12).
const llamadaVoz = (turnos, args = {}) => ({
  call: {
    call_id: "call_1", direction: "inbound", from_number: TELEFONO_E164, retell_llm_dynamic_variables: {},
    ...(turnos ? { transcript_object: turnos.map(([role, content]) => ({ role, content })) } : {}),
  },
  args: { name: "Pedro Prueba", summaryCase: "Despido la semana pasada", ...args },
});
const registrarVoz = (turnos, args) => solicitudDesdeRetell(llamadaVoz(turnos, args), "https://ejemplo.test/api/solicitud");
const PROPUESTA = [["agent", "Esto conviene que lo vea un abogado. ¿Quiere que lo valore?"], ["user", "Sí, por favor."]];

test("voz: sin haber dicho los 50 euros no se registra, y se le pide a la IA que los diga", async () => {
  const { status, body } = await registrarVoz(PROPUESTA);

  assert.equal(status, 200);
  assert.doesNotMatch(String(body.result), /Solicitud registrada/i, "callFlows no debe creer que el despacho ya está avisado");
  assert.match(String(body.result), /50 euros/);
  assert.equal(insercionLead(), undefined);
  assert.equal(email.sent.length, 0);
});

test("voz: dicho el coste y con respuesta del cliente, se registra (en cifra o en letra, aunque le interrumpan)", async () => {
  for (const coste of [
    [["agent", "La consulta cuesta 50 euros. ¿Le parece bien?"], ["user", "Vale."]],
    [["agent", "La consulta cuesta cincuenta euros. ¿Le parece bien?"], ["user", "Sí."]],
    [["agent", "La consulta cuesta cincuenta"], ["user", "ajá"], ["agent", "euros. ¿Le parece bien?"], ["user", "Sí."]],
  ]) {
    const { body } = await registrarVoz([...PROPUESTA, ...coste]);
    assert.match(String(body.result), /^Solicitud registrada/);
  }
});

test("voz: si dice el coste y registra sin esperar la respuesta, tampoco vale", async () => {
  const { body } = await registrarVoz([...PROPUESTA, ["agent", "La consulta cuesta 50 euros."]]);
  assert.doesNotMatch(String(body.result), /Solicitud registrada/i);
});

test("voz: que los 50 euros los diga el cliente no cuenta como haberle informado", async () => {
  const { body } = await registrarVoz([["user", "Me deben 50 euros."], ...PROPUESTA]);
  assert.doesNotMatch(String(body.result), /Solicitud registrada/i);
});

test("voz: un cambio de cita no lleva coste, y sin transcripción no se bloquea la solicitud", async () => {
  const cambio = await registrarVoz(PROPUESTA, { summaryCase: "CAMBIO DE CITA: quiere moverla al jueves" });
  assert.match(String(cambio.body.result), /^Solicitud registrada/);
  const sinTranscripcion = await registrarVoz(null);
  assert.match(String(sinTranscripcion.body.result), /^Solicitud registrada/);
});

test("voz: si Retell solo manda la transcripción en texto, también se comprueba", async () => {
  const raw = llamadaVoz(null);
  const conTexto = (transcript) => solicitudDesdeRetell({ ...raw, call: { ...raw.call, transcript } }, "https://ejemplo.test/api/solicitud");
  assert.doesNotMatch(String((await conTexto("Agent: ¿Quiere que lo valore?\nUser: Sí.")).body.result), /Solicitud registrada/i);
  assert.match(String((await conTexto("Agent: La consulta cuesta 50 euros. ¿Le parece bien?\nUser: Sí.")).body.result), /^Solicitud registrada/);
});

test("voz: sin teléfono en la llamada ni dicho por el cliente, se pide el teléfono", async () => {
  const raw = { call: { call_id: "call_2" }, args: { name: "Pedro Prueba", summaryCase: "Herencia" } };
  const { status, body } = await solicitudDesdeRetell(raw, "https://ejemplo.test/api/solicitud");

  assert.equal(status, 200);
  assert.match(String(body.result), /teléfono/i);
  assert.equal(email.sent.length, 0);
});

test("derivación con nombre rechazado: el correo lo dice y lleva el teléfono", async () => {
  correoReciente = [];
  await handleDerivar({ clientName: NAME_REFUSED, clientPhone: TELEFONO_E164, summaryCase: "Quiere hablar con su abogada", sessionId: TELEFONO_E164 });

  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].html, new RegExp(`Se le ha pedido el nombre ${NOMBRE_MAX_INTENTOS} veces y no ha querido darlo`));
  assert.match(email.sent[0].html, /\+34612345678/);
});

const derivacion = { clientName: "Laura Prueba", clientPhone: TELEFONO_E164, summaryCase: "Quiere hablar con su abogada", sessionId: TELEFONO_E164 };

test("derivación: responde a la IA sin esperar a que salga el correo", async () => {
  const soltarCorreo = email.setBlocked();
  const espera = new Promise((resolve) => setTimeout(() => resolve("sigue esperando"), 500));
  const enviado = await Promise.race([derivarSinEsperar(derivacion), espera]);

  assert.equal(enviado, true);
  assert.ok(insercionLead(), "el lead ya está guardado al responder");
  assert.equal(email.sent.length, 0, "el correo todavía no ha salido");
  soltarCorreo();
  await avisosPendientes();
  assert.equal(email.sent.length, 1, "y sale justo después");
  assert.match(email.sent[0].html, /Laura Prueba/);
});

test("derivación repetida: si el aviso ya salió hace poco, no se envía otro correo", async () => {
  correoReciente = [{ existe: 1 }];
  assert.equal(await handleDerivar(derivacion), false);
  assert.equal(email.sent.length, 0);
});

test("derivación repetida mientras el primer correo está saliendo: se vuelve a comprobar antes de enviar", async () => {
  const enviado = derivarSinEsperar(derivacion);
  let consultas = 0;
  db.setHandler((text) => {
    // La primera consulta (al responder) no ve el aviso; la segunda, ya con el bloqueo por teléfono, sí.
    if (/FROM eliasymunozabogados_emails/.test(text)) return consultas++ === 0 ? [] : [{ existe: 1 }];
    return handler(text);
  });
  assert.equal(await enviado, true);
  await avisosPendientes();
  assert.equal(email.sent.length, 0, "el despacho no recibe el mismo aviso dos veces");
  assert.ok(db.calls.some((c) => /pg_advisory_xact_lock/.test(c.text)), "usa el bloqueo por teléfono");
});

test("derivación con el correo caído: incidencia y nota en el lead para que alguien llame", async () => {
  email.setFailing(true);
  assert.equal(await handleDerivar(derivacion), true);

  assert.ok(incidents.reported.some((i) => /Correo NO enviado/.test(i.message)));
  const nota = db.calls.find((c) => /INSERT INTO eliasymunozabogados_lead_notas/.test(c.text));
  assert.ok(nota, "queda una nota en el lead");
  assert.equal(nota.params[0], 7);
  assert.match(nota.params[1], /No se pudo enviar/);
});

// Ningún camino del código puede volver a guardar una cita nueva: ni el chat, ni la voz, ni el formulario.
test("ningún archivo de lib/ ni app/ inserta una cita", () => {
  const raiz = new URL("../", import.meta.url);
  const archivos = [];
  const recorrer = (dir) => {
    for (const nombre of readdirSync(dir)) {
      const ruta = join(dir, nombre);
      if (statSync(ruta).isDirectory()) recorrer(ruta);
      else if (/\.tsx?$/.test(nombre)) archivos.push(ruta);
    }
  };
  recorrer(fileURLToPath(new URL("lib", raiz)));
  recorrer(fileURLToPath(new URL("app", raiz)));

  const conCita = archivos.filter((ruta) => {
    const codigo = readFileSync(ruta, "utf8");
    // Anular (cita_inicio = NULL) o el ON CONFLICT de derivar (EXCLUDED.cita_inicio, siempre vacío) no guardan citas.
    const columnasInsert = [...codigo.matchAll(/INSERT INTO\s+\S+\s*\(([^)]*)\)/g)].map((m) => m[1]);
    return columnasInsert.some((cols) => /cita_inicio/.test(cols)) || /SET[^;`]*cita_inicio\s*=\s*\$\d/i.test(codigo) || /runAgendarConsulta/.test(codigo);
  });
  assert.deepEqual(conCita, [], "estos archivos todavía guardan citas");
});
