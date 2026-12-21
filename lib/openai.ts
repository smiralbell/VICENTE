import { requireEnv } from "./env";
import { reportIncident } from "./incidents";
import { recordUsage } from "./usage";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};

export type ToolDefinition = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

// Esperas antes de cada reintento, en milisegundos (cortas: puede haber alguien al teléfono o en el chat).
export const esperas = { ms: [500, 1500] };
// La búsqueda en la base de conocimiento se usa en plena llamada: un solo reintento, para no dejar un silencio largo.
const REINTENTOS_EMBEDDING = 1;
// Si piden esperar más que esto, no se reintenta.
const ESPERA_MAX_MS = 3000;
// Tiempo máximo con cada proveedor, reintentos incluidos, en milisegundos. Corto en la base de conocimiento: hay alguien al teléfono.
export const limites = { chat: 30_000, embedding: 5_000 };
const esPasajero = (status: number) => status === 408 || status === 429 || status >= 500;
// Fallos del servicio o de la cuenta, no de la petición: merece la pena probar con el respaldo.
const mereceRespaldo = (status: number | null) => status === null || [401, 402, 403].includes(status) || esPasajero(status);
// Sin saldo o con el límite de gasto alcanzado: reintentar no sirve, hay que revisar la cuenta.
const SIN_SALDO = /insufficient_quota|credit_balance_exhausted|(spend|usage)_limit_exceeded|openrouter_\w+_(budget|limit)/;

type CuerpoError = {
  code?: string | number | null;
  type?: string | null;
  param?: string | null;
  metadata?: { error_type?: string; limit_source?: string };
};
type ConError = { error?: CuerpoError; choices?: { error?: CuerpoError }[] };

type Proveedor = {
  nombre: string;
  base: string;
  clave: string;
  // Adapta el cuerpo de la petición a lo que pide cada proveedor.
  cuerpo: (body: CuerpoPeticion) => Record<string, unknown>;
};
type CuerpoPeticion = { model: string } & Record<string, unknown>;

class FalloDeIa extends Error {
  // Código HTTP, o null si ni siquiera hubo respuesta.
  readonly status: number | null;
  constructor(message: string, status: number | null, options?: ErrorOptions) {
    super(message, options);
    this.status = status;
  }
}

const openai = (): Proveedor => ({
  nombre: "OpenAI",
  base: "https://api.openai.com/v1",
  clave: requireEnv("OPENAI_API_KEY"),
  cuerpo: (body) => body,
});

// Respaldo opcional: los mismos modelos de OpenAI a través de OpenRouter. Sin OPENROUTER_API_KEY no se usa.
// zdr y data_collection: solo servidores que no guardan las conversaciones ni entrenan con ellas (son datos de clientes del despacho).
function openRouter(): Proveedor | null {
  const clave = process.env.OPENROUTER_API_KEY;
  if (!clave) return null;
  return {
    nombre: "OpenRouter",
    base: "https://openrouter.ai/api/v1",
    clave,
    cuerpo: (body) => ({ ...body, model: `openai/${body.model}`, provider: { zdr: true, data_collection: "deny" } }),
  };
}

// Solo los códigos del error: el mensaje puede repetir parte de la clave o de lo que escribió el cliente.
function detalleDelError(status: number, error?: CuerpoError): string {
  const codigos = [error?.code, error?.type, error?.param, error?.metadata?.error_type, error?.metadata?.limit_source];
  return codigos.filter((codigo, i) => codigo && codigo !== status && codigos.indexOf(codigo) === i).join(", ");
}

// Cuánto esperar antes del siguiente intento, o null si no se debe reintentar.
function esperaAntesDeReintentar(intento: number, reintentos: number, res?: Response): number | null {
  const base = esperas.ms[intento];
  if (intento >= reintentos || base === undefined || res?.headers.get("x-should-retry") === "false") return null;
  const pedida = Number(res?.headers.get("retry-after")) * 1000 || 0;
  return pedida > ESPERA_MAX_MS ? null : Math.max(base, pedida);
}

const dormir = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function pedirA<T>(proveedor: Proveedor, path: string, body: CuerpoPeticion, reintentos: number, limite: number): Promise<T> {
  const { nombre, base, clave, cuerpo } = proveedor;
  const peticion = {
    method: "POST",
    headers: {
      Authorization: `Bearer ${clave}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cuerpo(body)),
    signal: AbortSignal.timeout(limite),
  };

  for (let intento = 0; ; intento++) {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, peticion);
    } catch (error) {
      const espera = peticion.signal.aborted ? null : esperaAntesDeReintentar(intento, reintentos);
      if (espera === null) throw new FalloDeIa(`${nombre} ${path} no respondió (${String(error)})`, null, { cause: error });
      await dormir(espera);
      continue;
    }
    const data = (await res.json().catch(() => null)) as (T & ConError) | null;
    // OpenRouter puede responder 200 con el error dentro si el modelo falla a mitad.
    const error = data?.error ?? data?.choices?.[0]?.error;
    if (res.ok && data && !error) return data;

    const status = res.ok ? Number(error?.code) || 502 : res.status;
    const detalle = detalleDelError(status, error);
    const sinSaldo = status === 402 || SIN_SALDO.test(detalle);
    const espera = esPasajero(status) && !sinSaldo ? esperaAntesDeReintentar(intento, reintentos, res) : null;
    if (espera === null) {
      const causa = sinSaldo ? `. Revisar el saldo o límite de gasto de la cuenta de ${nombre}` : status === 401 ? `. Revisar la clave de ${nombre}` : "";
      throw new FalloDeIa(`${nombre} ${path} respondió ${status}${detalle ? ` (${detalle})` : ""}${causa}`, status);
    }
    await dormir(espera);
  }
}

// La avería de OpenAI se avisa como mucho una vez por hora mientras contesta el respaldo.
const AVISO_RESPALDO_MS = 60 * 60 * 1000;
export const avisoRespaldo = { ultimo: 0 };

function avisarRespaldo(fallo: FalloDeIa): void {
  if (Date.now() - avisoRespaldo.ultimo < AVISO_RESPALDO_MS) return;
  avisoRespaldo.ultimo = Date.now();
  // Sin await: la respuesta al cliente no espera al CRM (reportIncident nunca lanza).
  void reportIncident("openai", new Error(`${fallo.message}. Está contestando el respaldo (OpenRouter)`));
}

// Con respaldo no se reintenta en OpenAI: es más rápido pasar directamente a OpenRouter.
async function pedirIa<T>(path: string, body: CuerpoPeticion, limite: number, reintentos = esperas.ms.length): Promise<T> {
  const respaldo = openRouter();
  if (!respaldo) return pedirA<T>(openai(), path, body, reintentos, limite);
  try {
    return await pedirA<T>(openai(), path, body, 0, limite);
  } catch (fallo) {
    if (!(fallo instanceof FalloDeIa) || !mereceRespaldo(fallo.status)) throw fallo;
    try {
      const data = await pedirA<T>(respaldo, path, body, reintentos, limite);
      avisarRespaldo(fallo);
      return data;
    } catch (falloRespaldo) {
      throw new Error(`${fallo.message}. El respaldo tampoco contestó: ${falloRespaldo instanceof Error ? falloRespaldo.message : falloRespaldo}`);
    }
  }
}

export async function chatCompletion(
  model: string,
  messages: ChatMessage[],
  tools?: ToolDefinition[]
): Promise<ChatMessage> {
  const data = await pedirIa<{
    choices: { message: ChatMessage }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  }>("/chat/completions", {
    model,
    messages,
    ...(tools && tools.length ? { tools, tool_choice: "auto" } : {}),
    // Los modelos "luna" no admiten herramientas con razonamiento activo.
    ...(/luna/.test(model) ? { reasoning_effort: "none" } : {}),
  }, limites.chat);
  await recordUsage(model, data.usage?.prompt_tokens ?? 0, data.usage?.completion_tokens ?? 0);
  // Solo los campos comunes: el mensaje vuelve en la siguiente petición y OpenRouter añade otros que OpenAI puede rechazar.
  const { role, content, tool_calls } = data.choices[0].message;
  return {
    role,
    content,
    ...(tool_calls?.length ? { tool_calls: tool_calls.map((t) => ({ id: t.id, type: t.type, function: t.function })) } : {}),
  };
}

export async function createEmbedding(input: string, model: string): Promise<number[]> {
  const data = await pedirIa<{ data: { embedding: number[] }[]; usage?: { prompt_tokens?: number } }>("/embeddings", {
    model,
    input,
  }, limites.embedding, REINTENTOS_EMBEDDING);
  await recordUsage(model, data.usage?.prompt_tokens ?? 0, 0);
  return data.data[0].embedding;
}
