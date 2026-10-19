"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellRing,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Inbox,
  Paperclip,
  Phone,
  Search,
  UserX,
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

/** Avatar renkleri: her kişi id'sine göre hep aynı rengi alır */
const AVATAR_COLORS = [
  "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200",
  "bg-pink-100 text-pink-800 dark:bg-pink-500/20 dark:text-pink-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
  "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200",
  "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200",
];

function fullName(author: ReportAuthor): string {
  return `${author.firstName} ${author.lastName}`;
}

function initials(author: ReportAuthor): string {
  return `${author.firstName.charAt(0)}${author.lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

/** "şimdi", "12 dk", "3 sa"; bugünden eskiyse saat */
function relativeTime(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "şimdi";
  if (minutes < 60) return `${minutes} dk`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} sa`;
  return formatTime(iso);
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
      <div className="flex flex-col gap-4" aria-busy="true">
        <div className="h-14 rounded-xl bg-card motion-safe:animate-pulse" />
        <div className="h-20 rounded-xl bg-card motion-safe:animate-pulse" />
        <div className="h-[420px] rounded-2xl bg-card motion-safe:animate-pulse" />
      </div>
    );
  }

  const selected =
    data.reports.find((report) => report.id === selectedId) ?? null;
  const unreadCount = data.reports.filter(
    (report) => !report.isReadByMe,
  ).length;
  const totalPeople = data.reports.length + data.missing.length;
  const percent =
    totalPeople > 0 ? Math.round((data.reports.length / totalPeople) * 100) : 0;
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
    <div className="flex flex-col gap-4 xl:h-[calc(100dvh-9rem)] xl:min-h-[560px]">
      {/* Üst: selamlama solda, göndermeyenler ve tarih sağda */}
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-[28px]">
          Gelen raporlar
          {isToday && (
            <span
              className="size-2 rounded-full bg-teal-500 motion-safe:animate-pulse"
              title="Yeni raporlar otomatik kontrol ediliyor"
              aria-hidden
            />
          )}
        </h1>

        <div className="flex items-center gap-2">
          <MissingMenu people={data.missing} isToday={isToday} />

          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              aria-label="Önceki gün"
              onClick={() => void load(addDays(data.date, -1))}
              className="size-11 sm:size-9"
            >
              <ChevronLeft aria-hidden />
            </Button>
            <div className="min-w-[128px] px-1 text-center leading-tight">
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
        </div>
      </header>

      {/* Gönderim ilerlemesi */}
      <div className="shrink-0 rounded-xl bg-secondary/50 px-4 py-3">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span>
            <span className="text-lg font-semibold tabular-nums">
              {data.reports.length}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {" "}
              / {totalPeople} kişi rapor gönderdi
            </span>
          </span>
          {unreadCount > 0 ? (
            <span className="font-medium text-teal-700 tabular-nums dark:text-teal-300">
              {unreadCount} okunmamış rapor
            </span>
          ) : (
            data.reports.length > 0 && (
              <span className="text-muted-foreground">Hepsini okudun</span>
            )
          )}
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-border"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Rapor gönderenlerin oranı"
        >
          <div
            className="h-full rounded-full bg-teal-500 transition-[width] duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {pendingNew.length > 0 && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-500/40 bg-teal-500/10 px-4 py-2"
        >
          <p className="flex items-center gap-2.5 text-sm">
            <BellRing className="size-4 shrink-0 text-teal-500" aria-hidden />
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
            className="h-11 w-full px-4 font-semibold sm:h-8 sm:w-auto"
          >
            Listeyi güncelle
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-2 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {/* Ana kart: solda liste, sağda açık rapor */}
      <div
        aria-busy={isLoading}
        className={cn(
          "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card transition-opacity xl:grid xl:flex-1 xl:grid-cols-[minmax(400px,2fr)_minmax(0,3fr)]",
          isLoading && "opacity-60",
        )}
      >
        <section
          aria-label="Rapor listesi"
          className={cn(
            "flex min-h-0 min-w-0 flex-col border-border xl:border-r",
            selected && "hidden xl:flex",
          )}
        >
          <div className="flex shrink-0 items-center gap-2 border-b border-border p-3">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
              <Search className="size-4 shrink-0 text-subtle" aria-hidden />
              <span className="sr-only">Raporlarda ara</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Ara"
                className="h-10 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:h-8 sm:text-sm"
              />
            </label>

            <div
              role="group"
              aria-label="Okunma durumu"
              className="inline-flex shrink-0 rounded-lg bg-secondary/60 p-0.5"
            >
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={filter === item.value}
                  onClick={() => setFilter(item.value)}
                  className={cn(
                    "h-9 rounded-md px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7",
                    filter === item.value
                      ? "bg-background font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {visibleReports.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
              <Inbox className="size-7 text-subtle" aria-hidden />
              {data.reports.length === 0
                ? isToday
                  ? "Henüz rapor gelmedi. Geldikçe burada görünecek."
                  : "Bu gün için gelen rapor yok."
                : "Aramana uygun rapor yok."}
            </div>
          ) : (
            <ul className="max-h-[65vh] min-h-0 flex-1 overflow-y-auto overscroll-contain xl:max-h-none">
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
        </section>

        <section
          aria-label="Açık rapor"
          className={cn(
            "min-h-0 min-w-0 overflow-y-auto",
            !selected && "hidden xl:block",
          )}
        >
          {selected ? (
            <div className="p-4 sm:p-6">
              <ReportDetail
                report={selected}
                hasNextUnread={hasNextUnread}
                onBack={() => setSelectedId(null)}
                onNextUnread={openNextUnread}
              />
            </div>
          ) : (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
              <Inbox className="size-9 text-subtle" aria-hidden />
              Okumak için soldan bir rapor seç.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Avatar({
  author,
  size = "md",
}: {
  author: ReportAuthor;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        size === "md" ? "size-9 text-xs" : "size-7 text-[11px]",
        AVATAR_COLORS[author.id % AVATAR_COLORS.length],
      )}
      aria-hidden
    >
      {initials(author)}
    </span>
  );
}

/** Göndermeyenler: başlıktaki rozet, tıklayınca açılan liste */
function MissingMenu({
  people,
  isToday,
}: {
  people: ReportsOverview["missing"];
  isToday: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function handlePointer(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);

    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (people.length === 0) {
    return (
      <span className="text-sm font-medium text-teal-700 dark:text-teal-300">
        Herkes gönderdi
      </span>
    );
  }

  return (
    <div ref={ref} className="relative">
      <Button
        variant="outline"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((value) => !value)}
        className="h-11 gap-1.5 border-warning-border px-3 text-warning hover:text-warning sm:h-9"
      >
        <UserX className="size-4" aria-hidden />
        <span className="tabular-nums">{people.length} göndermedi</span>
        <ChevronDown
          className={cn("size-4 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </Button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 flex w-80 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-border bg-card shadow-lg">
          <div className="border-b border-border px-4 py-3">
            <p className="text-sm font-semibold">
              Rapor göndermeyenler
              <span className="ml-1.5 font-normal text-subtle">
                ({people.length})
              </span>
            </p>
            {isToday && (
              <p className="text-xs text-subtle">
                Gün sonuna kadar gönderebilirler.
              </p>
            )}
          </div>
          <ul className="max-h-80 overflow-y-auto overscroll-contain py-1">
            {people.map((person) => (
              <li
                key={person.id}
                className="flex items-center gap-2.5 px-4 py-1.5 text-sm"
              >
                <Avatar author={person} size="sm" />
                <span className="min-w-0 flex-1 truncate">
                  {fullName(person)}
                </span>
                {person.phone && (
                  <a
                    href={`tel:${person.phone}`}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7"
                  >
                    <Phone className="size-3.5" aria-hidden />
                    Ara
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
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
  const sentAt = report.submittedAt ?? report.updatedAt;
  const preview = htmlToPlainText(report.body).slice(0, 140);

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={isSelected ? "true" : undefined}
      className={cn(
        "flex w-full gap-3 border-b border-l-[3px] border-b-border border-l-transparent px-3 py-3 text-left transition-colors hover:bg-secondary/60 focus-visible:bg-secondary focus-visible:outline-none",
        isSelected && "border-l-teal-500 bg-secondary",
      )}
    >
      <span className="relative">
        <Avatar author={report.author} />
        {isUnread && (
          <span
            className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-card bg-teal-500"
            aria-hidden
          />
        )}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "truncate text-sm",
                isUnread ? "font-semibold" : "text-muted-foreground",
              )}
            >
              {fullName(report.author)}
            </span>
            {isNew && (
              <span className="shrink-0 rounded bg-teal-500 px-1.5 py-px text-[10px] font-bold tracking-wide text-white">
                YENİ
              </span>
            )}
          </span>
          <span
            className="shrink-0 text-xs text-subtle tabular-nums"
            title={formatTime(sentAt)}
          >
            {relativeTime(sentAt)}
          </span>
        </span>

        <span
          className={cn(
            "truncate text-[13px]",
            isUnread ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {report.title}
        </span>

        <span className="flex items-center gap-2 text-xs text-subtle">
          {preview && (
            <span className="min-w-0 flex-1 truncate">{preview}</span>
          )}
          {report.attachments.length > 0 && (
            <span className="flex shrink-0 items-center gap-0.5">
              <Paperclip className="size-3" aria-hidden />
              {report.attachments.length}
            </span>
          )}
          {report.vehicle && (
            <span className="shrink-0 font-mono">{report.vehicle.plate}</span>
          )}
        </span>

        <span className="sr-only">{isUnread ? "Okunmadı" : "Okundu"}</span>
      </span>
    </button>
  );
}
