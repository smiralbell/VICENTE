// Cargador para las pruebas: resuelve los imports sin extensión (../db → ../db.ts) y el alias @/,
// y cambia los módulos de lib/ que se indiquen por sus stubs (sin base de datos ni claves reales).
import { registerHooks } from "node:module";

const ROOT = new URL("../../", import.meta.url);

// stubs: { "lib/db.ts": "<url del stub>" }. Se compara con el final de la ruta ya resuelta.
export function useStubs(stubs) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const spec = specifier.startsWith("@/") ? new URL(specifier.slice(2), ROOT).href : specifier;
      let resolved;
      try {
        resolved = nextResolve(spec, context);
      } catch (error) {
        const relative = spec.startsWith(".") || spec.startsWith("file:");
        if (!relative || /\.[cm]?[jt]s$/.test(spec)) throw error;
        resolved = nextResolve(`${spec}.ts`, context);
      }
      for (const [suffix, url] of Object.entries(stubs)) {
        if (resolved.url.endsWith(`/${suffix}`)) return { url, shortCircuit: true };
      }
      return resolved;
    },
  });
}
