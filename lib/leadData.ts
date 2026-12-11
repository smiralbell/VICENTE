// Comprobaciones de los datos del cliente antes de guardar un lead y avisar al despacho (chat y agente de voz).
import { query } from "./db";
import { validatePhone } from "./phone";

// Lo que la IA escribe cuando el cliente no quiere dar su nombre: se acepta, para no dejarle sin atender.
export const NAME_REFUSED = "No lo ha facilitado";

// Textos de relleno o genéricos que la IA a veces pone en lugar del nombre real.
const PLACEHOLDER_NAME = /^(\[.*\]|\{\{.*\}\}|-+|n\/?a|null|undefined|no indicado|desconocido|sin nombre|usuario|cliente|clienta|cliente del despacho|clienta del despacho|cliente nuevo|nuevo cliente|abogad[oa] contrari[oa]|(el|la) abogad[oa] contrari[oa]|proveedor|particular)$/i;

export function isRealName(name: string): boolean {
  const text = name.trim();
  if (text.toLowerCase() === NAME_REFUSED.toLowerCase()) return true;
  // «(sin nombre)», «(pendiente)», «Cliente sin nombre indicado»...: textos de relleno de la IA, no nombres.
  const bare = text.replace(/^[\s()[\]{}«»"'.-]+|[\s()[\]{}«»"'.-]+$/g, "");
  return text.length >= 2 && bare.length >= 2 && !PLACEHOLDER_NAME.test(text) && !PLACEHOLDER_NAME.test(bare) && !EXTRA_PLACEHOLDER.test(bare);
}

const EXTRA_PLACEHOLDER = /^((el|la|un|una)\s+)?(cliente|clienta|usuario|usuaria|persona|interesad[oa]|nombre)?\s*(sin nombre|no indicad[oa]|no facilitad[oa]|pendiente|desconocid[oa]|an[oó]nim[oa])(\s+(indicado|facilitado|de momento|todav[ií]a))?$|^(pendiente|nombre|an[oó]nim[oa]|desconocid[oa]|no consta)$/i;

// El abogado necesita el nombre para llamar: la IA lo pide con amabilidad hasta este número de veces.
// Para cambiarlo, cambia este número y el de los prompts de los agentes de voz (docs/retell/).
export const NOMBRE_MAX_INTENTOS = 3;

// Lo que dice el correo al despacho cuando la persona no ha querido dar su nombre.
export const NOMBRE_NO_DADO = `Se le ha pedido el nombre ${NOMBRE_MAX_INTENTOS} veces y no ha querido darlo`;

export const ASK_NAME =
  "Falta el nombre del cliente. Pídeselo con amabilidad y explícale que el abogado lo necesita para llamarle y revisar su caso, " +
  "por ejemplo: «Para que el abogado pueda llamarle, ¿me indica su nombre, por favor?». Después vuelve a usar la herramienta con su nombre real. " +
  `Pídelo como mucho ${NOMBRE_MAX_INTENTOS} veces en total en la conversación. Si después de pedirlo ${NOMBRE_MAX_INTENTOS} veces sigue sin querer darlo, ` +
  `vuelve a usarla con el nombre «${NAME_REFUSED}». No pongas «Cliente del despacho» ni otros textos en lugar del nombre, y no hables de fallos.`;

export function isNameRefused(name: string): boolean {
  return name.trim().toLowerCase() === NAME_REFUSED.toLowerCase();
}

// El nombre tal como va en los correos al despacho: el real o la frase que explica por qué no está.
export function nombreParaCorreo(name: string): string {
  return isNameRefused(name) ? NOMBRE_NO_DADO : name.trim();
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

// El primer nombre real de la lista (lo que dijo el cliente, las variables de la llamada, el chat, el lead...).
export function pickName(...candidates: (string | null | undefined)[]): string {
  for (const candidate of candidates) {
    const name = (candidate ?? "").trim();
    if (name && !/^\{\{.*\}\}$/.test(name) && isRealName(name) && name.toLowerCase() !== NAME_REFUSED.toLowerCase()) return name;
  }
  // Si ninguno es un nombre real pero el cliente dijo que no quería darlo, se respeta.
  return candidates.map((c) => (c ?? "").trim()).find((c) => c.toLowerCase() === NAME_REFUSED.toLowerCase()) ?? "";
}

// El primer email válido de la lista.
export function pickEmail(...candidates: (string | null | undefined)[]): string {
  for (const candidate of candidates) {
    const email = (candidate ?? "").trim();
    if (EMAIL_RE.test(email) && !/^\{\{.*\}\}$/.test(email)) return email.match(EMAIL_RE)![0];
  }
  return "";
}

// Nombre y email que ya tenemos de esta persona en algún lead con su teléfono (p. ej. los del formulario web),
// para que ningún correo al despacho salga sin ellos aunque la IA no los rellene.
export async function knownContact(phone: string): Promise<{ name: string; email: string }> {
  const normalized = validatePhone(phone).phone || phone;
  const digits = normalized.replace(/\D/g, "").slice(-9);
  if (digits.length < 9) return { name: "", email: "" };
  const { rows } = await query<{ name: string | null; email: string | null }>(
    `SELECT name, email FROM eliasymunozabogados_leads
     WHERE regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') LIKE $1 ORDER BY created_at DESC`,
    [`%${digits}`]
  );
  return { name: pickName(...rows.map((r) => r.name)), email: pickEmail(...rows.map((r) => r.email)) };
}

// Si el cliente ha dictado su correo y la IA lo ha puesto en el resumen pero no en su campo, se toma del resumen.
export function emailOrFromSummary(email: string, summary: string): string {
  const given = email.trim();
  if (EMAIL_RE.test(given)) return given;
  return summary.match(EMAIL_RE)?.[0] ?? given;
}
