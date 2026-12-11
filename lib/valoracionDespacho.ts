// Columna «Según el despacho» del dashboard: el despacho marca si acepta el caso (Sí o No) y puede dejar una nota.
// Empieza en N/A (sin marcar). Solo toca sus propias columnas: nunca la valoración de la IA.
import { query } from "./db";
import { NOTA_MAX } from "./valoracionUi";

const LEADS_TABLE = "eliasymunozabogados_leads";
export { NOTA_MAX };

export type ValoracionDespacho = { acepta: boolean | null; nota: string };

const VALORES: Record<string, boolean | null> = { si: true, no: false, na: null };

// Valida lo que llega del dashboard: { acepta: "si" | "no" | "na", nota?: string }.
export function parseValoracionDespacho(body: unknown): ValoracionDespacho | { error: string } {
  if (!body || typeof body !== "object") return { error: "Datos no válidos" };
  const { acepta, nota } = body as { acepta?: unknown; nota?: unknown };
  if (typeof acepta !== "string" || !Object.hasOwn(VALORES, acepta)) return { error: "Valor no válido: debe ser si, no o na" };
  if (nota !== undefined && typeof nota !== "string") return { error: "La nota debe ser texto" };
  const texto = (nota ?? "").trim();
  if (texto.length > NOTA_MAX) return { error: `La nota no puede pasar de ${NOTA_MAX} caracteres` };
  const valor = VALORES[acepta];
  // Volver a N/A borra también la nota.
  return { acepta: valor, nota: valor === null ? "" : texto };
}

// Devuelve false si no existe ningún lead con ese id.
export async function guardarValoracionDespacho(leadId: number, valoracion: ValoracionDespacho): Promise<boolean> {
  const { rowCount } = await query(
    `UPDATE ${LEADS_TABLE} SET despacho_acepta = $2, despacho_nota = $3, despacho_valorado_at = CASE WHEN $2::boolean IS NULL THEN NULL ELSE NOW() END WHERE id = $1`,
    [leadId, valoracion.acepta, valoracion.nota || null]
  );
  return (rowCount ?? 0) > 0;
}
