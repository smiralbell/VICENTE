// Stub del paquete pg para las pruebas de lib/db.ts: no abre conexiones, solo guarda lo que se ejecuta.
export const log = [];
let failOn = null;

// La consulta cuyo texto empiece por este prefijo lanzará un error (null = ninguna).
export function failWhen(prefix) {
  failOn = prefix;
}

export function reset() {
  log.length = 0;
  failOn = null;
}

class FakeClient {
  async query(text, params) {
    log.push({ text, params });
    if (failOn && text.startsWith(failOn)) {
      const error = new Error(`fallo simulado en ${failOn}`);
      error.code = "25006";
      throw error;
    }
    return { rows: [{ ok: true }], rowCount: 1 };
  }
  release(error) {
    log.push({ release: error ? "destruida" : "devuelta" });
  }
}

export const poolListeners = {};

export class Pool {
  on(event, listener) {
    poolListeners[event] = listener;
  }
  async connect() {
    return new FakeClient();
  }
}

export default { Pool };
