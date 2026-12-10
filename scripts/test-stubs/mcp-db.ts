// Stub de lib/db.ts para las pruebas del MCP: no conecta a ninguna base de datos.
// Guarda cada consulta con la función que la hizo (query o readOnlyQuery) y la responde con lo que fije la prueba.
export type QueryCall = { via: "query" | "readOnlyQuery"; text: string; params: (string | number | boolean | null)[] | undefined };
type Handler = (text: string, params?: (string | number | boolean | null)[]) => unknown[];

export const calls: QueryCall[] = [];
let handler: Handler = () => [];

export function setHandler(next: Handler): void {
  handler = next;
}

export function reset(): void {
  calls.length = 0;
  handler = () => [];
}

async function run<T>(via: QueryCall["via"], text: string, params?: (string | number | boolean | null)[]) {
  calls.push({ via, text, params });
  const rows = handler(text, params) as T[];
  return { rows, rowCount: rows.length };
}

export async function query<T = unknown>(text: string, params?: (string | number | boolean | null)[]) {
  return run<T>("query", text, params);
}

export async function readOnlyQuery<T = unknown>(text: string, params?: (string | number | boolean | null)[]) {
  return run<T>("readOnlyQuery", text, params);
}

export async function transaction<T>(fn: (run: typeof query) => Promise<T>): Promise<T> {
  return fn(query);
}

export async function getAppointments() {
  return [];
}

export async function getDashboardSettings() {
  return { offWorkOnly: false, systemPublished: true, updatedAt: null };
}

export async function getLeadsKpis() {
  return {};
}

export async function getLeadNotas() {
  return [];
}

export async function getTranscriptionById() {
  return null;
}
