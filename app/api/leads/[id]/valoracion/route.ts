import { NextResponse } from "next/server";
import { reportIncident } from "@/lib/incidents";
import { guardarValoracionDespacho, parseValoracionDespacho } from "@/lib/valoracionDespacho";

export const dynamic = "force-dynamic";

// Columna «Según el despacho»: guarda Sí, No o N/A y la nota opcional. Solo para usuarios con sesión (ver middleware).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const leadId = Number(id);
  if (!Number.isInteger(leadId) || leadId <= 0) {
    return NextResponse.json({ error: "ID no válido" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const valoracion = parseValoracionDespacho(body);
  if ("error" in valoracion) {
    return NextResponse.json({ error: valoracion.error }, { status: 400 });
  }

  try {
    if (!(await guardarValoracionDespacho(leadId, valoracion))) {
      return NextResponse.json({ error: "Lead no encontrado" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, acepta: valoracion.acepta, nota: valoracion.nota });
  } catch (error) {
    reportIncident("api/leads/valoracion", error);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
}
