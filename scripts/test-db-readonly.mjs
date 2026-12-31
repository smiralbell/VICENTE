// Pruebas de readOnlyQuery (lib/db.ts), la consulta de solo lectura que usa el MCP de socios.
// Ejecutar desde la raíz del proyecto:  node scripts/test-db-readonly.mjs   (Node 22.18+ o 24)
//
// El paquete pg se cambia por scripts/test-stubs/pg.mjs: no se conecta a ninguna base de datos.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { useStubs } from "./test-stubs/loader.mjs";

const PG_STUB = new URL("./test-stubs/pg.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "pg") return { url: PG_STUB, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
useStubs({});

const pg = await import(PG_STUB);
const { readOnlyQuery } = await import("../lib/db.ts");

beforeEach(() => pg.reset());

test("abre una transacción de solo lectura, consulta y la deshace siempre", async () => {
  const result = await readOnlyQuery("SELECT 1 WHERE $1 = $1", ["a"]);
  assert.deepEqual(result, { rows: [{ ok: true }], rowCount: 1 });
  assert.deepEqual(pg.log, [
    { text: "BEGIN READ ONLY", params: undefined },
    { text: "SELECT 1 WHERE $1 = $1", params: ["a"] },
    { text: "ROLLBACK", params: undefined },
    { release: "devuelta" },
  ]);
});

test("si la consulta falla (por ejemplo, porque intenta escribir), deshace, devuelve la conexión y lanza el error", async () => {
  pg.failWhen("INSERT");
  await assert.rejects(readOnlyQuery("INSERT INTO x VALUES (1)"), { code: "25006" });
  assert.deepEqual(pg.log.map((l) => l.text ?? l.release), ["BEGIN READ ONLY", "INSERT INTO x VALUES (1)", "ROLLBACK", "devuelta"]);
});

test("si ni siquiera se puede deshacer, la conexión se descarta en vez de volver al pool", async () => {
  pg.failWhen("ROLLBACK");
  await readOnlyQuery("SELECT 1");
  assert.deepEqual(pg.log.at(-1), { release: "destruida" });
});

test("una conexión en reposo cortada no tumba la app: el pool tiene quien recoja el error", () => {
  assert.equal(typeof pg.poolListeners.error, "function");
});
