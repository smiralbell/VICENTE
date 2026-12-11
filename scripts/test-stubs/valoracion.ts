// Stub de lib/valoracion.ts para las pruebas de los flujos: no llama a la IA, solo apunta qué leads se mandan a valorar.
export const programadas: string[] = [];

export function reset(): void {
  programadas.length = 0;
}

export function programarValoracion(sessionId: string): void {
  programadas.push(sessionId);
}
