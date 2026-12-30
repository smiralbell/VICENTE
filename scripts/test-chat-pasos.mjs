// Pruebas del turno de chat cuando la IA encadena herramientas y agota los pasos sin contestar.
// Ejecutar desde la raíz del proyecto:  node --test scripts/test-chat-pasos.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { useStubs } from "./test-stubs/loader.mjs";

const modulo = (codigo) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const STUBS = new URL("./test-stubs/", import.meta.url);
const ia = { peticiones: [], responder: null, resultado: "Datos guardados.", incidencias: 0, guardado: "" };
globalThis.pruebaChat = ia;

useStubs({
  "lib/env.ts": new URL("env.ts", STUBS).href,
  "lib/incidents.ts": modulo("export const reportIncident = async () => { globalThis.pruebaChat.incidencias++; };"),
  "lib/openai.ts": modulo(`export const chatCompletion = async (model, messages, tools) => {
    const ia = globalThis.pruebaChat; ia.peticiones.push({ messages: [...messages], tools }); return ia.responder(tools, ia.peticiones.length); };`),
  "lib/chat/tools.ts": modulo("export const CHAT_TOOLS = [{}]; export const executeTool = async () => globalThis.pruebaChat.resultado;"),
  "lib/chat/memory.ts": modulo("export const loadHistory = async () => [{ role: 'assistant', content: 'Hola' }]; export const saveTurn = async (s, u, a) => { globalThis.pruebaChat.guardado = a; };"),
  "lib/chat/datos.ts": modulo("export const describeChatDatos = () => ''; export const extractDatos = () => ({}); export const getChatDatos = async () => ({}); export const saveChatDatos = async () => {};"),
});
process.env.OPENAI_CHAT_MODEL ??= "modelo-de-prueba";
const { runChatTurn } = await import("../lib/chat/agent.ts");

const pideHerramienta = { role: "assistant", content: null, tool_calls: [{ id: "1", type: "function", function: { name: "sistema_rag", arguments: "{}" } }] };
beforeEach(() => Object.assign(ia, { peticiones: [], resultado: "Datos guardados.", incidencias: 0, guardado: "" }));

test("si agota los pasos con herramientas, pide una última respuesta sin herramientas", async () => {
  ia.responder = (tools) => (tools ? pideHerramienta : { role: "assistant", content: "¿Qué día recibió la resolución?" });
  const respuesta = await runChatTurn("s", "Me han denegado la incapacidad");
  assert.equal(respuesta, "¿Qué día recibió la resolución?");
  assert.equal(ia.guardado, respuesta);
  assert.equal(ia.peticiones.length, 6);
  const ultima = ia.peticiones.at(-1).messages.at(-1);
  assert.equal(ultima.role, "system");
  assert.match(ultima.content, /No diga que ha registrado/);
});

test("si contesta antes de agotar los pasos, no hay petición de más", async () => {
  ia.responder = (_tools, n) => (n < 3 ? pideHerramienta : { role: "assistant", content: "Buenos días." });
  assert.equal(await runChatTurn("s", "Hola"), "Buenos días.");
  assert.equal(ia.peticiones.length, 3);
});

test("si la última petición falla, no rompe el turno y avisa de la incidencia", async () => {
  ia.responder = (tools) => { if (tools) return pideHerramienta; throw new Error("sin servicio"); };
  assert.match(await runChatTurn("s", "Hola"), /repetirme su consulta/);
  assert.equal(ia.incidencias, 1);
});

test("si el caso ya se entregó y agota los pasos, lo confirma con la frase fija", async () => {
  ia.resultado = "Solicitud registrada. El despacho ha recibido el aviso.";
  ia.responder = (tools) => { if (tools) return pideHerramienta; throw new Error("no debería pedirse"); };
  assert.match(await runChatTurn("s", "Sí"), /Su caso ya ha llegado al despacho/);
  assert.equal(ia.incidencias, 0);
});
