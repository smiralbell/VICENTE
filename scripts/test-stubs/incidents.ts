// Stub de lib/incidents.ts para las pruebas: no avisa al CRM, solo guarda cada incidencia.
export const reported: { source: string; message: string }[] = [];

export function reset(): void {
  reported.length = 0;
}

export async function reportIncident(source: string, error: unknown): Promise<void> {
  reported.push({ source, message: error instanceof Error ? error.message : String(error) });
}
