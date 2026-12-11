// Textos y etiquetas de las columnas de valoración del panel de leads («Caso», «Según la IA», «Según el despacho»).
// Sin dependencias de servidor: lo usan componentes de cliente.

export const AYUDA_COLUMNAS = {
  caso:
    "Una frase que resume el caso y, debajo, el tipo de derecho. La escribe la IA a partir de lo que la persona contó en el formulario, el chat o la llamada.",
  ia:
    "Si la IA cree que el despacho puede llevar el caso (Sí) o no (No), según sus áreas de trabajo. Pase el ratón por encima para ver el motivo. «—» si aún no hay caso que valorar.",
  despacho:
    "Lo marca el despacho: Sí si acepta el caso, No si no lo acepta, N/A si aún no lo ha decidido. Puede añadir una nota. Sirve para comparar con la IA y afinarla.",
} as const;

// Largo máximo de la nota del despacho (lo comprueba también el servidor).
export const NOTA_MAX = 500;

export type Pill = { label: string; className: string };

const SI: Pill = { label: "Sí", className: "bg-emerald-100 text-emerald-800 border border-emerald-200" };
const NO: Pill = { label: "No", className: "bg-rose-100 text-rose-800 border border-rose-200" };
const NADA: Pill = { label: "—", className: "bg-paper-border text-paper-muted" };
const NA: Pill = { label: "N/A", className: "bg-slate-100 text-slate-600 border border-slate-200" };

// «Según la IA»: true / false / null (sin valorar o sin caso).
export function pillIa(acepta: boolean | null | undefined): Pill {
  if (acepta === true) return SI;
  if (acepta === false) return NO;
  return NADA;
}

// Opciones del desplegable «Según el despacho» (las claves son las que acepta POST /api/leads/[id]/valoracion).
export const OPCIONES_DESPACHO: { key: "na" | "si" | "no"; label: string; className: string }[] = [
  { key: "na", label: NA.label, className: NA.className },
  { key: "si", label: SI.label, className: SI.className },
  { key: "no", label: NO.label, className: NO.className },
];

export function claveDespacho(acepta: boolean | null | undefined): "na" | "si" | "no" {
  if (acepta === true) return "si";
  if (acepta === false) return "no";
  return "na";
}
