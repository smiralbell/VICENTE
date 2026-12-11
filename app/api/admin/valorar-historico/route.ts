import { NextResponse } from "next/server";
import { reportIncident } from "@/lib/incidents";
import { valorarPendientes } from "@/lib/valoracion";
import { checkCronSecret } from "@/lib/webhookAuth";

export const dynamic = "force-dynamic";

const LIMITE_POR_DEFECTO = 50;

// Rellena «Caso» y «Según la IA» de los leads que aún no tienen valoración (el histórico), por tandas.
// Se lanza a mano desde el servidor con Authorization: Bearer <CRON_SECRET>; se repite hasta que procesados sea 0.
// La respuesta solo trae cifras: ningún dato de clientes sale del servidor.
export async function POST(request: Request) {
  const unauthorized = checkCronSecret(request);
  if (unauthorized) return unauthorized;

  const raw = new URL(request.url).searchParams.get("limite");
  const limite = raw === null ? LIMITE_POR_DEFECTO : Number(raw);
  if (!Number.isInteger(limite) || limite <= 0) {
    return NextResponse.json({ error: "limite debe ser un entero positivo" }, { status: 400 });
  }

  try {
    const resultado = await valorarPendientes(limite);
    return NextResponse.json({ ok: true, ...resultado });
  } catch (error) {
    reportIncident("api/admin/valorar-historico", error);
    return NextResponse.json({ error: "No se pudo valorar el histórico" }, { status: 500 });
  }
}
