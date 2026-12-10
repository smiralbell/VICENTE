// Pruebas del acceso del MCP a la base de conocimiento (RAG), sin base de datos ni claves reales.
// Ejecutar desde la raíz del proyecto:  node scripts/test-mcp-rag.mjs   (Node 22.18+ o 24)
//
// lib/db.ts, lib/openai.ts y lib/env.ts se cambian por los stubs de scripts/test-stubs/.
// Los fragmentos son inventados: no hay datos de clientes.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { useStubs } from "./test-stubs/loader.mjs";

const STUBS = new URL("./test-stubs/", import.meta.url);
useStubs({
  "lib/db.ts": new URL("mcp-db.ts", STUBS).href,
  "lib/openai.ts": new URL("mcp-openai.ts", STUBS).href,
  "lib/env.ts": new URL("env.ts", STUBS).href,
});

const db = await import("./test-stubs/mcp-db.ts");
const openai = await import("./test-stubs/mcp-openai.ts");
const { buscarFragmentosRag, runSistemaRag } = await import("../lib/chat/tools.ts");
const { MCP_TOOLS, ToolInputError } = await import("../lib/mcp/tools.ts");

const tool = (name) => {
  const found = MCP_TOOLS.find((t) => t.name === name);
  assert.ok(found, `falta la herramienta ${name}`);
  return found;
};

// Un fragmento largo (más de 300 caracteres) para comprobar que llega entero.
const LARGO = "Despido improcedente. ".repeat(300).trim();
const FRAGMENTOS = [
  { id: "00000000-0000-4000-8000-000000000001", text: LARGO, metadata: { category: "derecho-laboral", source: "prueba" }, distancia: 0.12 },
  { id: "00000000-0000-4000-8000-000000000002", text: "Plazo de 20 días hábiles para reclamar.", metadata: { category: "derecho-laboral" }, distancia: "0.3456" },
];

function rowsForVectors(text) {
  if (/ORDER BY embedding <=>/.test(text)) return FRAGMENTOS;
  return [];
}

beforeEach(() => {
  db.reset();
  openai.reset();
});

test("buscarFragmentosRag: misma búsqueda que la IA (coseno, 10 por defecto) y devuelve cada fragmento entero", async () => {
  db.setHandler(rowsForVectors);
  const fragmentos = await buscarFragmentosRag({ query: "me han despedido" });

  assert.equal(openai.embeddingCalls.length, 1);
  assert.deepEqual(openai.embeddingCalls[0], { input: "me han despedido", model: "text-embedding-3-small" });
  const call = db.calls[0];
  assert.match(call.text, /embedding <=> \$1::vector AS distancia/);
  assert.match(call.text, /ORDER BY embedding <=> \$1::vector LIMIT \$2/);
  assert.equal(call.params[0], "[0.1,0.2,0.3]");
  assert.equal(call.params[1], 10);
  assert.equal(call.params.length, 2);

  assert.equal(fragmentos.length, 2);
  assert.equal(fragmentos[0].texto, LARGO);
  assert.equal(fragmentos[0].id, FRAGMENTOS[0].id);
  assert.equal(fragmentos[0].categoria, "derecho-laboral");
  assert.equal(fragmentos[1].distancia, 0.3456, "la distancia llega como número");
});

test("buscarFragmentosRag: filtra por categoría y usa la función de consulta que se le pase", async () => {
  db.setHandler(rowsForVectors);
  await buscarFragmentosRag({ query: "despido", category: "derecho-laboral", limit: 3 }, db.readOnlyQuery);
  const call = db.calls[0];
  assert.equal(call.via, "readOnlyQuery");
  assert.match(call.text, /WHERE metadata->>'category' = \$3/);
  assert.deepEqual(call.params.slice(1), [3, "derecho-laboral"]);
});

test("runSistemaRag: la IA del chat y de voz recibe lo mismo que antes", async () => {
  db.setHandler(rowsForVectors);
  openai.setReply("Tiene 20 días hábiles.");
  const respuesta = await runSistemaRag({ query: "¿cuánto plazo tengo?" });

  assert.equal(respuesta, "Tiene 20 días hábiles.");
  const { messages, model } = openai.chatCalls[0];
  assert.equal(model, "valor-de-prueba-OPENAI_CHAT_MODEL");
  assert.equal(
    messages[0].content,
    "You are an assistant for question-answering tasks. Use the following pieces of retrieved context to answer the question.\n" +
      "It is mandatory that you always use the retrieved context to answer.\n" +
      "If you don't know the answer, just say that you don't know, don't try to make up an answer.\n" +
      "----------------\nContext: " +
      `${LARGO}\n\nPlazo de 20 días hábiles para reclamar.`
  );
  assert.deepEqual(messages[1], { role: "user", content: "¿cuánto plazo tengo?" });
  assert.equal(db.calls[0].via, "query", "el chat sigue usando la conexión normal");
  assert.equal(db.calls[0].params[1], 10);
});

test("runSistemaRag: sin fragmentos, el mismo mensaje de antes y sin llamar al modelo", async () => {
  const respuesta = await runSistemaRag({ query: "algo que no está" });
  assert.equal(respuesta, "No dispongo de información sobre ese tema en la base de conocimiento.");
  assert.equal(openai.chatCalls.length, 0);
});

test("consultar_rag: devuelve los fragmentos enteros, con id, categoría y distancia, y la respuesta de sistema_rag", async () => {
  db.setHandler(rowsForVectors);
  openai.setReply("Respuesta redactada.");
  const out = await tool("consultar_rag").run({ pregunta: "me han despedido" });

  assert.equal(out.pregunta, "me han despedido");
  assert.equal(out.resultados, 10);
  assert.equal(out.fragmentos.length, 2);
  assert.deepEqual(out.fragmentos[0], {
    posicion: 1,
    id: FRAGMENTOS[0].id,
    categoria: "derecho-laboral",
    distancia: 0.12,
    caracteres: LARGO.length,
    texto: LARGO,
    metadata: FRAGMENTOS[0].metadata,
  });
  assert.equal(out.respuesta_sistema_rag, "Respuesta redactada.");
  // La respuesta se redacta con los mismos fragmentos que devuelve el MCP.
  assert.ok(openai.chatCalls[0].messages[0].content.endsWith(`${LARGO}\n\nPlazo de 20 días hábiles para reclamar.`));
  assert.ok(db.calls.every((c) => c.via === "readOnlyQuery"), "el MCP solo lee, en transacción de solo lectura");
});

test("consultar_rag: solo_fragmentos (true o \"true\") no llama al modelo de chat", async () => {
  db.setHandler(rowsForVectors);
  for (const valor of [true, "true"]) {
    const out = await tool("consultar_rag").run({ pregunta: "despido", solo_fragmentos: valor });
    assert.equal(out.fragmentos.length, 2);
    assert.equal("respuesta_sistema_rag" in out, false);
  }
  assert.equal(openai.chatCalls.length, 0);
});

test("consultar_rag: resultados entre 1 y 10, y categoría desconocida o pregunta vacía dan error claro", async () => {
  db.setHandler(rowsForVectors);
  await tool("consultar_rag").run({ pregunta: "despido", resultados: 50, solo_fragmentos: true });
  assert.equal(db.calls[0].params[1], 10);
  await tool("consultar_rag").run({ pregunta: "despido", resultados: 0, solo_fragmentos: true });
  assert.equal(db.calls[1].params[1], 1);

  await assert.rejects(tool("consultar_rag").run({ pregunta: "  " }), ToolInputError);
  await assert.rejects(tool("consultar_rag").run({ pregunta: "despido", categoria: "astrologia" }), ToolInputError);
});

test("consultar_rag: sin fragmentos lo dice y no llama al modelo", async () => {
  const out = await tool("consultar_rag").run({ pregunta: "nada" });
  assert.deepEqual(out.fragmentos, []);
  assert.equal(openai.chatCalls.length, 0);
  assert.equal(out.respuesta_sistema_rag, "No dispongo de información sobre ese tema en la base de conocimiento.");
});

test("ver_documentos_rag con id: el fragmento entero", async () => {
  db.setHandler((text, params) => (/WHERE id::text = \$1/.test(text) && params[0] === FRAGMENTOS[0].id ? [FRAGMENTOS[0]] : []));
  const out = await tool("ver_documentos_rag").run({ id: FRAGMENTOS[0].id });
  assert.deepEqual(out, {
    encontrado: true,
    id: FRAGMENTOS[0].id,
    categoria: "derecho-laboral",
    caracteres: LARGO.length,
    texto: LARGO,
    metadata: FRAGMENTOS[0].metadata,
  });
  assert.deepEqual(await tool("ver_documentos_rag").run({ id: "no-existe" }), { encontrado: false, id: "no-existe" });
  assert.ok(db.calls.every((c) => c.via === "readOnlyQuery"));
});

test("ver_documentos_rag sin argumentos: recuento por categoría y total", async () => {
  db.setHandler(() => [
    { categoria: "derecho-laboral", fragmentos: 140 },
    { categoria: "equipo", fragmentos: 12 },
  ]);
  const out = await tool("ver_documentos_rag").run({});
  assert.equal(out.total, 152);
  assert.equal(out.por_categoria.length, 2);
});

test("ver_documentos_rag con categoría: el inicio de cada fragmento, su tamaño y cómo verlo entero", async () => {
  db.setHandler((text) => (/COUNT\(\*\)/.test(text) ? [{ n: "2" }] : FRAGMENTOS));
  const out = await tool("ver_documentos_rag").run({ categoria: "derecho-laboral" });
  assert.equal(out.fragmentos[0].inicio, LARGO.slice(0, 300));
  assert.equal(out.fragmentos[0].caracteres, LARGO.length);
  assert.match(out.fragmentos[0].ver, /ver_documentos_rag con id/);
  assert.equal(out.paginacion.total, 2);
});

test("todas las consultas SQL directas del MCP van en transacción de solo lectura", async () => {
  db.setHandler(() => []);
  for (const [name, args] of [
    ["resumen", {}],
    ["listar_leads", { buscar: "x" }],
    ["listar_conversaciones", {}],
    ["buscar", { texto: "hola" }],
    ["listar_llamadas", {}],
    ["ver_auditorias", {}],
    ["listar_logs", {}],
    ["listar_correos", {}],
    ["ver_documentos_rag", {}],
    ["consultar_rag", { pregunta: "hola", solo_fragmentos: true }],
  ]) {
    await tool(name).run(args);
  }
  assert.ok(db.calls.length > 10);
  assert.deepEqual(db.calls.filter((c) => c.via !== "readOnlyQuery").map((c) => c.text), []);
});
