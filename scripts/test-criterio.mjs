// Pruebas del criterio de casos: la columna «Según la IA», el chat y los dos agentes de voz rechazan los mismos asuntos.
// Ejecutar desde la raíz del proyecto:  node --test scripts/test-criterio.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { useStubs } from "./test-stubs/loader.mjs";

const STUBS = new URL("./test-stubs/", import.meta.url);
useStubs({
  "lib/db.ts": new URL("mcp-db.ts", STUBS).href,
  "lib/openai.ts": new URL("mcp-openai.ts", STUBS).href,
  "lib/env.ts": new URL("env.ts", STUBS).href,
  "lib/incidents.ts": new URL("incidents.ts", STUBS).href,
});

const { ASUNTOS_NO_ATENDIDOS, listaNoAtendidos, listaQueSi } = await import("../lib/criterioCasos.ts");
const { INSTRUCCIONES } = await import("../lib/valoracion.ts");
const { AGENT_SYSTEM_PROMPT, TOOL_DESCRIPTIONS } = await import("../lib/chat/prompt.ts");
const voz = (archivo) => readFileSync(new URL(`../docs/retell/${archivo}`, import.meta.url), "utf8");

test("la columna «Según la IA» y el chat llevan la lista entera de asuntos no atendidos", () => {
  for (const texto of [INSTRUCCIONES, AGENT_SYSTEM_PROMPT, TOOL_DESCRIPTIONS.sistema_rag]) {
    assert.ok(texto.includes(listaNoAtendidos()));
  }
});

for (const archivo of ["maria-inbound-prompt.md", "alejandro-outbound-prompt.md"]) {
  test(`${archivo}: nombra todos los asuntos no atendidos`, () => {
    const linea = voz(archivo).split(/\r?\n/).find((l) => l.startsWith("- **No lleva"));
    assert.ok(linea, "falta la línea «No lleva»");
    for (const { nombre } of ASUNTOS_NO_ATENDIDOS) assert.ok(linea.includes(nombre), `falta «${nombre}»`);
  });
}

test("lo que sí se lleva aunque se parezca es igual en la columna, el chat y la voz", () => {
  const textos = [INSTRUCCIONES, AGENT_SYSTEM_PROMPT, voz("maria-inbound-prompt.md"), voz("alejandro-outbound-prompt.md")];
  for (const texto of textos) assert.ok(texto.includes(listaQueSi()));
});

test("los dos agentes de voz llevan exactamente el mismo criterio", () => {
  const criterio = (archivo) => voz(archivo).split(/\r?\n/).filter((l) => /^- \*\*(Sí lleva|No lleva|Decide)/.test(l));
  assert.equal(criterio("maria-inbound-prompt.md").length, 4);
  assert.deepEqual(criterio("maria-inbound-prompt.md"), criterio("alejandro-outbound-prompt.md"));
});

test("la descripción de sistema_rag no ofrece jubilación ni pensiones como área laboral", () => {
  assert.doesNotMatch(TOOL_DESCRIPTIONS.sistema_rag, /Pensiones y jubilación/);
});

test("los contratos que se rigen por la ley de otro país quedan fuera también en la lista de lo que sí se lleva", () => {
  assert.match(listaNoAtendidos(), /contratos y documentos que se rigen por la ley de otro país/);
  assert.match(listaQueSi(), /contratos con empresas o particulares, salvo que se rijan por la ley de otro país/);
});

test("el chat no le dice a un cliente que su asunto no se lleva: lo deriva", () => {
  const regla = AGENT_SYSTEM_PROMPT.split("\n").find((l) => l.startsWith("- Si ya es cliente"));
  assert.match(regla, /ni le diga que el despacho no lleva ese asunto/);
  assert.match(regla, /derivar_interno/);
});

test("María no pregunta si es cliente a quien ya ha dicho que no lo es", () => {
  const texto = voz("maria-inbound-prompt.md");
  assert.match(texto, /Si ya ha dicho que no lo es .*NO se lo preguntes: ve al paso 3/);
});
