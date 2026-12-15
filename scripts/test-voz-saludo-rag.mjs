// Pruebas del saludo de María con el nombre y de la base de conocimiento para los agentes de voz.
// Ejecutar desde la raíz del proyecto:  node --test scripts/test-voz-saludo-rag.mjs   (Node 22.18+ o 24)
//
// Sin base de datos, sin OpenAI y sin Retell: stubs de scripts/test-stubs/. Nombres y teléfonos inventados.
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
const { nombreDePila, preguntaInicial, variablesEntrantes } = await import("../lib/saludoVoz.ts");
const { handleInboundCall } = await import("../lib/callFlows.ts");
const { runSistemaRagVoz, RAG_TOP_K_VOZ, RAG_MAX_CARACTERES_VOZ } = await import("../lib/chat/tools.ts");
const { NAME_REFUSED } = await import("../lib/leadData.ts");

const TELEFONO = "+34612345678";
const PIDE_NOMBRE = "¿Me dice su nombre, por favor?";

beforeEach(() => {
  db.reset();
  openai.reset();
});

test("nombreDePila: solo el nombre de pila, con mayúscula inicial", () => {
  assert.equal(nombreDePila("laura gómez"), "Laura");
  assert.equal(nombreDePila("  LAURA  "), "Laura");
  assert.equal(nombreDePila("álvaro pérez"), "Álvaro");
  assert.equal(nombreDePila("Anne-Marie Prueba"), "Anne-Marie");
  assert.equal(nombreDePila("D. Pedro Prueba"), "Pedro");
  assert.equal(nombreDePila("Sra. Marta Prueba"), "Marta");
  assert.equal(nombreDePila("Mª Carmen Prueba"), "María");
});

test("nombreDePila: si lo guardado no es un nombre, no hay nombre", () => {
  for (const valor of ["", "   ", null, undefined, "{{name}}", "Cliente", "sin nombre", "No indicado", NAME_REFUSED, "612345678", "laura@ejemplo.test", "J."]) {
    assert.equal(nombreDePila(valor), "", `«${valor}»`);
  }
});

test("preguntaInicial: confirma el nombre guardado o lo pide", () => {
  assert.equal(preguntaInicial("laura gómez"), "¿Hablo con Laura?");
  assert.equal(preguntaInicial(""), PIDE_NOMBRE);
  assert.equal(preguntaInicial(NAME_REFUSED), PIDE_NOMBRE);
});

test("llamada entrante de un número conocido: el saludo ya lleva el nombre", async () => {
  db.setHandler((text) => (/FROM eliasymunozabogados_leads/.test(text) ? [{ id: 7, name: "laura gómez", email: null, summary: "Divorcio" }] : []));
  const { call_inbound } = await handleInboundCall({ call_inbound: { from_number: TELEFONO } });

  assert.deepEqual(call_inbound.dynamic_variables, {
    name: "laura gómez",
    phone: TELEFONO,
    email: "",
    summaryCase: "Divorcio",
    pregunta_inicial: "¿Hablo con Laura?",
  });
});

test("llamada entrante de un número nuevo: el saludo pide el nombre", async () => {
  const { call_inbound } = await handleInboundCall({ call_inbound: { from_number: TELEFONO } });
  assert.equal(call_inbound.dynamic_variables.pregunta_inicial, PIDE_NOMBRE);
});

test("si falla la base de datos, el saludo también pide el nombre (nunca queda una variable sin valor)", () => {
  const variables = variablesEntrantes({ phone: TELEFONO });
  assert.equal(variables.pregunta_inicial, PIDE_NOMBRE);
  for (const [clave, valor] of Object.entries(variables)) assert.equal(typeof valor, "string", clave);
});

test("RAG de voz: devuelve los fragmentos sin pasar por otra IA, que era una espera de más", async () => {
  db.setHandler((text) => (/ORDER BY embedding <=>/.test(text) ? [{ id: "1", text: "Plazo de 20 días hábiles.", metadata: { category: "derecho-laboral" }, distancia: 0.1 }] : []));
  const respuesta = await runSistemaRagVoz({ query: "¿qué plazo tengo?", category: "derecho-laboral" });

  assert.match(respuesta, /Plazo de 20 días hábiles\./);
  assert.match(respuesta, /una o dos frases/);
  assert.match(respuesta, /no inventes/i);
  assert.equal(openai.chatCalls.length, 0, "no se llama al modelo de texto");
  assert.equal(openai.embeddingCalls.length, 1);
  assert.equal(db.calls[0].params[1], RAG_TOP_K_VOZ);
});

test("RAG de voz: sin fragmentos dice que no hay información", async () => {
  const respuesta = await runSistemaRagVoz({ query: "algo que no está" });
  assert.match(respuesta, /^No dispongo de información/);
  assert.equal(openai.chatCalls.length, 0);
});

test("RAG de voz: los fragmentos largos se recortan (Retell corta los resultados a 15.000 caracteres)", async () => {
  const largo = "Despido improcedente. ".repeat(400).trim();
  db.setHandler((text) => (/ORDER BY embedding <=>/.test(text) ? [1, 2, 3].map((n) => ({ id: String(n), text: `F${n} ${largo}`, metadata: null, distancia: n / 10 })) : []));
  const respuesta = await runSistemaRagVoz({ query: "despido" });

  assert.match(respuesta, /F1 Despido/, "el más cercano va siempre");
  assert.ok(respuesta.length < RAG_MAX_CARACTERES_VOZ + 400, `mide ${respuesta.length}`);
  assert.ok(RAG_MAX_CARACTERES_VOZ < 15000);
});
