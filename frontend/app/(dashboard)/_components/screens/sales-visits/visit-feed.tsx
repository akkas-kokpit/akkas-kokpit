"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  CircleAlert,
  Loader2,
  Paperclip,
  Pencil,
  Search,
  Send,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  deleteVisitAttachment,
  fetchMyPastVisits,
  formatClock,
  formatDayLabel,
  SERVICE_LABELS,
  shiftDate,
  uploadVisitAttachment,
  VISITS_CHANGED_EVENT,
  type DayStatus,
  type MyDay,
  type PastVisit,
  type SalesVisit,
} from "@/lib/sales-visits";
import { cn } from "@/lib/utils";

import { ContactLine } from "./contact-line";
import { MeetingTypeBadge } from "./meeting-type-badge";
import { ServiceChips } from "./service-chips";
import { VisitAttachments } from "./visit-attachments";

interface VisitFeedProps {
  /** Sayfada açık olan gün; akışın en üstünde durur */
  date: string;
  day: MyDay | null;
  today: string;
  isDayLoading: boolean;
  /** Gönderilmemiş günlerdeki ziyaret sayısı (gün → sayı) */
  unsentCounts: ReadonlyMap<string, number>;
  deletingId: number | null;
  /** Şu an gönderilen gün */
  sendingDate: string | null;
  /** Değişince önceki görüşmeler yeniden yüklenir */
  refreshKey: number;
  onEdit: (visit: SalesVisit) => void;
  onDelete: (visit: SalesVisit) => void;
  onSend: (date: string, count: number) => void;
  /** Açık günün dosyaları değişti */
  onDayFilesChanged: () => void | Promise<void>;
}

/**
 * Görüşmelerim: tek zaman akışı (Günlük Çalışma Raporları'ndaki gibi). Seçili
 * gün en üstte, altında önceki günler; tarih seçmeden hepsi görülür, gönderilmemiş
 * günler buradan düzenlenir ve gönderilir.
 */
export function VisitFeed({
  date,
  day,
  today,
  isDayLoading,
  unsentCounts,
  deletingId,
  sendingDate,
  refreshKey,
  onEdit,
  onDelete,
  onSend,
  onDayFilesChanged,
}: VisitFeedProps) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [past, setPast] = useState<PastVisit[] | null>(null);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(new Set());
  /** Yalnızca en son isteğin cevabı ekrana yazılır */
  const requestRef = useRef(0);
  const loadedRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Her harfte istek gitmesin
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  /** keep: şu an ekranda olan kadar kayıt yeniden yüklenir (liste başa dönmez) */
  const loadFirst = useCallback(
    async (keep: number) => {
      const requestId = ++requestRef.current;
      setIsLoading(true);
      try {
        let rows: PastVisit[] = [];
        let count = 0;
        do {
          const page = await fetchMyPastVisits({
            query,
            excludeDate: date,
            offset: rows.length,
          });
          if (requestId !== requestRef.current) return;
          rows = [...rows, ...page.visits];
          count = page.visits.length === 0 ? rows.length : page.total;
        } while (rows.length < Math.min(keep, count));
        loadedRef.current = rows.length;
        setPast(rows);
        setTotal(count);
        setError(null);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setError(errorText(err));
      } finally {
        if (requestId === requestRef.current) setIsLoading(false);
      }
    },
    [query, date],
  );

  /** Ekrandaki uzunluğu koruyarak yeniler */
  const refreshPast = useCallback(
    () => loadFirst(loadedRef.current),
    [loadFirst],
  );

  const loadMore = useCallback(async () => {
    const requestId = ++requestRef.current;
    setIsLoading(true);
    try {
      const page = await fetchMyPastVisits({
        query,
        excludeDate: date,
        offset: loadedRef.current,
      });
      if (requestId !== requestRef.current) return;
      loadedRef.current += page.visits.length;
      setPast((current) => [...(current ?? []), ...page.visits]);
      setTotal(page.visits.length === 0 ? loadedRef.current : page.total);
      setError(null);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(errorText(err));
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, [query, date]);

  // Gün ya da arama değişince baştan
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadFirst(0);
  }, [loadFirst]);

  // Kayıt eklenince / silinince / gönderilince aynı uzunlukta yenilenir
  useEffect(() => {
    if (refreshKey === 0) return;
     
    void refreshPast();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnız refreshKey değişince
  }, [refreshKey]);
  useEffect(() => {
    const reload = () => void refreshPast();
    window.addEventListener(VISITS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(VISITS_CHANGED_EVENT, reload);
  }, [refreshPast]);

  const rows = past ?? [];
  const hasMore = past !== null && rows.length < total;

  // Listenin sonuna gelince devamı kendiliğinden yüklenir
  useEffect(() => {
    const element = sentinelRef.current;
    if (!element || !hasMore || isLoading || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasMore, isLoading, error, loadMore]);

  function toggle(id: number) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Gelen sıra zaten yeniden eskiye; aynı günün kayıtları art arda
  const groups: { date: string; status: DayStatus; visits: PastVisit[] }[] = [];
  for (const visit of rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === visit.date) last.visits.push(visit);
    else groups.push({ date: visit.date, status: visit.dayStatus, visits: [visit] });
  }

  const dayVisits = day?.visits ?? [];
  const dayCount = query ? 0 : dayVisits.length;

  /** Satırın ortak özellikleri */
  const rowProps = (visit: SalesVisit, status: DayStatus) => ({
    visit,
    canEdit: status === "DRAFT",
    isExpanded: expandedIds.has(visit.id),
    isDeleting: deletingId === visit.id,
    onToggle: () => toggle(visit.id),
    onEdit: () => onEdit(visit),
    onDelete: () => onDelete(visit),
  });

  return (
    <section
      aria-label="Görüşmelerim"
      className="flex min-w-0 flex-col gap-3 lg:min-h-[200px] lg:flex-1 lg:gap-2"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="flex h-10 w-full items-center gap-2 rounded-lg border border-input bg-card px-3 focus-within:border-ring sm:h-9 sm:w-80">
          <Search className="size-4 shrink-0 text-subtle" aria-hidden />
          <label htmlFor="visit-feed-search" className="sr-only">
            Görüşmelerimde ara
          </label>
          <input
            id="visit-feed-search"
            type="search"
            autoComplete="off"
            maxLength={200}
            placeholder="Firma, kişi, not veya adres"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle sm:text-sm"
          />
          {isLoading && past && (
            <Loader2 className="size-3.5 animate-spin text-subtle" aria-label="Yükleniyor" />
          )}
        </div>
        {past && (
          <span className="ml-auto text-xs text-subtle tabular-nums">
            {total + dayCount} görüşme
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3 lg:relative lg:min-h-0 lg:overflow-y-auto lg:p-px">
        {/* Seçili gün: aramada gösterilmez, sonuçlar arasında zaten çıkar */}
        {!query && (
          <DayGroup
            date={date}
            today={today}
            count={dayVisits.length}
            status={dayVisits.length > 0 ? (day?.status ?? null) : null}
            isBusy={isDayLoading}
            isSending={sendingDate === date}
            onSend={() => onSend(date, dayVisits.length)}
            emptyText={
              !day
                ? "Yükleniyor…"
                : date === today
                  ? "Henüz görüşme girmedin. Girdikçe burada görünecek."
                  : "Bu gün görüşme yok."
            }
          >
            {dayVisits.map((visit) => (
              <li key={visit.id}>
                <VisitRow
                  {...rowProps(visit, day?.status ?? "SUBMITTED")}
                  onFilesChanged={onDayFilesChanged}
                />
              </li>
            ))}
          </DayGroup>
        )}

        {groups.map((group) => {
          const count = Math.max(
            group.visits.length,
            unsentCounts.get(group.date) ?? 0,
          );
          return (
            <DayGroup
              key={group.date}
              date={group.date}
              today={today}
              count={query ? group.visits.length : count}
              status={group.status}
              isSending={sendingDate === group.date}
              onSend={() => onSend(group.date, count)}
            >
              {group.visits.map((visit) => (
                <li key={visit.id}>
                  <VisitRow
                    {...rowProps(visit, group.status)}
                    onFilesChanged={refreshPast}
                  />
                </li>
              ))}
            </DayGroup>
          );
        })}

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning"
          >
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            <span>{error}</span>
            <Button
              variant="outline"
              className="h-8 px-3"
              onClick={() => void refreshPast()}
            >
              Tekrar dene
            </Button>
          </div>
        )}

        {isLoading && past === null && (
          <div
            className="h-14 shrink-0 rounded-xl bg-card motion-safe:animate-pulse"
            aria-label="Önceki görüşmeler yükleniyor"
          />
        )}

        {/* Görününce devamı yüklenir; düğme de yedek olarak durur */}
        <div ref={sentinelRef} aria-hidden />
        {hasMore && !error && (
          <Button
            variant="outline"
            className="h-9 shrink-0 self-center px-4 lg:h-8"
            disabled={isLoading}
            onClick={() => void loadMore()}
          >
            {isLoading ? "Yükleniyor…" : "Daha eski görüşmeleri göster"}
          </Button>
        )}
        {past && !hasMore && !error && !isLoading && (
          <p className="pb-1 text-center text-xs text-subtle">
            {rows.length > 0
              ? "Daha eski görüşme yok."
              : query
                ? "Aramana uyan görüşme yok."
                : "Daha önce girilmiş görüşmen yok."}
          </p>
        )}
      </div>
    </section>
  );
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Önceki görüşmeler yüklenemedi.";
}

/** Gün başlığı ve o günün görüşmeleri */
function DayGroup({
  date,
  today,
  count,
  status,
  emptyText,
  isBusy = false,
  isSending,
  onSend,
  children,
}: {
  date: string;
  today: string;
  count: number;
  /** null: günde kayıt yok, durum gösterilmez */
  status: DayStatus | null;
  emptyText?: string;
  isBusy?: boolean;
  isSending: boolean;
  onSend: () => void;
  children: ReactNode;
}) {
  const hint =
    date === today ? "Bugün" : date === shiftDate(today, -1) ? "Dün" : null;
  return (
    <section className={cn("flex shrink-0 flex-col gap-1 transition-opacity", isBusy && "opacity-60")}>
      <header className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[13px]">
        <h2 className="font-semibold">{formatDayLabel(date)}</h2>
        <span className="text-subtle">
          {hint && `· ${hint} `}· {count > 0 ? `${count} görüşme` : emptyText}
        </span>
        {status && (
          <span
            className={cn(
              "rounded px-1.5 py-px text-[11px] font-medium",
              status === "SUBMITTED"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : "bg-warning/10 text-warning",
            )}
          >
            {status === "SUBMITTED" ? "Gönderildi" : "Gönderilmedi"}
          </span>
        )}
        {status === "DRAFT" && (
          <button
            type="button"
            onClick={onSend}
            disabled={isSending || isBusy}
            className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md border border-warning-border bg-warning-muted px-2.5 text-xs font-medium text-warning transition-colors hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 lg:h-7"
          >
            {isSending ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Send className="size-3.5" aria-hidden />
            )}
            {isSending ? "Gönderiliyor…" : "Günü kapat ve gönder"}
          </button>
        )}
      </header>
      {count > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {children}
        </ul>
      )}
    </section>
  );
}

/** "Örnek İnşaat A.Ş." → "Öİ" */
function firmInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toLocaleUpperCase("tr-TR"))
    .join("");
}

function VisitRow({
  visit,
  canEdit,
  isExpanded,
  isDeleting,
  onToggle,
  onEdit,
  onDelete,
  onFilesChanged,
}: {
  visit: SalesVisit;
  /** Gün gönderilmediyse düzenlenebilir ve silinebilir */
  canEdit: boolean;
  isExpanded: boolean;
  isDeleting: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onFilesChanged: () => void | Promise<void>;
}) {
  const detailsId = `visit-${visit.id}-details`;
  const fileCount = visit.attachments?.length ?? 0;
  const person = [visit.contactName, visit.contactTitle].filter(Boolean).join(" · ");
  const services = visit.services.map((item) => SERVICE_LABELS[item]).join(", ");

  /** Satıra tıklayınca aç / kapat */
  function handleRowClick(event: React.MouseEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest("a, button, input, label")) return;
    // Metin seçiliyorsa tıklamayı yok say
    if (window.getSelection()?.toString()) return;
    onToggle();
  }

  return (
    <article
      onClick={handleRowClick}
      className={cn(
        "relative grid w-full cursor-pointer gap-x-5 gap-y-1 px-3 py-2 transition-colors hover:bg-secondary/30 sm:px-4 md:grid-cols-[280px_minmax(0,1fr)]",
        isExpanded && "bg-secondary/20",
      )}
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 w-[3px]",
          canEdit ? "bg-warning" : isExpanded ? "bg-border" : "bg-transparent",
        )}
        aria-hidden
      />

      {/* Sol sütun: firma + saat ve rozetler */}
      <div className={cn("flex min-w-0 items-start gap-2 md:pr-0", canEdit && "pr-20")}>
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-teal-500/15 text-[11px] font-semibold text-teal-800 dark:text-teal-200"
          aria-hidden
        >
          {firmInitials(visit.firmName)}
        </span>
        <div className="flex min-w-0 flex-col leading-tight">
          <h3 className="line-clamp-2 text-sm font-semibold break-words" title={visit.firmName}>
            {visit.firmName}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            <time dateTime={visit.visitedAt} className="mr-0.5 text-xs text-subtle tabular-nums">
              {formatClock(visit.visitedAt)}
            </time>
            <MeetingTypeBadge meetingType={visit.meetingType} />
            {fileCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-px text-[11px] text-muted-foreground">
                <Paperclip className="size-3" aria-hidden />
                {fileCount} dosya
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Sağ sütun: görüşülen kişi, not ve açılınca bütün ayrıntılar */}
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm" title={services ? `${person} — ${services}` : person}>
            <span className="font-medium">{person}</span>
            {services && <span className="text-xs text-subtle"> · {services}</span>}
          </p>
          {canEdit && (
            <div className="absolute top-2 right-2 flex shrink-0 items-center gap-1 md:static md:-my-0.5">
              <button
                type="button"
                onClick={onDelete}
                disabled={isDeleting}
                aria-label={`${visit.firmName} görüşmesini sil`}
                title="Sil"
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:size-7"
              >
                {isDeleting ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <Trash2 className="size-3.5" aria-hidden />
                )}
              </button>
              <button
                type="button"
                onClick={onEdit}
                aria-label={`${visit.firmName} görüşmesini düzenle`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-teal-500/40 bg-teal-500/10 px-2 text-xs font-medium text-teal-700 transition-colors hover:bg-teal-500/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:px-2.5 lg:h-7 dark:text-teal-300"
              >
                <Pencil className="size-3.5" aria-hidden />
                <span className="hidden md:inline">Düzenle</span>
              </button>
            </div>
          )}
        </div>

        <p
          className={cn(
            "max-w-[120ch] text-[13px] leading-5 break-words",
            visit.notes ? "text-muted-foreground" : "text-subtle italic",
            isExpanded ? "whitespace-pre-line" : "line-clamp-1",
          )}
        >
          {visit.notes || "Not yazılmamış"}
        </p>

        {isExpanded && (
          <div id={detailsId} className="flex flex-col gap-2 pt-1.5">
            {visit.potentialJobs && (
              <p className="max-w-[120ch] text-[13px] leading-5 break-words whitespace-pre-line text-muted-foreground">
                <span className="font-medium text-foreground">Çıkabilecek işler: </span>
                {visit.potentialJobs}
              </p>
            )}
            <ContactLine visit={visit} />
            {visit.employeeCount !== null && (
              <p className="text-xs text-subtle">{visit.employeeCount} çalışan</p>
            )}
            <ServiceChips services={visit.services} otherService={visit.otherService} />
            {/* Dosya her zaman eklenebilir (teklif sonradan hazırlanabilir); silme yalnız gönderilmemiş günde */}
            <VisitAttachments
              attachments={visit.attachments ?? []}
              onUpload={async (file) => {
                await uploadVisitAttachment(visit.id, file);
              }}
              onDelete={
                canEdit
                  ? async (id) => {
                      await deleteVisitAttachment(id);
                    }
                  : undefined
              }
              onChanged={onFilesChanged}
            />
          </div>
        )}

        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isExpanded}
          aria-controls={isExpanded ? detailsId : undefined}
          className="-ml-1.5 inline-flex h-7 w-fit items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-teal-700 transition-colors hover:bg-teal-500/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:h-6 dark:text-teal-300"
        >
          {isExpanded ? "Daralt" : "Devamını oku"}
          <ChevronDown
            className={cn("size-3.5 transition-transform", isExpanded && "rotate-180")}
            aria-hidden
          />
        </button>
      </div>
    </article>
  );
}
