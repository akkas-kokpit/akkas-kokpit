"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellRing,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Paperclip,
  Phone,
  Search,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import {
  addDays,
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import {
  fetchReports,
  htmlToPlainText,
  markReportRead,
  type ReportAuthor,
  type ReportsOverview,
  type TeamReport,
} from "@/lib/work-reports";
import { cn } from "@/lib/utils";

import { ReportDetail } from "./reports/report-detail";

/** Bugün açıkken yeni rapor kontrolü aralığı */
const POLL_MS = 30_000;

type Filter = "all" | "unread" | "read";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "unread", label: "Okunmamış" },
  { value: "read", label: "Okunmuş" },
];

function fullName(author: ReportAuthor): string {
  return `${author.firstName} ${author.lastName}`;
}

/** Rapor listesi ile açık rapor yan yana gösteriliyor mu? */
function isWideLayout(): boolean {
  return window.matchMedia("(min-width: 1280px)").matches;
}

export function ReportsScreen() {
  const user = useSessionUser();
  const [data, setData] = useState<ReportsOverview | null>(null);
  const [pending, setPending] = useState<ReportsOverview | null>(null);
  const [newIds, setNewIds] = useState<Set<number>>(() => new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const requestRef = useRef(0);
  const dataRef = useRef<ReportsOverview | null>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const load = useCallback(async (date?: string) => {
    const requestId = ++requestRef.current;
    setIsLoading(true);

    try {
      const result = await fetchReports(date);

      // Kullanıcı hızlıca başka bir güne geçtiyse eski cevabı yok say.
      if (requestId !== requestRef.current) return;

      setData(result);
      setPending(null);
      setNewIds(new Set());
      setSelectedId(null);
      setError(null);
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(err instanceof Error ? err.message : "Raporlar yüklenemedi.");
      }
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Bugün açıkken yeni raporları arka planda kontrol et.
  const viewedDate = data?.date;
  const today = data?.today;

  useEffect(() => {
    if (!viewedDate || viewedDate !== today) return;

    let cancelled = false;

    async function check() {
      if (document.visibilityState !== "visible") return;

      try {
        const result = await fetchReports(viewedDate);
        const current = dataRef.current;

        if (cancelled || !current || current.date !== result.date) return;

        const known = new Set(current.reports.map((report) => report.id));
        const hasNew = result.reports.some((report) => !known.has(report.id));

        if (hasNew) setPending(result);
      } catch {
        // Arka plan kontrolü sessizce başarısız olabilir, bir sonrakinde denenir.
      }
    }

    function handleVisibility() {
      if (document.visibilityState === "visible") void check();
    }

    const timer = window.setInterval(() => void check(), POLL_MS);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [viewedDate, today]);

  const visibleReports = useMemo(() => {
    if (!data) return [];

    const search = query.trim().toLocaleLowerCase("tr-TR");

    return data.reports.filter((report) => {
      if (filter === "unread" && report.isReadByMe) return false;
      if (filter === "read" && !report.isReadByMe) return false;
      if (!search) return true;

      const text =
        `${fullName(report.author)} ${report.title} ${htmlToPlainText(
          report.body,
        )}`.toLocaleLowerCase("tr-TR");

      return text.includes(search);
    });
  }, [data, query, filter]);

  if (!data) {
    if (error) {
      return (
        <div className="flex flex-col items-start gap-4 rounded-2xl border border-warning-border bg-warning-muted p-6 text-warning">
          <p className="flex items-start gap-2.5">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
          <Button variant="outline" onClick={() => void load()}>
            Tekrar dene
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <div className="h-[60px] rounded-2xl bg-card motion-safe:animate-pulse" />
        <div className="h-[84px] rounded-2xl bg-card motion-safe:animate-pulse" />
        <div className="h-[320px] rounded-2xl bg-card motion-safe:animate-pulse" />
      </div>
    );
  }

  const selected =
    data.reports.find((report) => report.id === selectedId) ?? null;
  const unreadCount = data.reports.filter(
    (report) => !report.isReadByMe,
  ).length;
  const isToday = data.date === data.today;
  const relative = relativeDayLabel(data.date, data.today);
  const hasNextUnread = data.reports.some(
    (report) => !report.isReadByMe && report.id !== selectedId,
  );

  const knownIds = new Set(data.reports.map((report) => report.id));
  const pendingNew = pending
    ? pending.reports.filter((report) => !knownIds.has(report.id))
    : [];

  function showPending() {
    if (!pending) return;

    setNewIds(
      (current) =>
        new Set([...current, ...pendingNew.map((report) => report.id)]),
    );
    setData(pending);
    setPending(null);
  }

  async function openReport(report: TeamReport) {
    setSelectedId(report.id);

    if (!isWideLayout()) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    if (report.isReadByMe) return;

    try {
      const updated = await markReportRead(report.id);
      setData((current) =>
        current
          ? {
              ...current,
              reports: current.reports.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : current,
      );
    } catch {
      // Okundu bilgisi kaydedilemese de rapor gösterilmeye devam eder.
    }
  }

  function openNextUnread() {
    if (!data) return;

    const list = data.reports;
    const start = list.findIndex((report) => report.id === selectedId);
    const ordered = [...list.slice(start + 1), ...list.slice(0, start + 1)];
    const next = ordered.find(
      (report) => !report.isReadByMe && report.id !== selectedId,
    );

    if (next) void openReport(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
            Gelen raporlar
          </h1>
          <p className="text-[15px] text-muted-foreground">
            {user.role === "ADMIN"
              ? "Tüm çalışanların gönderdiği günlük raporlar."
              : "Sana gönderilen günlük raporlar."}
          </p>
          {isToday && (
            <p className="flex items-center gap-1.5 text-xs text-subtle">
              <span
                className="size-1.5 rounded-full bg-foreground/60 motion-safe:animate-pulse"
                aria-hidden
              />
              Yeni raporlar otomatik kontrol ediliyor
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            aria-label="Önceki gün"
            onClick={() => void load(addDays(data.date, -1))}
            className="size-11 sm:size-9"
          >
            <ChevronLeft aria-hidden />
          </Button>
          <div className="min-w-[150px] text-center">
            <span className="block text-sm font-medium capitalize">
              {formatDayLong(data.date)}
            </span>
            {relative && (
              <span className="block text-xs text-subtle">{relative}</span>
            )}
          </div>
          <Button
            variant="outline"
            aria-label="Sonraki gün"
            disabled={isToday}
            onClick={() => void load(addDays(data.date, 1))}
            className="size-11 sm:size-9"
          >
            <ChevronRight aria-hidden />
          </Button>
          {!isToday && (
            <Button
              variant="outline"
              onClick={() => void load()}
              className="h-11 px-3 sm:h-9"
            >
              Bugün
            </Button>
          )}
        </div>
      </header>

      <dl className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat
          label="Gelen rapor"
          value={`${data.reports.length} / ${data.reports.length + data.missing.length}`}
        />
        <Stat
          label="Okumadığım"
          value={String(unreadCount)}
          highlight={unreadCount > 0}
        />
        <Stat label="Göndermeyen" value={String(data.missing.length)} />
      </dl>

      {pendingNew.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3"
        >
          <p className="flex items-center gap-2.5 text-sm">
            <BellRing className="size-4 shrink-0 text-sky-400" aria-hidden />
            <span>
              <span className="font-medium">
                {pendingNew.length} yeni rapor geldi
              </span>
              <span className="text-muted-foreground">
                {" · "}
                {pendingNew.map((report) => fullName(report.author)).join(", ")}
              </span>
            </span>
          </p>
          <Button
            onClick={showPending}
            className="h-11 w-full px-4 font-semibold sm:h-9 sm:w-auto"
          >
            Listeyi güncelle
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div
        aria-busy={isLoading}
        className={cn(
          "flex flex-col gap-6 transition-opacity xl:grid xl:grid-cols-[360px_minmax(0,1fr)] xl:items-start",
          isLoading && "opacity-60",
        )}
      >
        <section
          aria-label="Rapor listesi"
          className={cn(
            "flex min-w-0 flex-col gap-3",
            selected && "hidden xl:flex",
          )}
        >
          <label className="flex items-center gap-2 rounded-xl border border-input bg-background px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
            <Search className="size-4 shrink-0 text-subtle" aria-hidden />
            <span className="sr-only">Raporlarda ara</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Kişi, başlık ya da kelime ara"
              className="h-11 w-full bg-transparent text-base outline-none placeholder:text-subtle sm:text-sm"
            />
          </label>

          <div
            role="group"
            aria-label="Okunma durumu"
            className="inline-flex self-start rounded-xl border border-border bg-background p-1"
          >
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={filter === item.value}
                onClick={() => setFilter(item.value)}
                className={cn(
                  "h-10 rounded-lg px-3.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-8",
                  filter === item.value
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {visibleReports.length === 0 ? (
            <p className="rounded-2xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
              {data.reports.length === 0
                ? "Bu gün için gelen rapor yok."
                : "Aramana uygun rapor yok."}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {visibleReports.map((report) => (
                <li key={report.id}>
                  <ReportListItem
                    report={report}
                    isSelected={report.id === selectedId}
                    isNew={newIds.has(report.id) && !report.isReadByMe}
                    onOpen={() => void openReport(report)}
                  />
                </li>
              ))}
            </ul>
          )}

          {data.missing.length > 0 && (
            <section className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-4">
              <h2 className="text-sm font-semibold">Rapor göndermeyenler</h2>
              {isToday && (
                <p className="text-xs text-subtle">
                  Gün sonuna kadar gönderebilirler.
                </p>
              )}
              <ul className="mt-1 flex flex-col">
                {data.missing.map((person) => (
                  <li
                    key={person.id}
                    className="flex items-center justify-between gap-3 border-t border-border py-1 text-sm first:border-t-0"
                  >
                    <span>{fullName(person)}</span>
                    {person.phone && (
                      <a
                        href={`tel:${person.phone}`}
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg px-2 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-8"
                      >
                        <Phone className="size-3.5" aria-hidden />
                        Ara
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>

        <section
          aria-label="Açık rapor"
          className={cn("min-w-0", !selected && "hidden xl:block")}
        >
          {selected ? (
            <ReportDetail
              report={selected}
              hasNextUnread={hasNextUnread}
              onBack={() => setSelectedId(null)}
              onNextUnread={openNextUnread}
            />
          ) : (
            <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Okumak için listeden bir rapor seç.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border bg-card px-3 py-3 sm:px-5 sm:py-4">
      <dt className="text-xs text-muted-foreground sm:text-sm">{label}</dt>
      <dd
        className={cn(
          "text-xl font-semibold tabular-nums sm:text-2xl",
          highlight && "text-sky-400",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function ReportListItem({
  report,
  isSelected,
  isNew,
  onOpen,
}: {
  report: TeamReport;
  isSelected: boolean;
  isNew: boolean;
  onOpen: () => void;
}) {
  const isUnread = !report.isReadByMe;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={isSelected ? "true" : undefined}
      className={cn(
        "flex w-full flex-col gap-1.5 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        isSelected && "border-ring bg-secondary",
      )}
    >
      <span className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          {isUnread && (
            <span
              className="size-2 shrink-0 rounded-full bg-sky-400"
              aria-hidden
            />
          )}
          <span
            className={cn(
              "truncate text-sm",
              isUnread ? "font-semibold" : "text-muted-foreground",
            )}
          >
            {fullName(report.author)}
          </span>
          {isNew && (
            <span className="shrink-0 rounded-md bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
              YENİ
            </span>
          )}
        </span>
        <span className="shrink-0 text-xs text-subtle tabular-nums">
          {formatTime(report.submittedAt ?? report.updatedAt)}
        </span>
      </span>

      <span
        className={cn(
          "line-clamp-2 text-[15px] leading-snug",
          isUnread && "font-medium",
        )}
      >
        {report.title}
      </span>

      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
        {report.vehicle && (
          <span className="font-mono">{report.vehicle.plate}</span>
        )}
        {report.attachments.length > 0 && (
          <span className="flex items-center gap-1">
            <Paperclip className="size-3" aria-hidden />
            {report.attachments.length}
          </span>
        )}
        <span className="sr-only">{isUnread ? "Okunmadı" : "Okundu"}</span>
      </span>
    </button>
  );
}
