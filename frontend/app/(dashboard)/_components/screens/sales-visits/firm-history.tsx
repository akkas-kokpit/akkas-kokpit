"use client";

import { useEffect, useState } from "react";

import {
  fetchFirmHistory,
  formatClock,
  formatShortDate,
  personName,
  type SalesVisit,
} from "@/lib/sales-visits";

import { ServiceChips } from "./service-chips";

interface FirmHistoryProps {
  firmName: string;
  /** Panelde zaten açık olan ziyaret; listede tekrar gösterilmez */
  currentId: number;
}

/** Yönetici: aynı firmaya daha önce (ve sonra) yapılmış ziyaretler */
export function FirmHistory({ firmName, currentId }: FirmHistoryProps) {
  const [visits, setVisits] = useState<SalesVisit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;

    fetchFirmHistory(firmName)
      .then((result) => {
        if (isActive) setVisits(result);
      })
      .catch((err) => {
        if (isActive) {
          setError(
            err instanceof Error ? err.message : "Firma geçmişi yüklenemedi.",
          );
        }
      });

    return () => {
      isActive = false;
    };
  }, [firmName]);

  const others = visits?.filter((visit) => visit.id !== currentId) ?? [];

  return (
    <section className="flex flex-col gap-3 border-t border-secondary pt-4">
      <h3 className="text-xs font-semibold text-subtle">
        Firma geçmişi
        {visits && ` · toplam ${visits.length} ziyaret`}
      </h3>

      {error ? (
        <p className="text-sm text-warning">{error}</p>
      ) : visits === null ? (
        <p className="text-sm text-muted-foreground">Yükleniyor...</p>
      ) : others.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Bu firmaya başka ziyaret yapılmamış.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {others.map((visit) => (
            <li
              key={visit.id}
              className="flex flex-col gap-2 rounded-lg border border-border bg-background px-3.5 py-3"
            >
              <p className="text-xs text-subtle">
                <span className="font-mono">
                  {formatShortDate(visit.date)}.{visit.date.slice(0, 4)}
                </span>{" "}
                · {formatClock(visit.visitedAt)} · {personName(visit.rep)} ·{" "}
                {visit.contactName}
              </p>
              {visit.notes && (
                <p className="text-sm leading-relaxed whitespace-pre-line">
                  {visit.notes}
                </p>
              )}
              {visit.potentialJobs && (
                <p className="text-[13px] text-muted-foreground">
                  <span className="font-medium text-foreground">
                    Çıkabilecek işler:
                  </span>{" "}
                  {visit.potentialJobs}
                </p>
              )}
              <ServiceChips services={visit.services} size="sm" />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}