import { existsSync, readFileSync } from "fs";
import { join } from "path";

// Registro de cambios en lenguaje sencillo (carpeta cambios/ en la raíz del proyecto). Lo sirve ver_cambios en el MCP.
// En producción la carpeta la copia el Dockerfile junto a server.js, que arranca en ese mismo directorio.

export const NOMBRE_CAMBIO = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type CambioResumen = { archivo: string; fecha: string; titulo: string };

function carpetaPorDefecto(): string {
  return join(process.cwd(), "cambios");
}

// Nombre del archivo sin .md, o null si no tiene forma de cambio (así nunca se sale de la carpeta).
function nombreValido(nombre: string): string | null {
  const limpio = nombre.trim().replace(/\.md$/, "");
  return NOMBRE_CAMBIO.test(limpio) ? limpio : null;
}

// Texto entero de un cambio, o null si el nombre no es válido o no existe.
export function leerCambio(nombre: string, carpeta = carpetaPorDefecto()): string | null {
  const limpio = nombreValido(nombre);
  if (!limpio) return null;
  const ruta = join(carpeta, `${limpio}.md`);
  return existsSync(ruta) ? readFileSync(ruta, "utf8") : null;
}

// Cambios en el orden del índice (cambios/README.md, el más reciente arriba). Con desde (AAAA-MM-DD), solo los de ese día en adelante.
export function listarCambios(carpeta = carpetaPorDefecto(), desde?: string): CambioResumen[] {
  const indice = readFileSync(join(carpeta, "README.md"), "utf8");
  // Solo la lista de la sección «## Cambios»; los ejemplos de las instrucciones no cuentan.
  const seccion = indice.split(/^## Cambios\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const nombres = Array.from(seccion.matchAll(/\]\((\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\.md\)/g), (m) => m[1]);
  return nombres
    .filter((nombre) => !desde || nombre.slice(0, 10) >= desde)
    .map((archivo) => {
      const texto = leerCambio(archivo, carpeta) ?? "";
      const [anio, mes, dia] = archivo.slice(0, 10).split("-");
      return { archivo, fecha: `${dia}-${mes}-${anio}`, titulo: texto.match(/^# (.+)$/m)?.[1].trim() ?? archivo };
    });
}
