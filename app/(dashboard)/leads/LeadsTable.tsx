"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useCallback, useState } from "react";
import type { LeadSortField } from "@/lib/db";
import type { LeadWithNavigation } from "@/lib/leadNavigation";
import { getLeadNavigationPath } from "@/lib/leadNavigation";
import { getLeadEstado, getOriginPill, hasAppointment, type LeadFilters } from "@/lib/leadFilters";
import GestionSelect from "./GestionSelect";
import ValoracionDespachoSelect from "./ValoracionDespachoSelect";
import InfoTip from "@/components/InfoTip";
import { formatMadrid } from "@/lib/dateFormat";
import { AYUDA_COLUMNAS, pillIa } from "@/lib/valoracionUi";

function parseDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const raw = String(value).trim();
  if (!raw) return null;

  const direct = new Date(raw);
  if (!Number.isNaN(direct.getTime())) return direct;

  const match = raw.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]) - 1;
  const year = Number(match[3]);
  const hours = Number(match[4] ?? "0");
  const minutes = Number(match[5] ?? "0");
  const seconds = Number(match[6] ?? "0");

  const parsed = new Date(year, month, day, hours, minutes, seconds);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function formatDate(d: Date | string | null | undefined) {
  const date = parseDate(d);
  return formatMadrid(date);
}

// width: ancho fijo de la columna (la tabla es table-fixed). info: ayuda del icono (i).
const COLUMNS: { key: LeadSortField | null; label: string; width?: string; info?: string }[] = [
  { key: "name", label: "Nombre" },
  { key: null, label: "Teléfono" },
  { key: null, label: "Caso", width: "w-[220px] lg:w-[260px]", info: AYUDA_COLUMNAS.caso },
  { key: null, label: "Según la IA", width: "w-[96px]", info: AYUDA_COLUMNAS.ia },
  { key: null, label: "Según el despacho", width: "w-[150px]", info: AYUDA_COLUMNAS.despacho },
  { key: null, label: "Origen" },
  { key: null, label: "Estado" },
  { key: null, label: "Gestión" },
  { key: null, label: "Horario reunión" },
  { key: null, label: "Modalidad" },
  { key: "created_at", label: "Creado" },
];

// Celda «Caso»: la frase de la IA y, debajo, el tipo de derecho.
function CasoCell({ lead }: { lead: LeadWithNavigation }) {
  if (!lead.caso_resumen) return <span className="text-paper-muted">—</span>;
  return (
    <div className="min-w-0" title={lead.caso_resumen}>
      <p className="line-clamp-2 text-paper-ink">{lead.caso_resumen}</p>
      {lead.caso_area && <p className="mt-0.5 truncate text-[11px] text-paper-muted">{lead.caso_area}</p>}
    </div>
  );
}

// Celda «Según la IA»: Sí / No, con el motivo al pasar el ratón.
function IaPill({ lead }: { lead: LeadWithNavigation }) {
  const pill = pillIa(lead.ia_acepta);
  return (
    <span
      title={lead.ia_motivo ?? undefined}
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${pill.className}`}
    >
      {pill.label}
    </span>
  );
}

function horarioOf(lead: LeadWithNavigation) {
  return lead.cita_inicio ? formatMadrid(lead.cita_inicio) : formatDate(lead.fecha);
}

function getModalidadPill(modalidad: string | null) {
  if (!modalidad) {
    return { label: "—", className: "bg-paper-border text-paper-muted" };
  }

  const normalized = modalidad.trim().toLowerCase();
  if (normalized === "videoconferencia") {
    return {
      label: "Videoconferencia",
      className: "bg-sky-100 text-sky-800 border border-sky-200",
    };
  }
  if (normalized === "presencial") {
    return {
      label: "Presencial",
      className: "bg-violet-100 text-violet-800 border border-violet-200",
    };
  }

  return {
    label: modalidad,
    className: "bg-paper-border text-paper-muted",
  };
}

function buildSortUrl(
  field: LeadSortField,
  currentSort: string,
  currentOrder: string,
  search: string,
  page: number,
  filters: LeadFilters
): string {
  const params = new URLSearchParams();
  params.set("sort", field);
  const nextOrder =
    currentSort === field && currentOrder === "desc" ? "asc" : "desc";
  params.set("order", nextOrder);
  params.set("page", String(page));
  if (search) params.set("q", search);
  if (filters.origen) params.set("origen", filters.origen);
  if (filters.estado) params.set("estado", filters.estado);
  if (filters.gestion) params.set("gestion", filters.gestion);
  if (filters.from) params.set("desde", filters.from);
  if (filters.to) params.set("hasta", filters.to);
  return `/leads?${params.toString()}`;
}

type Props = {
  leads: LeadWithNavigation[];
  sortField: string;
  order: string;
  search: string;
  page: number;
  filters: LeadFilters;
};

export default function LeadsTable({
  leads,
  sortField,
  order,
  search,
  page,
  filters,
}: Props) {
  const router = useRouter();
  const [tooltip, setTooltip] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);

  const showSummaryTooltip = useCallback(
    (e: React.MouseEvent<HTMLTableCellElement>, summary: string | null) => {
      if (!summary || summary === "—") return;
      const rect = e.currentTarget.getBoundingClientRect();
      setTooltip({
        text: summary,
        x: rect.left + rect.width / 2,
        y: rect.top,
      });
    },
    []
  );
  const hideSummaryTooltip = useCallback(() => setTooltip(null), []);

  const handleRowClick = (lead: LeadWithNavigation) => {
    router.push(getLeadNavigationPath(lead));
  };

  if (leads.length === 0) {
    return (
      <div className="py-20 text-center">
        <p className="text-sm text-paper-muted">
          No hay leads que coincidan con la búsqueda.
        </p>
        <p className="mt-1 text-xs text-paper-muted">
          Pruebe otros términos o borre el filtro.
        </p>
      </div>
    );
  }

  const currentSort = (["name", "email", "source", "created_at"] as const).includes(
    sortField as LeadSortField
  )
  ? sortField
  : "created_at";

  return (
    <>
      {/* Vista móvil: cards */}
      <div className="space-y-3 md:hidden">
        {leads.map((lead) => (
          <div key={lead.id} className="overflow-hidden rounded-xl border border-paper-border bg-paper-card shadow-sm">
          <button
            type="button"
            onClick={() => handleRowClick(lead)}
            className="w-full p-4 text-left transition-colors hover:bg-brand-subtle/50 active:bg-brand-subtle focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-paper-ink">{lead.name}</p>
                {lead.email && (
                  <p className="mt-1 truncate text-sm text-paper-inkLight">{lead.email}</p>
                )}
                {lead.phone && (
                  <p className="text-sm text-paper-muted">{lead.phone}</p>
                )}
              </div>
              <div className="shrink-0">
                {(() => {
                  const pill = getLeadEstado(lead);
                  return (
                    <span
                      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${pill.className}`}
                    >
                      {pill.label}
                    </span>
                  );
                })()}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-paper-muted">
              {(() => {
                const origin = getOriginPill(lead.source);
                return (
                  <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${origin.className}`}>
                    {origin.label}
                  </span>
                );
              })()}
              <span>Reunión: {horarioOf(lead)}</span>
              {(() => {
                const pill = getModalidadPill(lead.modalidad);
                return (
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${pill.className}`}
                  >
                    {pill.label}
                  </span>
                );
              })()}
              <span>{formatDate(lead.created_at)}</span>
            </div>
            {lead.caso_resumen ? (
              <div className="mt-3 text-sm">
                <CasoCell lead={lead} />
              </div>
            ) : (
              lead.summary && <p className="mt-2 line-clamp-2 text-sm text-paper-muted">{lead.summary}</p>
            )}
          </button>
          <div className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-paper-border px-4 py-3 text-xs text-paper-muted">
            <div className="flex items-center gap-1.5">
              <span>Según la IA</span>
              <InfoTip text={AYUDA_COLUMNAS.ia} label="Ayuda: Según la IA" />
              <IaPill lead={lead} />
            </div>
            <div className="flex min-w-0 items-start gap-1.5">
              <span className="pt-1.5">Según el despacho</span>
              <span className="pt-1.5"><InfoTip text={AYUDA_COLUMNAS.despacho} label="Ayuda: Según el despacho" /></span>
              <ValoracionDespachoSelect leadId={lead.id} acepta={lead.despacho_acepta} nota={lead.despacho_nota} compact />
            </div>
          </div>
          </div>
        ))}
      </div>

      {/* Vista escritorio: tabla */}
      <div className="overflow-x-auto max-md:hidden">
      <table className="w-full min-w-[1180px] table-fixed" role="grid">
        <thead>
          <tr className="border-b border-paper-border">
            {COLUMNS.map(({ key, label, width, info }, i) => (
              <th
                key={key ?? i}
                className={`${width ?? ""} py-2.5 text-left text-[11px] font-medium tracking-wide text-paper-muted lg:py-3 lg:text-xs ${
                  label === "Resumen"
                    ? "max-w-[160px] px-2 lg:max-w-[200px] lg:px-3"
                    : "px-2 lg:px-3"
                } ${i === COLUMNS.length - 1 ? "pl-2 lg:pl-3" : ""}`}
              >
                {key ? (
                  <Link
                    href={buildSortUrl(
                      key,
                      currentSort,
                      order,
                      search,
                      page,
                      filters
                    )}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 hover:text-brand focus:outline-none focus:ring-2 focus:ring-brand focus:ring-inset focus:ring-offset-1 rounded"
                  >
                    {label}
                    {currentSort === key && (
                      <span className="text-brand" aria-hidden>
                        {order === "desc" ? "↓" : "↑"}
                      </span>
                    )}
                  </Link>
                ) : info ? (
                  <span className="inline-flex items-center gap-1.5">
                    {label}
                    <InfoTip text={info} label={`Ayuda: ${label}`} />
                  </span>
                ) : (
                  label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => (
            <tr
              key={lead.id}
              onClick={() => handleRowClick(lead)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleRowClick(lead);
                }
              }}
              className="cursor-pointer border-b border-paper-border transition-colors hover:bg-brand-subtle/50 focus:outline-none focus:ring-2 focus:ring-brand focus:ring-inset"
            >
              <td className="truncate py-2.5 px-2 text-xs font-medium text-paper-ink lg:py-3 lg:px-3 lg:text-sm">
                {lead.name}
              </td>
              <td className="truncate py-2.5 px-2 text-xs text-paper-inkLight lg:py-3 lg:px-3 lg:text-sm">
                {lead.phone ?? "—"}
              </td>
              <td className="py-2.5 px-2 text-xs lg:py-3 lg:px-3 lg:text-sm">
                <CasoCell lead={lead} />
              </td>
              <td className="py-2.5 px-2 lg:py-3 lg:px-3">
                <IaPill lead={lead} />
              </td>
              <td className="min-w-0 py-2.5 px-2 text-xs lg:py-3 lg:px-3 lg:text-sm">
                <ValoracionDespachoSelect leadId={lead.id} acepta={lead.despacho_acepta} nota={lead.despacho_nota} compact />
              </td>
              <td className="py-2.5 px-2 lg:py-3 lg:px-3">
                {(() => {
                  const origin = getOriginPill(lead.source);
                  return (
                    <span className={`inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[11px] font-medium lg:px-2.5 lg:py-1 lg:text-xs ${origin.className}`}>
                      {origin.label}
                    </span>
                  );
                })()}
              </td>
              <td className="py-2.5 px-2 text-xs text-paper-muted lg:py-3 lg:px-3 lg:text-sm">
                {(() => {
                  const pill = getLeadEstado(lead);
                  return (
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${pill.className}`}
                    >
                      {pill.label}
                    </span>
                  );
                })()}
              </td>
              <td className="min-w-0 overflow-hidden py-2.5 px-2 text-xs lg:py-3 lg:px-3 lg:text-sm">
                <GestionSelect leadId={lead.id} value={lead.gestion_estado} hasAppointment={hasAppointment(lead)} compact />
              </td>
              <td className="whitespace-nowrap py-2.5 px-2 text-[11px] text-paper-muted lg:py-3 lg:px-3 lg:text-xs">
                {horarioOf(lead)}
              </td>
              <td className="py-2.5 px-2 text-xs text-paper-muted lg:py-3 lg:px-3 lg:text-sm">
                {(() => {
                  const pill = getModalidadPill(lead.modalidad);
                  return (
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${pill.className}`}
                    >
                      {pill.label}
                    </span>
                  );
                })()}
              </td>
              <td className="whitespace-nowrap py-2.5 px-2 text-[11px] text-paper-muted lg:py-3 lg:px-3 lg:text-xs">
                {formatDate(lead.created_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {tooltip &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed z-[100] max-w-sm -translate-x-1/2 -translate-y-full rounded-lg border border-paper-border bg-white px-3 py-2.5 text-sm text-paper-ink shadow-lg"
            style={{
              left: tooltip.x,
              top: tooltip.y - 8,
            }}
            role="tooltip"
          >
            <p className="whitespace-pre-wrap break-words">{tooltip.text}</p>
          </div>,
          document.body
        )}
      </div>
    </>
  );
}
