"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Dropdown from "@/components/Dropdown";
import { claveDespacho, NOTA_MAX, OPCIONES_DESPACHO } from "@/lib/valoracionUi";

type Props = {
  leadId: number;
  acepta: boolean | null;
  nota: string | null;
  compact?: boolean;
};

type Clave = "na" | "si" | "no";

// Columna «Según el despacho»: N/A, Sí o No, y una nota opcional. Se guarda al momento.
export default function ValoracionDespachoSelect({ leadId, acepta, nota, compact = false }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [clave, setClave] = useState<Clave>(claveDespacho(acepta));
  const [notaGuardada, setNotaGuardada] = useState(nota ?? "");
  const [borrador, setBorrador] = useState(nota ?? "");
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(siguiente: Clave, textoNota: string): Promise<boolean> {
    setError(null);
    const res = await fetch(`/api/leads/${leadId}/valoracion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acepta: siguiente, nota: textoNota }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "No se pudo guardar");
      return false;
    }
    startTransition(() => router.refresh());
    return true;
  }

  async function cambiar(siguiente: string) {
    const previa = clave;
    const nueva = siguiente as Clave;
    setClave(nueva);
    // Volver a N/A borra la nota (así lo guarda el servidor).
    const textoNota = nueva === "na" ? "" : notaGuardada;
    if (await guardar(nueva, textoNota)) {
      setNotaGuardada(textoNota);
      setBorrador(textoNota);
      if (nueva === "na") setEditando(false);
    } else {
      setClave(previa);
    }
  }

  async function guardarNota() {
    if (await guardar(clave, borrador.trim())) {
      setNotaGuardada(borrador.trim());
      setEditando(false);
    }
  }

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-1" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="flex min-w-0 items-center gap-1.5">
        <Dropdown
          label="Según el despacho"
          value={clave}
          disabled={isPending}
          onChange={cambiar}
          compact={compact}
          options={OPCIONES_DESPACHO}
        />
        {clave !== "na" && !editando && (
          <button
            type="button"
            onClick={() => setEditando(true)}
            title={notaGuardada || "Añadir una nota"}
            aria-label={notaGuardada ? "Editar la nota del despacho" : "Añadir una nota del despacho"}
            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] underline-offset-2 transition-colors hover:text-brand hover:underline focus:outline-none focus:ring-2 focus:ring-brand/30 ${
              notaGuardada ? "text-paper-inkLight" : "text-paper-muted"
            }`}
          >
            {notaGuardada ? "Nota" : "+ Nota"}
          </button>
        )}
      </div>
      {editando && (
        <div className="flex flex-col gap-1">
          <textarea
            value={borrador}
            onChange={(e) => setBorrador(e.target.value)}
            maxLength={NOTA_MAX}
            rows={2}
            autoFocus
            aria-label="Nota del despacho"
            placeholder="Nota opcional"
            className="w-full resize-y rounded-lg border border-paper-border bg-paper-card px-2 py-1 text-xs text-paper-ink focus:border-brand/40 focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={guardarNota}
              disabled={isPending}
              className="rounded-md bg-brand px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
            >
              Guardar
            </button>
            <button
              type="button"
              onClick={() => {
                setBorrador(notaGuardada);
                setEditando(false);
              }}
              className="text-[11px] text-paper-muted hover:text-paper-ink"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-[11px] text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
