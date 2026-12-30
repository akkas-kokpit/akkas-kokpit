"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, History, Loader2, Paperclip, Search } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  fetchMyPastVisits,
  formatClock,
  formatDayLabel,
  MEETING_TYPE_LABELS,
  SERVICE_LABELS,
  VISITS_CHANGED_EVENT,
  type PastVisit,
  type SalesVisit,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

import { VisitDetail } from "./visit-detail";

const dateFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function dateLabel(date: string): string {
  return dateFormatter.format(new Date(`${date}T12:00:00Z`));
}

/** İlk üç hizmet, fazlası "+N" */
function serviceText(visit: SalesVisit): { short: string; full: string } {
  const labels = visit.services.map((item) =>
    item === "DIGER" && visit.otherService?.trim()
      ? `Diğer: ${visit.otherService.trim()}`
      : SERVICE_LABELS[item],
  );
  if (labels.length === 0) return { short: "—", full: "Hizmet seçilmedi" };
  return {
    short:
      labels.length > 3
        ? `${labels.slice(0, 3).join(" · ")} · +${labels.length - 3}`
        : labels.join(" · "),
    full: labels.join(", "),
  };
}

function StatusBadge({ visit }: { visit: PastVisit }) {
  const isSent = visit.dayStatus === "SUBMITTED";
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        isSent
          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
          : "bg-warning/10 text-warning",
      )}
    >
      {isSent ? "Gönderildi" : "Gönderilmedi"}
    </span>
  );
}

interface PastVisitsProps {
  /** Sayfanın üstünde açık olan gün; listede tekrar gösterilmez */
  openDate: string;
  /** Görüşmenin gününü sayfada açar (düzenleme, dosya ekleme, gönderme orada) */
  onOpenDay: (date: string) => void;
}

/** Önceki görüşmelerim: tarih seçmeden, en yeni üstte. Satıra basınca ayrıntı açılır. */
export function PastVisits({ openDate, onOpenDay }: PastVisitsProps) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [visits, setVisits] = useState<PastVisit[] | null>(null);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PastVisit | null>(null);
  /** Yalnızca en son isteğin cevabı ekrana yazılır */
  const requestRef = useRef(0);

  // Her harfte istek gitmesin
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const load = useCallback(
    async (offset: number) => {
      const requestId = ++requestRef.current;
      setIsLoading(true);
      try {
        const result = await fetchMyPastVisits({
          query,
          excludeDate: openDate,
          offset,
        });
        if (requestId !== requestRef.current) return;
        setVisits((current) =>
          offset === 0 ? result.visits : [...(current ?? []), ...result.visits],
        );
        setTotal(result.total);
        setError(null);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setError(
          err instanceof Error ? err.message : "Önceki görüşmeler yüklenemedi.",
        );
      } finally {
        if (requestId === requestRef.current) setIsLoading(false);
      }
    },
    [query, openDate],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(0);
    const reload = () => void load(0);
    window.addEventListener(VISITS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(VISITS_CHANGED_EVENT, reload);
  }, [load]);

  const rows = visits ?? [];
  const emptyMessage = query
    ? "Aramana uyan görüşme yok."
    : "Daha önce girilmiş görüşmen yok.";

  return (
    <section
      aria-labelledby="past-visits-heading"
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3 lg:min-h-[180px] lg:flex-1"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h2
          id="past-visits-heading"
          className="flex items-center gap-2 text-sm font-semibold"
        >
          <History className="size-4 text-muted-foreground" aria-hidden />
          Önceki görüşmelerim
        </h2>
        {visits && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {total} görüşme
          </span>
        )}
        {isLoading && visits && (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label="Yükleniyor" />
        )}
        <div className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-popover px-2.5 focus-within:border-ring sm:ml-auto sm:w-72 lg:h-8">
          <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
          <label htmlFor="past-visit-search" className="sr-only">
            Önceki görüşmelerde ara
          </label>
          <input
            id="past-visit-search"
            type="search"
            autoComplete="off"
            maxLength={200}
            placeholder="Firma, kişi, not veya adres ara"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle sm:text-[13px]"
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-warning">
          {error}
          <Button
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={() => void load(0)}
          >
            Tekrar dene
          </Button>
        </p>
      )}

      {visits === null ? (
        !error && (
          <p role="status" className="py-6 text-center text-sm text-muted-foreground">
            Önceki görüşmeler yükleniyor…
          </p>
        )
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {emptyMessage}
        </p>
      ) : (
        <div
          className={cn(
            "min-w-0 overflow-x-auto rounded-lg border border-border transition-opacity lg:relative lg:min-h-0 lg:overflow-y-auto",
            isLoading && "opacity-60",
          )}
        >
          {/* Telefon: sıkı liste */}
          <ul className="divide-y divide-border md:hidden">
            {rows.map((visit) => (
              <li key={visit.id}>
                <button
                  type="button"
                  onClick={() => setSelected(visit)}
                  className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-secondary/40"
                >
                  <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
                    <span className="truncate">{visit.firmName}</span>
                    <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                      {dateLabel(visit.date)}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                    <span className="min-w-0 flex-1 truncate">
                      {visit.contactName} · {serviceText(visit).short}
                    </span>
                    {visit.dayStatus === "DRAFT" && <StatusBadge visit={visit} />}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {/* Bilgisayar: Müşteri Ziyaret Raporları'ndaki gibi sıkı tablo */}
          <table className="hidden w-full min-w-[820px] table-fixed text-[13px] md:table">
            <thead className="sticky top-0 z-10 bg-secondary text-left text-xs text-muted-foreground">
              <tr className="[&>th]:px-3 [&>th]:py-1.5 [&>th]:font-medium">
                <th scope="col" className="w-[12%]">Tarih</th>
                <th scope="col" className="w-[21%]">Firma</th>
                <th scope="col" className="w-[13%]">Görüşülen</th>
                <th scope="col" className="w-[8%]">Tür</th>
                <th scope="col" className="w-[16%]">Hizmetler</th>
                <th scope="col">Notlar</th>
                <th scope="col" className="w-[10%]">Durum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((visit) => {
                const services = serviceText(visit);
                const fileCount = visit.attachments?.length ?? 0;
                return (
                  <tr
                    key={visit.id}
                    onClick={() => setSelected(visit)}
                    className="cursor-pointer transition-colors hover:bg-secondary/40 [&>td]:px-3 [&>td]:py-1.5"
                  >
                    <td className="whitespace-nowrap text-muted-foreground tabular-nums">
                      {dateLabel(visit.date)}{" "}
                      <span className="text-xs text-subtle">
                        {formatClock(visit.visitedAt)}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        title={visit.firmName}
                        onClick={(event) => {
                          // Satırın tıklamasıyla iki kez çalışmasın
                          event.stopPropagation();
                          setSelected(visit);
                        }}
                        className="flex w-full min-w-0 items-center gap-1.5 rounded text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <span className="truncate">{visit.firmName}</span>
                        {fileCount > 0 && (
                          <span
                            className="inline-flex shrink-0 items-center gap-0.5 text-xs font-normal text-subtle"
                            title={`${fileCount} dosya`}
                          >
                            <Paperclip className="size-3" aria-hidden />
                            {fileCount}
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="truncate" title={visit.contactName}>
                      {visit.contactName}
                    </td>
                    <td className="truncate text-xs text-muted-foreground">
                      {visit.meetingType ? MEETING_TYPE_LABELS[visit.meetingType] : "—"}
                    </td>
                    <td className="truncate text-xs" title={services.full}>
                      {services.short}
                    </td>
                    <td
                      className="truncate text-xs text-muted-foreground"
                      title={visit.notes ?? undefined}
                    >
                      {visit.notes || "—"}
                    </td>
                    <td>
                      <StatusBadge visit={visit} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {rows.length < total && (
            <div className="flex justify-center border-t border-border p-2">
              <Button
                variant="ghost"
                className="h-8 px-3 text-xs"
                disabled={isLoading}
                onClick={() => void load(rows.length)}
              >
                {isLoading ? "Yükleniyor…" : `Daha fazla göster (${total - rows.length})`}
              </Button>
            </div>
          )}
        </div>
      )}

      {selected && (
        <SidePanel
          label={`${selected.firmName} görüşmesi`}
          showClose={false}
          onClose={() => setSelected(null)}
        >
          <div className="person-card-scale">
            <VisitDetail
              visit={selected}
              showFirmHistory={false}
              onClose={() => setSelected(null)}
              actions={
                <Button
                  variant="outline"
                  className="h-9 w-fit gap-2"
                  onClick={() => {
                    setSelected(null);
                    onOpenDay(selected.date);
                  }}
                >
                  <CalendarDays className="size-4" aria-hidden />
                  {selected.dayStatus === "DRAFT"
                    ? "Bu günü aç (düzenle, gönder)"
                    : `${formatDayLabel(selected.date)} gününü aç`}
                </Button>
              }
            />
          </div>
        </SidePanel>
      )}
    </section>
  );
}
