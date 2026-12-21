// Pruebas de lo que pasa cuando OpenAI falla (sin saldo, caído o saturado): nadie se queda sin aviso al despacho.
// Ejecutar desde la raíz del proyecto:  node --test scripts/test-openai-caido.mjs   (Node 22.18+ o 24)
//
// Usa el lib/openai.ts de verdad con un fetch simulado: no sale ninguna petición. Sin base de datos, correo ni Retell.
// Nombres, teléfonos y casos inventados.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { useStubs } from "./test-stubs/loader.mjs";

const STUBS = new URL("./test-stubs/", import.meta.url);
useStubs({
  "lib/db.ts": new URL("mcp-db.ts", STUBS).href,
  "lib/env.ts": new URL("env.ts", STUBS).href,
  "lib/email.ts": new URL("email.ts", STUBS).href,
  "lib/incidents.ts": new URL("incidents.ts", STUBS).href,
  "lib/valoracion.ts": new URL("valoracion.ts", STUBS).href,
  "lib/retell.ts": new URL("retell.ts", STUBS).href,
  "lib/usage.ts": new URL("usage.ts", STUBS).href,
});

const db = await import("./test-stubs/mcp-db.ts");
const email = await import("./test-stubs/email.ts");
const incidents = await import("./test-stubs/incidents.ts");
const { chatCompletion, createEmbedding, esperas, limites, avisoRespaldo } = await import("../lib/openai.ts");
const { answerChat } = await import("../lib/chat/answer.ts");
const { OFFLINE_ASK, OFFLINE_THANKS } = await import("../lib/chat/offline.ts");
const { handleRetellCallEvent } = await import("../lib/callFlows.ts");

const TELEFONO = "+34612345678";
const fetchReal = globalThis.fetch;
let peticiones = 0;
let enviadas = []; // { url, clave, cuerpo } de cada petición
// Respuestas de OpenAI en orden; la última se repite.
let respuestas = [];

const fallo = (status, code, type = code, headers = {}) =>
  new Response(JSON.stringify({ error: { code, type, message: "Texto con datos que no deben guardarse" } }), { status, headers });
const bien = (content) => new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }), { status: 200 });
const sinSaldo = () => fallo(429, "credit_balance_exhausted", "insufficient_quota");

// Base de datos falsa con memoria: el historial del chat y los datos de contacto.
let historial = [];
let datos = null;
let correoReciente = [];
function handler(text, params) {
  if (/INSERT INTO eliasymunozabogados_chat_histories/.test(text)) {
    historial.push(JSON.parse(params[1]), JSON.parse(params[2]));
    return [];
  }
  if (/FROM eliasymunozabogados_chat_histories/.test(text)) {
    const filas = historial.map((message) => ({ message }));
    return /DESC/.test(text) ? filas.reverse() : filas;
  }
  if (/INSERT INTO eliasymunozabogados_chat_datos/.test(text)) {
    const [, name, phone, mail] = params;
    datos = { name: name || datos?.name || "", phone: phone || datos?.phone || "", email: mail || datos?.email || "", motivo: "" };
    return [];
  }
  if (/FROM eliasymunozabogados_chat_datos/.test(text)) return datos ? [datos] : [];
  if (/FROM eliasymunozabogados_emails/.test(text)) return correoReciente;
  return [];
}

beforeEach(() => {
  db.reset();
  db.setHandler(handler);
  email.reset();
  incidents.reset();
  historial = [];
  datos = null;
  correoReciente = [];
  peticiones = 0;
  enviadas = [];
  respuestas = [sinSaldo];
  esperas.ms = [0, 0];
  if (limites) Object.assign(limites, { chat: 30_000, embedding: 5_000 });
  avisoRespaldo.ultimo = 0;
  delete process.env.OPENROUTER_API_KEY;
  globalThis.fetch = async (url, init) => {
    enviadas.push({ url: String(url), clave: init.headers.Authorization, cuerpo: JSON.parse(init.body) });
    const siguiente = respuestas[Math.min(peticiones, respuestas.length - 1)];
    peticiones += 1;
    return siguiente(init);
  };
});
afterEach(() => {
  delete process.env.OPENROUTER_API_KEY;
  globalThis.fetch = fetchReal;
});

const pedir = () => chatCompletion("modelo", [{ role: "user", content: "hola" }]);
// Deja que terminen los correos que salen en segundo plano.
const pausa = () => new Promise((resolve) => setTimeout(resolve, 5));

test("sin saldo: no se reintenta y el error dice la causa, sin el texto de OpenAI", async () => {
  await assert.rejects(pedir(), (error) => {
    assert.match(error.message, /respondió 429/);
    assert.match(error.message, /credit_balance_exhausted/);
    assert.match(error.message, /saldo o límite de gasto/);
    assert.doesNotMatch(error.message, /no deben guardarse/);
    return true;
  });
  assert.equal(peticiones, 1);
});

test("fallo pasajero (503): se reintenta y la respuesta llega", async () => {
  respuestas = [() => fallo(503, "server_is_overloaded"), () => bien("Hola")];
  assert.equal((await pedir()).content, "Hola");
  assert.equal(peticiones, 2);
});

test("límite de velocidad (429 pasajero): también se reintenta", async () => {
  respuestas = [() => fallo(429, "rate_limit_exceeded", "requests"), () => bien("Hola")];
  assert.equal((await pedir()).content, "Hola");
});

test("fallo de red: se reintenta", async () => {
  respuestas = [() => { throw new TypeError("fetch failed"); }, () => bien("Hola")];
  assert.equal((await pedir()).content, "Hola");
});

test("si no se recupera, para tras 3 intentos; un 400 no se reintenta", async () => {
  respuestas = [() => fallo(503, null)];
  await assert.rejects(pedir(), /respondió 503/);
  assert.equal(peticiones, 3);
  peticiones = 0;
  respuestas = [() => fallo(400, "invalid_value")];
  await assert.rejects(pedir(), /respondió 400.*invalid_value/);
  assert.equal(peticiones, 1);
});

test("OpenAI pide no reintentar (x-should-retry: false): se respeta", async () => {
  respuestas = [() => fallo(503, null, null, { "x-should-retry": "false" })];
  await assert.rejects(pedir());
  assert.equal(peticiones, 1);
});

test("respuesta de error que no es JSON: se informa igual del código HTTP", async () => {
  respuestas = [() => new Response("<html>", { status: 400 })];
  await assert.rejects(pedir(), /respondió 400/);
});

test("chat: primer mensaje con la IA caída, se guarda, se avisa al despacho y queda la incidencia", async () => {
  const respuesta = await answerChat("s1", "Me han despedido y quiero reclamar");
  await pausa();
  assert.equal(respuesta, OFFLINE_ASK);
  assert.equal(historial.length, 2);
  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].subject, /MENSAJE EN EL CHAT SIN ATENDER · FALLO DE LA IA/);
  assert.match(email.sent[0].html, /Me han despedido/);
  assert.doesNotMatch(email.sent[0].html, /apagado desde el Dashboard/);
  assert.equal(incidents.reported.length, 1);
  assert.equal(incidents.reported[0].source, "api/chat");
});

test("chat: al dejar el teléfono sale un segundo aviso con él; los mensajes siguientes no avisan más", async () => {
  await answerChat("s1", "Me han despedido");
  assert.equal(await answerChat("s1", "Me llamo Laura Prueba, 612345678"), OFFLINE_THANKS);
  await pausa();
  assert.equal(email.sent.length, 2);
  assert.match(email.sent[1].html, /\+34612345678/);
  assert.match(email.sent[1].html, /Ahora ha dejado sus datos/);
  await answerChat("s1", "Gracias");
  await pausa();
  assert.equal(email.sent.length, 2);
});

test("chat: si la IA se cae a mitad de conversación, el despacho recibe toda la conversación", async () => {
  respuestas = [() => bien("Soy una IA. ¿Me dice su nombre?")];
  await answerChat("s1", "Tengo un problema con una herencia");
  respuestas = [sinSaldo];
  peticiones = 0;
  assert.equal(await answerChat("s1", "Mi teléfono es 612345678"), OFFLINE_THANKS);
  await pausa();
  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].html, /herencia/);
  assert.match(email.sent[0].html, /\+34612345678/);
});

function llamada(entries, extra = {}) {
  return {
    event: "call_analyzed",
    call: {
      call_id: "call_prueba",
      to_number: TELEFONO,
      retell_llm_dynamic_variables: { phone: TELEFONO },
      transcript_with_tool_calls: entries,
      call_analysis: { call_summary: "Compró un coche y no se lo entregan." },
      disconnection_reason: "user_hangup",
      ...extra,
    },
  };
}
const conCaso = [
  { role: "agent", content: "¿En qué puedo ayudarle?" },
  { role: "user", content: "He firmado la compra de un coche con un concesionario y ahora no me lo quieren vender por un error en el precio" },
];

test("llamada: si no se puede analizar y no quedó registrada, el despacho recibe el aviso para revisarla", async () => {
  await handleRetellCallEvent(llamada(conCaso));
  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].subject, /^LLAMADA POR REVISAR: \+34612345678/);
  assert.match(email.sent[0].html, /Compró un coche/);
  assert.match(email.sent[0].html, /no ha podido analizar/);
  assert.equal(incidents.reported.length, 1);
});

test("llamada sin analizar: sin resumen de Retell, el correo lleva la conversación", async () => {
  await handleRetellCallEvent(llamada(conCaso, { call_analysis: {} }));
  assert.match(email.sent[0].html, /Cliente: He firmado la compra/);
});

test("llamada sin analizar: no avisa si ya quedó registrada, si apenas habló o si ya salió un aviso", async () => {
  const registrada = [...conCaso, { role: "tool_call_invocation", name: "registrar_solicitud", arguments: "{}", tool_call_id: "t" }, { role: "tool_call_result", tool_call_id: "t", content: "Solicitud registrada." }];
  await handleRetellCallEvent(llamada(registrada));
  await handleRetellCallEvent(llamada([{ role: "agent", content: "Hola" }, { role: "user", content: "Eh, hola" }]));
  correoReciente = [{ "?column?": 1 }];
  await handleRetellCallEvent(llamada(conCaso));
  assert.equal(email.sent.length, 0);
});

test("llamada sin analizar: un caso contado en pocas palabras también se avisa", async () => {
  await handleRetellCallEvent(llamada([{ role: "agent", content: "¿En qué puedo ayudarle?" }, { role: "user", content: "Hola, me han despedido y quiero un abogado" }]));
  assert.equal(email.sent.length, 1);
});

test("chat: si la IA cae justo después de registrar la solicitud, se confirma al cliente y no sale un segundo correo", async () => {
  const conHerramienta = () =>
    new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [
      { id: "t1", type: "function", function: { name: "registrar_solicitud", arguments: JSON.stringify({ name: "Laura Prueba", phone: "612345678", summaryCase: "Despido" }) } },
    ] } }] }), { status: 200 });
  respuestas = [conHerramienta, sinSaldo];
  const respuesta = await answerChat("s1", "Sí, regístrelo");
  await pausa();
  assert.match(respuesta, /ya ha llegado al despacho/);
  assert.notEqual(respuesta, OFFLINE_ASK);
  assert.match(respuesta, /inteligencia artificial/, "la primera respuesta mantiene el aviso legal");
  assert.equal(email.sent.length, 1);
  assert.match(email.sent[0].subject, /^NUEVA SOLICITUD DE CONSULTA/);
  assert.equal(incidents.reported.length, 1);
  assert.equal(historial.length, 2, "la conversación se guarda");
});

test("base de conocimiento: un solo reintento, para no dejar en silencio una llamada", async () => {
  respuestas = [() => fallo(503, null)];
  await assert.rejects(createEmbedding("hola", "modelo"), /respondió 503/);
  assert.equal(peticiones, 2);
});

// Respaldo con OpenRouter: solo si existe OPENROUTER_API_KEY.
const conRespaldo = () => { process.env.OPENROUTER_API_KEY = "clave-respaldo-de-prueba"; };

test("respaldo: sin saldo en OpenAI contesta OpenRouter con el mismo modelo y sin guardar datos", async () => {
  conRespaldo();
  respuestas = [sinSaldo, () => bien("Hola desde el respaldo")];
  const respuesta = await chatCompletion("gpt-6-luna", [{ role: "user", content: "hola" }]);
  assert.equal(respuesta.content, "Hola desde el respaldo");
  assert.deepEqual(enviadas.map((e) => e.url), ["https://api.openai.com/v1/chat/completions", "https://openrouter.ai/api/v1/chat/completions"]);
  assert.equal(enviadas[0].clave, "Bearer valor-de-prueba-OPENAI_API_KEY");
  assert.equal(enviadas[0].cuerpo.provider, undefined);
  assert.equal(enviadas[1].clave, "Bearer clave-respaldo-de-prueba");
  assert.equal(enviadas[1].cuerpo.model, "openai/gpt-6-luna");
  assert.equal(enviadas[1].cuerpo.reasoning_effort, "none");
  assert.deepEqual(enviadas[1].cuerpo.provider, { zdr: true, data_collection: "deny" });
});

for (const [caso, falloOpenai] of [
  ["clave rechazada (401)", () => fallo(401, "invalid_api_key")],
  ["cuenta sin permiso (403)", () => fallo(403, null)],
  ["servicio caído (503)", () => fallo(503, null)],
  ["error de Cloudflare (520)", () => new Response("<html>", { status: 520 })],
  ["fallo de red", () => { throw new TypeError("fetch failed"); }],
]) {
  test(`respaldo: ${caso}, salta a la primera, sin esperar reintentos de OpenAI`, async () => {
    conRespaldo();
    respuestas = [falloOpenai, () => bien("Hola")];
    assert.equal((await pedir()).content, "Hola");
    assert.equal(peticiones, 2);
    assert.match(enviadas[1].url, /openrouter/);
  });
}

// Un servidor que acepta la conexión y no contesta nunca: solo termina si la petición lleva un tiempo máximo.
const colgado = (init) => new Promise((_, reject) => {
  const tope = setTimeout(() => reject(new Error("la petición no tenía tiempo máximo")), 300);
  init.signal?.addEventListener("abort", () => { clearTimeout(tope); reject(init.signal.reason); });
});

test("respaldo: si OpenAI se queda colgado, salta al agotarse el tiempo (chat y base de conocimiento)", async () => {
  conRespaldo();
  Object.assign(limites, { chat: 20, embedding: 20 });
  respuestas = [colgado, () => bien("Hola")];
  assert.equal((await pedir()).content, "Hola");
  assert.match(incidents.reported[0].message, /OpenAI .*no respondió \(TimeoutError/);
  peticiones = 0;
  respuestas = [colgado, () => new Response(JSON.stringify({ data: [{ embedding: [0.1] }] }), { status: 200 })];
  assert.deepEqual(await createEmbedding("hola", "text-embedding-3-small"), [0.1]);
});

test("sin respaldo: agotado el tiempo no se reintenta, para no alargar la espera", async () => {
  Object.assign(limites, { chat: 20 });
  respuestas = [colgado];
  await assert.rejects(pedir(), /no respondió \(TimeoutError/);
  assert.equal(peticiones, 1);
});

test("respaldo: un 400 es un error nuestro y no se repite en OpenRouter", async () => {
  conRespaldo();
  respuestas = [() => fallo(400, "invalid_value")];
  await assert.rejects(pedir(), /OpenAI .*respondió 400/);
  assert.equal(peticiones, 1);
});

test("respaldo: si OpenAI va bien, OpenRouter no se usa ni hay incidencia", async () => {
  conRespaldo();
  respuestas = [() => bien("Hola")];
  await pedir();
  assert.equal(peticiones, 1);
  assert.equal(incidents.reported.length, 0);
});

test("respaldo: la avería de OpenAI se avisa una vez por hora, no en cada mensaje", async () => {
  conRespaldo();
  respuestas = [sinSaldo, () => bien("Uno"), sinSaldo, () => bien("Dos"), sinSaldo, () => bien("Tres")];
  await pedir();
  await pedir();
  assert.equal(incidents.reported.length, 1);
  assert.match(incidents.reported[0].message, /credit_balance_exhausted.*OpenRouter/);
  avisoRespaldo.ultimo -= 61 * 60 * 1000;
  await pedir();
  assert.equal(incidents.reported.length, 2);
});

test("respaldo: si fallan los dos, el error dice las dos causas y el chat avisa al despacho", async () => {
  conRespaldo();
  respuestas = [sinSaldo, () => fallo(402, 402, undefined)];
  assert.equal(await answerChat("s1", "Me han despedido"), OFFLINE_ASK);
  await pausa();
  assert.equal(email.sent.length, 1);
  assert.equal(incidents.reported.length, 1);
  assert.match(incidents.reported[0].message, /OpenAI .*credit_balance_exhausted.*OpenRouter .*respondió 402.*saldo o límite de gasto de la cuenta de OpenRouter/s);
});

test("respaldo: OpenRouter puede contestar 200 con un error dentro; no se da por bueno", async () => {
  conRespaldo();
  const conError = () => new Response(JSON.stringify({ choices: [{ error: { code: 502, message: "Texto con datos que no deben guardarse" }, message: { role: "assistant", content: "" } }] }), { status: 200 });
  respuestas = [sinSaldo, conError];
  await assert.rejects(pedir(), (error) => {
    assert.match(error.message, /OpenRouter .*502/);
    assert.doesNotMatch(error.message, /no deben guardarse/);
    return true;
  });
});

test("respaldo: el mensaje no lleva campos propios de OpenRouter, que OpenAI podría rechazar en la siguiente petición", async () => {
  conRespaldo();
  const funcion = { name: "sistema_rag", arguments: "{}" };
  const mensaje = { role: "assistant", content: null, refusal: null, reasoning: null, tool_calls: [{ index: 0, id: "t1", type: "function", function: funcion }] };
  respuestas = [sinSaldo, () => new Response(JSON.stringify({ choices: [{ message: mensaje }] }), { status: 200 })];
  assert.deepEqual(await pedir(), { role: "assistant", content: null, tool_calls: [{ id: "t1", type: "function", function: funcion }] });
});

test("respaldo: la base de conocimiento usa el mismo modelo de vectores", async () => {
  conRespaldo();
  respuestas = [() => fallo(401, "invalid_api_key"), () => new Response(JSON.stringify({ data: [{ embedding: [0.1, 0.2] }] }), { status: 200 })];
  assert.deepEqual(await createEmbedding("hola", "text-embedding-3-small"), [0.1, 0.2]);
  assert.equal(enviadas[1].url, "https://openrouter.ai/api/v1/embeddings");
  assert.equal(enviadas[1].cuerpo.model, "openai/text-embedding-3-small");
});
