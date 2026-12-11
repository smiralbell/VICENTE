// Stub de lib/retell.ts para las pruebas: no hace llamadas, solo guarda lo que se pediría a Retell.
import type { CreatePhoneCallInput } from "../../lib/retell";

export const llamadas: CreatePhoneCallInput[] = [];

export function reset(): void {
  llamadas.length = 0;
}

export async function createPhoneCall(input: CreatePhoneCallInput): Promise<unknown> {
  llamadas.push(input);
  return { call_id: "call_prueba" };
}
