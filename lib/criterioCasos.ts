// Criterio único de qué casos lleva el despacho. Lo usan la columna «Según la IA» (lib/valoracion.ts) y el chat (lib/chat/prompt.ts).
// Los agentes de voz llevan el mismo texto en docs/retell/*.md: scripts/test-criterio.mjs comprueba que no se separan.
// Sale de las consultas que el despacho ha valorado en el panel (columna «Según el despacho»). Si cambia algo aquí, hay que cambiarlo también en Retell.

export type AsuntoNoAtendido = { nombre: string; detalle: string };

export const ASUNTOS_NO_ATENDIDOS: AsuntoNoAtendido[] = [
  { nombre: "extranjería", detalle: "permisos de residencia o trabajo, nacionalidad, visados" },
  { nombre: "derecho concursal", detalle: "concurso de acreedores, Ley de Segunda Oportunidad" },
  { nombre: "protección de datos", detalle: "derechos sobre datos personales, sanciones de protección de datos" },
  { nombre: "temas fiscales", detalle: "Hacienda, impuestos, plusvalía municipal, tributación de una indemnización" },
  {
    nombre: "Seguridad Social y prestaciones públicas",
    detalle: "jubilación, pensiones de jubilación, viudedad o no contributivas, paro o desempleo, ingreso mínimo vital, cotizaciones, convenio especial, reconocimiento de discapacidad y sus ventajas",
  },
  { nombre: "reclamaciones contra la Administración", detalle: "ayuntamientos y otros organismos públicos" },
  { nombre: "negligencias médicas", detalle: "errores o daños en tratamientos médicos o de estética" },
  { nombre: "asuntos de otro país", detalle: "hechos ocurridos fuera de España o contratos y documentos que se rigen por la ley de otro país" },
  { nombre: "trámites para casarse", detalle: "papeles y gestiones de la boda; las capitulaciones matrimoniales en España sí se llevan" },
];

// Una línea por asunto, para las instrucciones de la IA.
export const listaNoAtendidos = (): string => ASUNTOS_NO_ATENDIDOS.map(({ nombre, detalle }) => `${nombre} (${detalle})`).join("; ");

// Lo que sí lleva aunque se parezca a la lista de arriba. Sin esto la IA rechazaba de más (comprobado con consultas reales el 30/12/2026).
export const ASUNTOS_QUE_SI: string[] = [
  "despidos, acoso y salarios impagados, aunque se mencione el paro",
  "incapacidades laborales, también recurrir su denegación",
  "bajas, permisos por hijos y conciliación",
  "reclamaciones a la empresa, aunque se haya trabajado en otro país",
  "herencias, aunque haya deudas o impuestos",
  "deudas, embargos, tarjetas, préstamos y contratos con empresas o particulares, salvo que se rijan por la ley de otro país",
];

export const listaQueSi = (): string => ASUNTOS_QUE_SI.join("; ");
