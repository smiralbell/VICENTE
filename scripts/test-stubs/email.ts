// Stub de lib/email.ts para las pruebas: no envía correos, solo los guarda. Puede simular un fallo del servidor.
export type CorreoEnviado = { to: string; subject: string; html: string };

export const sent: CorreoEnviado[] = [];
let failing = false;

export function setFailing(value: boolean): void {
  failing = value;
}

export function reset(): void {
  sent.length = 0;
  failing = false;
}

export function citasRecipients(): string {
  return "despacho@ejemplo.test";
}

export function htmlToText(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export async function sendMail(params: CorreoEnviado): Promise<void> {
  if (failing) {
    throw new Error(`Correo NO enviado tras 3 intentos («${params.subject}» a ${params.to}): fallo simulado`);
  }
  sent.push(params);
}
