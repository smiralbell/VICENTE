"use client";

import { useCallback, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Props = {
  // Texto de ayuda que se enseña al pasar el ratón o al enfocar con el teclado.
  text: string;
  // Para lectores de pantalla: de qué es la ayuda (p. ej. «Ayuda: Caso»).
  label: string;
};

// Icono (i) con una ayuda corta. La ayuda se dibuja en el body (portal) para que no la recorte la tabla.
export default function InfoTip({ text, label }: Props) {
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const show = useCallback(() => {
    const rect = ref.current?.getBoundingClientRect();
    if (rect) setPos({ x: rect.left + rect.width / 2, y: rect.bottom });
  }, []);
  const hide = useCallback(() => setPos(null), []);

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-describedby={pos ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onKeyDown={(e) => e.key === "Escape" && hide()}
        // En la tabla, la fila entera es un enlace: la ayuda no debe abrir el lead.
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (pos) hide();
          else show();
        }}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-paper-muted/60 font-serif text-[10px] italic leading-none text-paper-muted transition-colors hover:border-brand hover:text-brand focus:outline-none focus:ring-2 focus:ring-brand/40"
      >
        i
      </button>
      {pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-[150] w-64 -translate-x-1/2 rounded-lg border border-paper-border bg-paper-card px-3 py-2.5 text-xs font-normal normal-case leading-relaxed tracking-normal text-paper-inkLight shadow-lg"
            style={{ left: pos.x, top: pos.y + 8 }}
          >
            {text}
          </div>,
          document.body
        )}
    </>
  );
}
