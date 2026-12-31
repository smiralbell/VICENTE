// Pruebas de las incidencias que recibe el CRM de Buffalo (lib/incidents.ts, incidentFormat.ts e incidentRules.ts).
// Ejecutar desde la raíz del proyecto:  node scripts/test-incidencias.mjs   (Node 22.18+ o 24)
//
// Sin red ni base de datos: fetch y lib/db se simulan. Todos los datos personales son inventados.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { useStubs } from "./test-stubs/loader.mjs";

const modulo = (codigo) => `data:text/javascript,${encodeURIComponent(codigo)}`;
// Fuera de Next, Node necesita la extensión.
registerHooks({
  resolve: (specifier, context, next) => next(specifier === "next/server" ? "next/server.js" : specifier, context),
});
useStubs({
  "lib/db.ts": modulo("export const query = (...args) => globalThis.pruebaDb(...args);"),
});

const { reportIncident, crmIncident } = await import("../lib/incidents.ts");
const { resetEpisodes, cleanError } = await import("../lib/incidentFormat.ts");
const { INCIDENT_RULES } = await import("../lib/incidentRules.ts");
const { checkWebhookToken } = await import("../lib/webhookAuth.ts");

const realFetch = globalThis.fetch;
const realConsoleError = console.error;
let enviados = [];
let guardados = [];

beforeEach(() => {
  resetEpisodes();
  enviados = [];
  guardados = [];
  process.env.BUFFALO_INCIDENTS_TOKEN = "token-de-prueba";
  console.error = () => {};
  globalThis.pruebaDb = async (_sql, params) => void guardados.push(params);
  globalThis.fetch = async (url, init) => {
    enviados.push({ url: String(url), cuerpo: JSON.parse(init.body), cabeceras: init.headers });
    return new Response("{}");
  };
});
after(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
});

function archivos(carpeta) {
  return readdirSync(new URL(`../${carpeta}`, import.meta.url), { recursive: true })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => readFileSync(new URL(`../${carpeta}/${f.replaceAll("\\", "/")}`, import.meta.url), "utf8"));
}

test("la incidencia lleva los seis campos del CRM y el texto técnico se queda en la base de datos", async () => {
  await reportIncident("api/chat", new Error("OpenAI /chat respondió 429 (insufficient_quota)"), { sessionId: "s1" });
  assert.equal(enviados.length, 1);
  const { cuerpo, cabeceras } = enviados[0];
  assert.deepEqual(Object.keys(cuerpo).sort(), ["afectacion", "afectacion_detalle", "client_id", "error", "explicacion", "posible_solucion"]);
  assert.equal(cabeceras.Authorization, "Bearer token-de-prueba");
  assert.equal(cuerpo.error, "api/chat: OpenAI /chat respondió 429 (insufficient_quota)");
  assert.equal(cuerpo.afectacion, "parcial");
  assert.match(cuerpo.posible_solucion, /recargar saldo/);
  assert.match(guardados[0][1], /Stack:/);
});

test("el mismo fallo repetido manda siempre el mismo texto (el 21/12 cada repetición era una incidencia nueva)", async () => {
  for (let i = 0; i < 3; i++) await reportIncident("openai", new Error("OpenAI /chat respondió 429. Está contestando el respaldo (OpenRouter)"));
  assert.equal(new Set(enviados.map((e) => e.cuerpo.error)).size, 1);
  assert.equal(enviados[2].cuerpo.afectacion, "ninguna");
  assert.match(enviados[2].cuerpo.afectacion_detalle, /3 fallos/);
});

test("ni el nombre, ni el correo, ni el teléfono del cliente salen al CRM", async () => {
  const error = new Error("Correo NO enviado tras 3 intentos («NUEVA SOLICITUD · Ana Inventada» a despacho@example.com): Greeting never received");
  await reportIncident("solicitud", error, { name: "Ana Inventada", phone: "+34600000000" });
  const texto = JSON.stringify(enviados[0].cuerpo);
  assert.doesNotMatch(texto, /Ana|Inventada|example\.com|600000000/);
  assert.match(guardados[0][1], /Ana Inventada/);
  assert.equal(enviados[0].cuerpo.afectacion, "conversacion");
});

test("si la base de datos no contesta, el aviso al CRM sale igual", async () => {
  globalThis.pruebaDb = () => new Promise(() => {});
  void reportIncident("api/leads/notas", new Error("connect ECONNREFUSED 10.0.0.1:5432"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].cuerpo.afectacion, "total");
});

test("base de datos apagada con el error sin texto: también es total", () => {
  const error = Object.assign(new AggregateError([], ""), { code: "ECONNREFUSED" });
  assert.equal(crmIncident("api/web/formulario", error).afectacion, "total");
});

test("OpenAI caída no se confunde con la base de datos", () => {
  const r = crmIncident("api/chat", new Error("OpenAI /chat no respondió (TypeError: fetch failed)"));
  assert.equal(r.afectacion, "parcial");
  assert.match(r.explicacion, /La IA del chat no contesta/);
});

test("un fallo en una conversación es «conversacion»; en tres distintas, «parcial»", () => {
  const fallo = (sessionId) => crmIncident("chat/tools", new Error("fallo raro"), { sessionId }).afectacion;
  assert.equal(fallo("a"), "conversacion");
  assert.equal(fallo("a"), "conversacion");
  assert.equal(fallo("a"), "conversacion");
  assert.equal(fallo("b"), "conversacion");
  assert.equal(fallo("c"), "parcial");
});

test("un token incorrecto avisa (la llamada se pierde); sin token, no", async () => {
  process.env.WEBHOOK_TOKEN = "bueno";
  try {
    const pedir = (consulta) => checkWebhookToken(new Request(`https://panel.example.com/api/solicitud${consulta}`));
    assert.equal(pedir("?token=bueno"), null);
    assert.equal(pedir("").status, 401);
    assert.equal(pedir("?token=viejo").status, 401);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(enviados.length, 1);
    assert.doesNotMatch(JSON.stringify(enviados[0].cuerpo), /viejo|bueno/);
    assert.match(enviados[0].cuerpo.explicacion, /agentes de voz/);
  } finally {
    delete process.env.WEBHOOK_TOKEN;
  }
});

test("todos los avisos del código tienen su explicación", () => {
  const origenes = new Set();
  for (const codigo of [...archivos("app"), ...archivos("lib")]) {
    for (const [, nombre] of codigo.matchAll(/(?:reportIncident|enSegundoPlano)\(\s*["`]([^"`$]+)/g)) origenes.add(nombre);
  }
  assert.ok(origenes.size > 30, `solo se han encontrado ${origenes.size}`);
  const sinRegla = [...origenes].filter((o) => !INCIDENT_RULES.some((r) => r.origen?.test(o)));
  assert.deepEqual(sinRegla, []);
});

test("los textos son cortos y sin punto final", () => {
  for (const { que, quien } of INCIDENT_RULES) {
    assert.ok(que.length <= 130, que);
    assert.doesNotMatch(que, /\.$/);
    assert.doesNotMatch(quien, /\.$/);
  }
});

test("cleanError conserva los códigos y quita identificadores, fechas y teléfonos", () => {
  const limpio = cleanError("Retell HTTP 429 en call_a1b2c3d4e5f6a7b8 a las 10:22:33 para +34 600 000 000");
  assert.match(limpio, /HTTP 429/);
  assert.doesNotMatch(limpio, /a1b2|10:22|600/);
});
