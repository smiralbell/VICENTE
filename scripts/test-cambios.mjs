// Pruebas del registro de cambios (carpeta cambios/) y de lib/cambios.ts, que usa ver_cambios en el MCP.
// Ejecutar desde la raíz del proyecto:  node scripts/test-cambios.mjs   (Node 22.18+ o 24)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { useStubs } from "./test-stubs/loader.mjs";

const STUBS = new URL("./test-stubs/", import.meta.url);
useStubs({
  "lib/db.ts": new URL("mcp-db.ts", STUBS).href,
  "lib/openai.ts": new URL("mcp-openai.ts", STUBS).href,
  "lib/env.ts": new URL("env.ts", STUBS).href,
});
const { listarCambios, leerCambio, NOMBRE_CAMBIO } = await import("../lib/cambios.ts");
const { MCP_TOOLS, ToolInputError } = await import("../lib/mcp/tools.ts");
const verCambios = MCP_TOOLS.find((t) => t.name === "ver_cambios");

const CAMBIOS = fileURLToPath(new URL("../cambios/", import.meta.url));
const APARTADOS = ["Qué se cambió", "Por qué", "Antes", "Ahora", "Cómo comprobarlo"];
const archivos = readdirSync(CAMBIOS).filter((f) => f !== "README.md");
const indice = readFileSync(join(CAMBIOS, "README.md"), "utf8");

test("existe el índice y al menos un cambio", () => {
  assert.ok(archivos.length > 0);
  assert.match(indice, /^## Cambios$/m);
});

test("cada archivo se llama AAAA-MM-DD-nombre-claro.md, con una fecha real", () => {
  for (const archivo of archivos) {
    const nombre = archivo.replace(/\.md$/, "");
    assert.ok(archivo.endsWith(".md") && NOMBRE_CAMBIO.test(nombre), `nombre no válido: ${archivo}`);
    const fecha = new Date(`${nombre.slice(0, 10)}T00:00:00Z`);
    assert.equal(fecha.toISOString().slice(0, 10), nombre.slice(0, 10), `fecha no válida: ${archivo}`);
  }
});

test("cada cambio tiene título, quién lo pidió y los cinco apartados en orden", () => {
  for (const archivo of archivos) {
    const texto = readFileSync(join(CAMBIOS, archivo), "utf8");
    assert.match(texto, /^# \S/, `${archivo}: falta el título`);
    assert.match(texto, /^Pedido por: \S/m, `${archivo}: falta «Pedido por:»`);
    const titulos = [...texto.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
    assert.deepEqual(titulos, APARTADOS, `${archivo}: apartados distintos de la plantilla`);
    for (const apartado of APARTADOS) {
      const cuerpo = texto.split(`## ${apartado}`)[1].split(/^## /m)[0].trim();
      assert.ok(cuerpo.length > 0, `${archivo}: «${apartado}» está vacío`);
    }
  }
});

test("el índice lista todos los cambios, una vez cada uno, del más reciente al más antiguo", () => {
  const enlaces = [...indice.matchAll(/\]\((\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md)\)/g)].map((m) => m[1]);
  assert.deepEqual([...enlaces].sort(), [...archivos].sort(), "el índice y la carpeta no coinciden");
  assert.equal(new Set(enlaces).size, enlaces.length, "hay un cambio repetido en el índice");
  const fechas = enlaces.map((e) => e.slice(0, 10));
  assert.deepEqual(fechas, [...fechas].sort().reverse(), "el índice no está ordenado del más reciente al más antiguo");
});

test("la imagen Docker incluye cambios/: el Dockerfile la copia y .dockerignore no la excluye", () => {
  const raiz = fileURLToPath(new URL("../", import.meta.url));
  assert.match(readFileSync(join(raiz, "Dockerfile"), "utf8"), /^COPY --from=builder .*\/app\/cambios \.\/cambios$/m);
  const ignorados = readFileSync(join(raiz, ".dockerignore"), "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  for (const patron of ignorados) {
    assert.ok(!/^(\*\*\/|cambios)/.test(patron), `.dockerignore excluiría cambios/: ${patron}`);
  }
});

test("listarCambios y leerCambio leen la carpeta real", () => {
  const lista = listarCambios(CAMBIOS);
  assert.equal(lista.length, archivos.length);
  const primero = lista[0];
  assert.match(primero.fecha, /^\d{2}-\d{2}-\d{4}$/);
  assert.ok(leerCambio(primero.archivo, CAMBIOS).startsWith(`# ${primero.titulo}`));
});

test("listarCambios sigue el orden del índice y filtra desde un día", () => {
  const dir = mkdtempSync(join(tmpdir(), "cambios-"));
  try {
    writeFileSync(join(dir, "2026-01-02-segundo.md"), "# Segundo cambio\n");
    writeFileSync(join(dir, "2026-01-01-primero.md"), "# Primer cambio\n");
    writeFileSync(
      join(dir, "README.md"),
      "# Registro\n\n## Cambios\n\n- 02/01/2026 · [Segundo cambio](2026-01-02-segundo.md): b.\n- 01/01/2026 · [Primer cambio](2026-01-01-primero.md): a.\n\n## Cómo se añade\n\n[Ejemplo](2025-01-01-ejemplo.md)\n"
    );
    assert.deepEqual(listarCambios(dir), [
      { archivo: "2026-01-02-segundo", fecha: "02-01-2026", titulo: "Segundo cambio" },
      { archivo: "2026-01-01-primero", fecha: "01-01-2026", titulo: "Primer cambio" },
    ]);
    assert.deepEqual(listarCambios(dir, "2026-01-02").map((c) => c.archivo), ["2026-01-02-segundo"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("leerCambio solo abre archivos de la carpeta con nombre de cambio", () => {
  for (const nombre of ["../package", "..\\package", "README", "2026-12-10-../../package", "/etc/passwd", ""]) {
    assert.equal(leerCambio(nombre, CAMBIOS), null, nombre);
  }
  assert.equal(leerCambio("2099-01-01-no-existe", CAMBIOS), null);
  const archivo = archivos[0];
  assert.equal(leerCambio(archivo, CAMBIOS), readFileSync(join(CAMBIOS, archivo), "utf8"), "acepta el nombre con .md");
});

test("ver_cambios (MCP): la lista, la lista desde un día y un cambio entero", async () => {
  assert.ok(verCambios, "falta la herramienta ver_cambios");
  const todos = await verCambios.run({});
  assert.equal(todos.total, archivos.length);
  assert.deepEqual(todos.cambios, listarCambios(CAMBIOS));

  const futuros = await verCambios.run({ desde: "01-01-2099" });
  assert.deepEqual(futuros.cambios, []);

  const nombre = todos.cambios[0].archivo;
  const uno = await verCambios.run({ archivo: nombre });
  assert.equal(uno.archivo, nombre);
  assert.equal(uno.texto, readFileSync(join(CAMBIOS, `${nombre}.md`), "utf8"));

  assert.deepEqual(await verCambios.run({ archivo: "2099-01-01-no-existe" }), { encontrado: false, archivo: "2099-01-01-no-existe" });
  await assert.rejects(verCambios.run({ desde: "2026/12/10" }), ToolInputError);
  await assert.rejects(verCambios.run({ desde: "31-02-2026" }), ToolInputError);
});
