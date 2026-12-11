// Pruebas de la valoración de casos: «Caso» y «Según la IA» (los rellena la IA) y «Según el despacho» (lo marca el despacho).
// Ejecutar desde la raíz del proyecto:  node --test scripts/test-valoracion.mjs   (Node 22.18+ o 24)
//
// Sin base de datos ni OpenAI: lib/db, lib/openai, lib/env y lib/incidents se cambian por stubs. Casos inventados.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { useStubs } from "./test-stubs/loader.mjs";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const STUBS = new URL("./test-stubs/", import.meta.url);
useStubs({
  "lib/db.ts": new URL("mcp-db.ts", STUBS).href,
  "lib/openai.ts": new URL("mcp-openai.ts", STUBS).href,
  "lib/env.ts": new URL("env.ts", STUBS).href,
  "lib/incidents.ts": new URL("incidents.ts", STUBS).href,
});

const db = await import("./test-stubs/mcp-db.ts");
const openai = await import("./test-stubs/mcp-openai.ts");
const incidents = await import("./test-stubs/incidents.ts");
const { valorarTexto, valorarLead, valorarPorSesion, valorarPendientes, AREAS } = await import("../lib/valoracion.ts");
const { parseValoracionDespacho, guardarValoracionDespacho } = await import("../lib/valoracionDespacho.ts");

const LEAD = { id: 42, session_id: "+34612345678", phone: "+34612345678", summary: "Formulario: me han despedido", resumen_llamada: null };
const respuesta = (obj) => "```json\n" + JSON.stringify(obj) + "\n```";

let transcripciones = [];
let mensajesChat = [];
let leadsPorSesion = [];
let pendientes = [];
function handler(text) {
  if (/FROM eliasmunozabogados_transcripciones/.test(text)) return transcripciones;
  if (/FROM eliasymunozabogados_chat_histories/.test(text)) return mensajesChat;
  if (/WHERE ia_valorado_at IS NULL/.test(text)) return pendientes;
  if (/FROM eliasymunozabogados_leads WHERE session_id/.test(text)) return leadsPorSesion;
  return [];
}

beforeEach(() => {
  db.reset();
  db.setHandler(handler);
  openai.reset();
  incidents.reset();
  transcripciones = [];
  mensajesChat = [];
  leadsPorSesion = [];
  pendientes = [];
});

const actualizacion = () => db.calls.find((c) => /UPDATE eliasymunozabogados_leads/.test(c.text));

test("valorarTexto: una frase del caso, el tipo de derecho y Sí/No, con el modelo del sistema", async () => {
  openai.setReply(respuesta({ caso: "Despido tras cuatro años en la empresa", area: "derecho-laboral", acepta: true, motivo: "Despido: lo lleva el despacho" }));
  const v = await valorarTexto("Cliente: me han despedido después de cuatro años");

  assert.deepEqual(v, { caso: "Despido tras cuatro años en la empresa", area: "Derecho laboral", iaAcepta: true, motivo: "Despido: lo lleva el despacho" });
  const { model, messages } = openai.chatCalls[0];
  assert.equal(model, "valor-de-prueba-OPENAI_CHAT_MODEL");
  assert.match(messages[0].content, /extranjería/);
  assert.match(messages[0].content, /fiscal/);
  assert.match(messages[1].content, /me han despedido/);
});

test("valorarTexto: un área que el despacho no lleva siempre es No, diga lo que diga el modelo", async () => {
  openai.setReply(JSON.stringify({ caso: "Renovación de permiso de residencia", area: "fuera-de-areas", acepta: true, motivo: "Extranjería" }));
  const v = await valorarTexto("Cliente: quiero renovar mi permiso de residencia");

  assert.equal(v.iaAcepta, false);
  assert.equal(v.area, AREAS["fuera-de-areas"]);
});

test("valorarTexto: la frase del caso se recorta a una línea corta", async () => {
  openai.setReply(JSON.stringify({ caso: "x".repeat(400), area: "derecho-civil", acepta: true, motivo: "" }));
  const v = await valorarTexto("texto");
  assert.ok(v.caso.length <= 160);
});

test("valorarTexto: si el modelo no devuelve un JSON válido o un área conocida, no se inventa nada y salta una incidencia", async () => {
  openai.setReply("no es json");
  assert.equal(await valorarTexto("texto"), null);
  openai.setReply(JSON.stringify({ caso: "algo", area: "derecho-espacial", acepta: true }));
  assert.equal(await valorarTexto("texto"), null);
  assert.equal(incidents.reported.length, 2);
});

test("valorarLead: lee formulario, llamadas y chat, y escribe solo las columnas de la IA", async () => {
  transcripciones = [{ transcription: "Agente: hola\nCliente: me despidieron el lunes" }];
  mensajesChat = [{ message: { type: "human", content: "¿Lleváis despidos?" } }, { message: { type: "ai", content: "Sí, los llevamos." } }];
  openai.setReply(JSON.stringify({ caso: "Despido el lunes", area: "derecho-laboral", acepta: true, motivo: "Laboral" }));

  assert.equal(await valorarLead({ ...LEAD, session_id: "chat-9#solicitud-123" }), "valorado");

  const texto = openai.chatCalls[0].messages[1].content;
  assert.match(texto, /me han despedido/, "formulario");
  assert.match(texto, /me despidieron el lunes/, "llamada");
  assert.match(texto, /¿Lleváis despidos\?/, "chat");
  const chat = db.calls.find((c) => /chat_histories/.test(c.text));
  assert.equal(chat.params[0], "chat-9", "el chat se busca por la sesión sin el sufijo");
  const llamadas = db.calls.find((c) => /transcripciones/.test(c.text));
  assert.ok(llamadas.params.includes("%612345678"), "las llamadas se buscan por los 9 últimos dígitos");

  const update = actualizacion();
  assert.match(update.text, /caso_resumen = \$3, caso_area = \$4, ia_acepta = \$5, ia_motivo = \$6, ia_valorado_at = \$2/);
  // Una valoración que empezó antes no pisa a otra más nueva del mismo lead.
  assert.match(update.text, /WHERE id = \$1 AND \(ia_valorado_at IS NULL OR ia_valorado_at <= \$2\)/);
  assert.doesNotMatch(update.text, /despacho_/);
  const [id, inicio, ...resto] = update.params;
  assert.equal(id, 42);
  assert.ok(!Number.isNaN(Date.parse(inicio)), "$2 es la hora en que empezó la valoración");
  assert.deepEqual(resto, ["Despido el lunes", "Derecho laboral", true, "Laboral"]);
});

test("valorarLead: sin ningún texto no gasta IA y queda marcado para no repetirlo", async () => {
  assert.equal(await valorarLead({ ...LEAD, summary: "  ", resumen_llamada: null }), "sin_texto");
  assert.equal(openai.chatCalls.length, 0);
  const update = actualizacion();
  assert.match(update.text, /ia_valorado_at = \$2 WHERE id = \$1 AND \(ia_valorado_at IS NULL OR ia_valorado_at <= \$2\)/);
  assert.doesNotMatch(update.text, /despacho_/);
});

test("valorarLead: si la IA falla, no se marca como valorado (se reintentará)", async () => {
  openai.setReply("roto");
  assert.equal(await valorarLead(LEAD), "error");
  assert.equal(actualizacion(), undefined);
});

test("valorarPorSesion: busca el lead por su sesión y nunca lanza errores", async () => {
  leadsPorSesion = [LEAD];
  openai.setReply(JSON.stringify({ caso: "Despido", area: "derecho-laboral", acepta: true, motivo: "" }));
  await valorarPorSesion("+34612345678");
  assert.ok(actualizacion());

  db.reset();
  db.setHandler(() => {
    throw new Error("base caída");
  });
  await valorarPorSesion("+34612345678");
  assert.equal(incidents.reported.at(-1).message, "base caída");
});

test("valorarPendientes: solo los leads sin valorar, con límite, y devuelve solo cifras", async () => {
  pendientes = [LEAD, { ...LEAD, id: 43, summary: "" }];
  openai.setReply(JSON.stringify({ caso: "Despido", area: "derecho-laboral", acepta: true, motivo: "" }));
  const resumen = await valorarPendientes(500);

  const seleccion = db.calls.find((c) => /WHERE ia_valorado_at IS NULL/.test(c.text));
  assert.match(seleccion.text, /ORDER BY id LIMIT \$1/);
  assert.match(seleccion.text, /created_at < NOW\(\) - interval '10 minutes'/, "no toca leads recién creados");
  assert.equal(seleccion.params[0], 100, "como mucho 100 por vez");
  assert.deepEqual(resumen, { procesados: 2, valorados: 1, sin_texto: 1, errores: 0 });
});

test("valorarPendientes: si falla una tanda entera (OpenAI caído), para y no sigue abriendo incidencias", async () => {
  pendientes = Array.from({ length: 9 }, (_, i) => ({ ...LEAD, id: 100 + i }));
  openai.setReply("esto no es JSON");
  const resumen = await valorarPendientes(9);

  assert.deepEqual(resumen, { procesados: 3, valorados: 0, sin_texto: 0, errores: 3 });
  assert.equal(incidents.reported.length, 3);
  assert.equal(actualizacion(), undefined, "un error no marca el lead como valorado");
});

test("parseValoracionDespacho: Sí, No o N/A, con nota opcional", () => {
  assert.deepEqual(parseValoracionDespacho({ acepta: "si", nota: "  Buen caso  " }), { acepta: true, nota: "Buen caso" });
  assert.deepEqual(parseValoracionDespacho({ acepta: "no" }), { acepta: false, nota: "" });
  assert.deepEqual(parseValoracionDespacho({ acepta: "na", nota: "x" }), { acepta: null, nota: "" }, "N/A no guarda nota");
  assert.ok("error" in parseValoracionDespacho({ acepta: "quizá" }));
  assert.ok("error" in parseValoracionDespacho(null));
  assert.ok("error" in parseValoracionDespacho({ acepta: "si", nota: "a".repeat(501) }));
});

test("guardarValoracionDespacho: si el lead no existe, lo dice (la ruta responde 404)", async () => {
  assert.equal(await guardarValoracionDespacho(999, { acepta: true, nota: "" }), false);
});

test("guardarValoracionDespacho: solo toca las columnas del despacho", async () => {
  db.setHandler((text) => (/UPDATE eliasymunozabogados_leads/.test(text) ? [{}] : []));
  assert.equal(await guardarValoracionDespacho(42, { acepta: false, nota: "No es de nuestra área" }), true);
  const update = actualizacion();
  assert.match(update.text, /SET despacho_acepta = \$2, despacho_nota = \$3, despacho_valorado_at = /);
  assert.doesNotMatch(update.text, /ia_acepta|caso_/);
  assert.deepEqual(update.params, [42, false, "No es de nuestra área"]);
});

test("todo el código que crea leads los manda a valorar (programarValoracion)", () => {
  const lib = fileURLToPath(new URL("../lib/", import.meta.url));
  const archivos = readdirSync(lib, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("mcp"));
  const creanLeads = archivos.filter((f) => /INSERT INTO \$\{LEADS_TABLE\} \(session_id/.test(readFileSync(lib + f, "utf8")));
  assert.ok(creanLeads.length >= 4, `se esperaban al menos 4 sitios que crean leads: ${creanLeads.join(", ")}`);
  for (const f of creanLeads) {
    assert.match(readFileSync(lib + f, "utf8"), /programarValoracion\(/, `${f} crea leads y no los manda a valorar`);
  }
});
