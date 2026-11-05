/* eslint-disable react-hooks/refs */
"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownUp,
  BellRing,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Inbox,
  Maximize2,
  MessageSquare,
  Paperclip,
  Phone,
  Search,
  UserRound,
  Users,
  UserX,
  X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import {
  addDays,
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import { DatePicker } from "./date-picker";
import {
  fetchReports,
  fetchUnreadReplies,
  htmlToPlainText,
  markReportRead,
  REPLIES_CHANGED_EVENT,
  type ReportAuthor,
  type ReportTeam,
  type ReportsOverview,
  type TeamReport,
} from "@/lib/work-reports";
import { cn } from "@/lib/utils";

import { ReportReplies } from "@/app/(dashboard)/_components/report-replies";
import { ReportDetail } from "./reports/report-detail";

/** Bugün açıkken yeni rapor kontrolü aralığı */
const POLL_MS = 30_000;

/** Önizleme metninin satır yüksekliği (leading-5 = 20px) */
const LINE_HEIGHT = 20;

/** Panel kapanma animasyonu süresi */
const DRAWER_MS = 220;

/** SSR'da uyarı vermeyen layout effect */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** "… dk önce" yazılarının yenilenme aralığı */
const CLOCK_MS = 30_000;

type Filter = "all" | "unread" | "read";
type SortKey = "newest" | "oldest" | "name" | "longest";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "En yeni önce" },
  { value: "oldest", label: "En eski önce" },
  { value: "name", label: "İsme göre (A–Z)" },
  { value: "longest", label: "En uzun rapor" },
];

function sentAtOf(report: TeamReport): string {
  return report.submittedAt ?? report.updatedAt;
}

function wordCount(report: TeamReport): number {
  const text = htmlToPlainText(report.body).trim();
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}

/**
 * Görülmemiş cevaplar: rapor id'si → cevap sayısı.
 * Cevap yazılınca/okununca ve bugün açıkken düzenli aralıklarla yenilenir.
 */
function useUnreadReplies(): Map<number, number> {
  const [map, setMap] = useState<Map<number, number>>(() => new Map());

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const result = await fetchUnreadReplies();
        if (!cancelled) {
          setMap(
            new Map(result.reports.map((item) => [item.reportId, item.count])),
          );
        }
      } catch {
        // Sayı alınamazsa rozetler bir sonraki denemeye kadar eski halinde kalır.
      }
    }

    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    window.addEventListener(REPLIES_CHANGED_EVENT, load);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(REPLIES_CHANGED_EVENT, load);
    };
  }, []);

  return map;
}

/** Her CLOCK_MS'de bir güncellenen "şimdi" */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "unread", label: "Okunmamış" },
  { value: "read", label: "Okunmuş" },
];

/** Her raporda gösterilecek önizleme satırı sayısı (satırlar dar kalsın diye 1) */
const PREVIEW_LINES = 1;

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

function teamsOf(person: ReportAuthor): ReportTeam[] {
  return person.teams ?? [];
}

const NO_TEAM = "none";

function fullName(author: ReportAuthor): string {
  return `${author.firstName} ${author.lastName}`;
}

function initials(author: ReportAuthor): string {
  return `${author.firstName.charAt(0)}${author.lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

/** "şimdi", "12 dk önce", "3 sa 20 dk önce", "dün", "3 gün önce" */
function relativeTime(iso: string, now: number): string {
  const minutes = Math.max(
    0,
    Math.floor((now - new Date(iso).getTime()) / 60_000),
  );
  if (minutes < 1) return "şimdi";
  if (minutes < 60) return `${minutes} dk önce`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest > 0 && hours < 6
      ? `${hours} sa ${rest} dk önce`
      : `${hours} sa önce`;
  }

  const days = Math.floor(hours / 24);
  return days === 1 ? "dün" : `${days} gün önce`;
}

/** Küçük segment seçici (okunma filtresi) */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex shrink-0 rounded-lg bg-secondary/60 p-0.5"
    >
      {options.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          onClick={() => onChange(item.value)}
          className={cn(
            "h-9 rounded-md px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7",
            value === item.value
              ? "bg-background font-medium text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function ReportsScreen() {
  useSessionUser();
  const [data, setData] = useState<ReportsOverview | null>(null);
  const [pending, setPending] = useState<ReportsOverview | null>(null);
  const [newIds, setNewIds] = useState<Set<number>>(() => new Set());
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** Panel "Cevapla" ile açıldıysa cevap kutusuna gidilir */
  const [focusReply, setFocusReply] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<SortKey>("newest");
  // "all" = tüm ekipler, "none" = ekipsizler, aksi halde ekip id'si
  const [teamKey, setTeamKey] = useState<string>("all");
  // Gün değişse de seçili kişi korunur: aynı kişiyi günler arasında takip etmek için.
  const [person, setPerson] = useState<ReportAuthor | null>(null);
  const personId = person?.id ?? null;
  const now = useNow();
  const unreadReplies = useUnreadReplies();
  const requestRef = useRef(0);
  const dataRef = useRef<ReportsOverview | null>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  /** Seçili ekibe giren kişi mi? */
  const inTeam = useCallback(
    (person: ReportAuthor) => {
      if (teamKey === "all") return true;
      const teams = teamsOf(person);
      if (teamKey === NO_TEAM) return teams.length === 0;
      return teams.some((team) => String(team.id) === teamKey);
    },
    [teamKey],
  );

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
      setExpandedIds(new Set());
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

    const filtered = data.reports.filter((report) => {
      if (personId !== null && report.author.id !== personId) return false;
      if (!inTeam(report.author)) return false;
      if (filter === "unread" && report.isReadByMe) return false;
      if (filter === "read" && !report.isReadByMe) return false;
      if (!search) return true;

      const text =
        `${fullName(report.author)} ${report.title} ${htmlToPlainText(
          report.body,
        )} ${report.vehicle?.plate ?? ""}`.toLocaleLowerCase("tr-TR");

      return text.includes(search);
    });

    const time = (report: TeamReport) => new Date(sentAtOf(report)).getTime();

    return filtered.sort((a, b) => {
      switch (sort) {
        case "oldest":
          return time(a) - time(b);
        case "name":
          return (
            fullName(a.author).localeCompare(fullName(b.author), "tr") ||
            time(b) - time(a)
          );
        case "longest":
          return wordCount(b) - wordCount(a);
        default:
          return time(b) - time(a);
      }
    });
  }, [data, query, filter, personId, sort, inTeam]);

  /** Bu gün rapor gönderen kişiler (rapor sayılarıyla) */
  const authors = useMemo(() => {
    if (!data) return [];

    const map = new Map<number, { author: ReportAuthor; count: number }>();
    for (const report of data.reports) {
      if (!inTeam(report.author)) continue;
      const entry = map.get(report.author.id);
      if (entry) entry.count += 1;
      else map.set(report.author.id, { author: report.author, count: 1 });
    }

    return [...map.values()].sort((a, b) =>
      fullName(a.author).localeCompare(fullName(b.author), "tr"),
    );
  }, [data, inTeam]);

  /** Bu günün raporlarında ve göndermeyenlerde geçen ekipler */
  const teamOptions = useMemo(() => {
    if (!data) return [];

    const map = new Map<number, string>();
    let hasNoTeam = false;
    for (const person of [
      ...data.reports.map((report) => report.author),
      ...data.missing,
    ]) {
      const teams = teamsOf(person);
      if (teams.length === 0) hasNoTeam = true;
      teams.forEach((team) => map.set(team.id, team.name));
    }

    const options = [...map]
      .map(([id, name]) => ({ value: String(id), label: name }))
      .sort((a, b) => a.label.localeCompare(b.label, "tr"));
    if (options.length === 0) return [];

    return [
      { value: "all", label: "Tüm ekipler" },
      ...options,
      ...(hasNoTeam ? [{ value: NO_TEAM, label: "Ekipsiz" }] : []),
    ];
  }, [data]);

  /**
   * Raporlar tek liste halinde, seçili sıralamaya göre (varsayılan: en yeni önce).
   * Ekip başlıklarıyla gruplanmaz: birden fazla ekipteki kişinin raporu
   * her ekibin altında tekrar etmesin diye. Ekibe göre bakmak için üstteki
   * ekip seçici kullanılır.
   */
  const groups = useMemo(
    () => [{ key: "all", label: null as string | null, reports: visibleReports }],
    [visibleReports],
  );

  const closeDrawer = useCallback(() => setSelectedId(null), []);

  if (!data) {
    if (error) {
      return (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-warning-border bg-warning-muted p-5 text-warning">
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
      <div className="flex flex-col gap-3" aria-busy="true">
        <div className="h-10 rounded-lg bg-card motion-safe:animate-pulse" />
        <div className="h-10 rounded-lg bg-card motion-safe:animate-pulse" />
        <div className="flex flex-col gap-px overflow-hidden rounded-xl">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="h-28 bg-card motion-safe:animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const selected =
    data.reports.find((report) => report.id === selectedId) ?? null;
  const unreadCount = data.reports.filter(
    (report) => !report.isReadByMe,
  ).length;
  // Kişi bazlı sayım: aynı kişinin birden fazla raporu tek kişi sayılır.
  const missing = data.missing.filter((person) => inTeam(person));
  const senderCount = authors.length;
  const totalPeople = senderCount + missing.length;
  const percent =
    totalPeople > 0 ? Math.round((senderCount / totalPeople) * 100) : 0;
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

  async function markRead(report: TeamReport) {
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

  function openReport(report: TeamReport, reply = false) {
    setSelectedId(report.id);
    setFocusReply(reply);
    void markRead(report);
  }

  function toggleExpanded(report: TeamReport) {
    const willOpen = !expandedIds.has(report.id);

    setExpandedIds((current) => {
      const next = new Set(current);
      if (willOpen) next.add(report.id);
      else next.delete(report.id);
      return next;
    });

    // Önizlemeyi tamamen açmak raporu okumuş saymak demek.
    if (willOpen) void markRead(report);
  }

  function openNextUnread() {
    if (!data) return;

    const list = data.reports;
    const start = list.findIndex((report) => report.id === selectedId);
    const ordered = [...list.slice(start + 1), ...list.slice(0, start + 1)];
    const next = ordered.find(
      (report) => !report.isReadByMe && report.id !== selectedId,
    );

    if (next) openReport(next);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Üst bar: başlık + özet solda, göndermeyenler ve tarih sağda */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            Günlük Çalışma Raporları
            {isToday && (
              <span
                className="size-1.5 rounded-full bg-teal-500 motion-safe:animate-pulse"
                title="Yeni raporlar otomatik kontrol ediliyor"
                aria-hidden
              />
            )}
          </h1>

          <div className="flex items-center gap-2.5 text-sm">
            <span
              className="tabular-nums"
              title={`${data.reports.length} rapor, ${senderCount} kişiden`}
            >
              <span className="font-semibold">{senderCount}</span>
              <span className="text-muted-foreground">
                /{totalPeople} kişi gönderdi
              </span>
              {data.reports.length > senderCount && (
                <span className="text-subtle">
                  {" "}
                  · {data.reports.length} rapor
                </span>
              )}
            </span>
            <div
              className="h-1.5 w-20 overflow-hidden rounded-full bg-border sm:w-28"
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
            {unreadCount > 0 ? (
              <span className="rounded-md bg-teal-500/10 px-1.5 py-0.5 text-xs font-medium text-teal-700 tabular-nums dark:text-teal-300">
                {unreadCount} okunmamış
              </span>
            ) : (
              data.reports.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  Hepsi okundu
                </span>
              )
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <MissingMenu people={missing} isToday={isToday} />

          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              aria-label="Önceki gün"
              onClick={() => void load(addDays(data.date, -1))}
              className="size-10 sm:size-8"
            >
              <ChevronLeft aria-hidden />
            </Button>
            <DatePicker
              value={data.date}
              max={data.today}
              label={formatDayLong(data.date)}
              sublabel={relative}
              onSelect={(date) => void load(date)}
            />
            <Button
              variant="outline"
              aria-label="Sonraki gün"
              disabled={isToday}
              onClick={() => void load(addDays(data.date, 1))}
              className="size-10 sm:size-8"
            >
              <ChevronRight aria-hidden />
            </Button>
            {!isToday && (
              <Button
                variant="outline"
                onClick={() => void load()}
                className="h-10 px-3 sm:h-8"
              >
                Bugün
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Ekip seçimi */}
      {teamOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-subtle">
            <Users className="size-3.5" aria-hidden />
            Ekip
          </span>
          <Segmented
            label="Ekip"
            value={teamKey}
            options={teamOptions}
            onChange={(value) => {
              setTeamKey(value);
              setPerson(null);
            }}
          />
        </div>
      )}

      {/* Araç çubuğu */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:max-w-sm">
          <Search className="size-4 shrink-0 text-subtle" aria-hidden />
          <span className="sr-only">Raporlarda ara</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Kişi, başlık, içerik veya plaka"
            className="h-10 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:h-8 sm:text-sm"
          />
        </label>

        <PersonPicker
          authors={authors}
          selected={person}
          onSelect={setPerson}
        />

        <label className="relative inline-flex h-10 shrink-0 items-center rounded-lg border border-input bg-background pr-2 pl-2.5 text-xs focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:h-8">
          <ArrowDownUp className="size-3.5 text-subtle" aria-hidden />
          <span className="sr-only">Sıralama</span>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
            className="h-full cursor-pointer appearance-none bg-transparent pr-5 pl-1.5 font-medium outline-none"
          >
            {SORTS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2 size-3.5 text-subtle"
            aria-hidden
          />
        </label>

        <Segmented
          label="Okunma durumu"
          value={filter}
          options={FILTERS}
          onChange={setFilter}
        />

        <span className="ml-auto text-xs text-subtle tabular-nums">
          {visibleReports.length} rapor
        </span>
      </div>

      {pendingNew.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-2"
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
            className="h-10 w-full px-4 font-semibold sm:h-8 sm:w-auto"
          >
            Listeyi güncelle
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {/* Raporlar: tam genişlikte, alt alta uzun satırlar */}
      {visibleReports.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
          <Inbox className="size-7 text-subtle" aria-hidden />
          {data.reports.length === 0
            ? isToday
              ? "Henüz rapor gelmedi. Geldikçe burada görünecek."
              : "Bu gün için gelen rapor yok."
            : person
              ? `${fullName(person)} bu gün için rapor göndermemiş ya da filtreye uymuyor.`
              : teamKey !== "all"
                ? "Bu ekipten uygun rapor yok."
                : "Aramana uygun rapor yok."}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((group) => (
            <section
              key={group.key}
              aria-label={group.label ?? "Raporlar"}
              className="flex flex-col gap-1"
            >
              {group.label && (
                <h2 className="flex items-center gap-2 px-1 text-xs font-semibold text-muted-foreground">
                  {group.label}
                  <span className="font-normal text-subtle tabular-nums">
                    {group.reports.length} rapor
                  </span>
                </h2>
              )}
              <ul
                aria-busy={isLoading}
                aria-label={group.label ?? "Raporlar"}
                className={cn(
                  "divide-y divide-border overflow-hidden rounded-xl border border-border bg-card transition-opacity",
                  isLoading && "opacity-60",
                )}
              >
                {group.reports.map((report) => (
                  <li key={report.id}>
                    <ReportRow
                      report={report}
                      now={now}
                      isExpanded={expandedIds.has(report.id)}
                      isSelected={report.id === selectedId}
                      isNew={newIds.has(report.id) && !report.isReadByMe}
                      newReplies={unreadReplies.get(report.id) ?? 0}
                      onToggle={() => toggleExpanded(report)}
                      onOpen={() => openReport(report)}
                      onReply={() => openReport(report, true)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {selected && (
        <ReportDrawer reportId={selected.id} onClose={closeDrawer}>
          {(close) => (
            <>
              <ReportDetail
                report={selected}
                hasNextUnread={hasNextUnread}
                onBack={close}
                onNextUnread={openNextUnread}
              />

              {/*
                Rapor okunurken ekranın altında sabit duran "Cevapla" düğmesi.
                Basınca cevap kutusuna iner; cevaplara gelince kendiliğinden yerine oturur.
              */}
              <div className="pointer-events-none sticky bottom-4 z-10 mt-4 flex justify-end">
                <Button
                  type="button"
                  onClick={() => {
                    const input = document.getElementById(
                      `reply-${selected.id}`,
                    );
                    const target =
                      input ?? document.getElementById(`replies-${selected.id}`);
                    target?.scrollIntoView({ block: "center", behavior: "smooth" });
                    input?.focus({ preventScroll: true });
                  }}
                  className="pointer-events-auto h-10 gap-1.5 rounded-full px-4 font-semibold shadow-lg"
                >
                  <MessageSquare className="size-4" aria-hidden />
                  Cevapla
                </Button>
              </div>

              {/* Raporu yazan kişiye cevap: cevap ona okunmamış olarak düşer */}
              <div id={`replies-${selected.id}`} className="mt-2 scroll-mt-4">
                <ReportReplies
                  reportId={selected.id}
                  autoFocus={focusReply}
                  owner={{
                    id: selected.author.id,
                    fullName: fullName(selected.author),
                  }}
                />
              </div>
            </>
          )}
        </ReportDrawer>
      )}
    </div>
  );
}

function Avatar({
  author,
  size = "md",
}: {
  author: ReportAuthor;
  size?: "xs" | "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        size === "md" && "size-8 text-[11px]",
        size === "sm" && "size-7 text-[11px]",
        size === "xs" && "size-6 text-[10px]",
        AVATAR_COLORS[author.id % AVATAR_COLORS.length],
      )}
      aria-hidden
    >
      {initials(author)}
    </span>
  );
}

/** Kişi seçici: aranabilir açılır liste, tek kişinin raporlarını gösterir */
function PersonPicker({
  authors,
  selected,
  onSelect,
}: {
  authors: { author: ReportAuthor; count: number }[];
  selected: ReportAuthor | null;
  onSelect: (author: ReportAuthor | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("tr-TR");
    if (!term) return authors;
    return authors.filter(({ author }) =>
      fullName(author).toLocaleLowerCase("tr-TR").includes(term),
    );
  }, [authors, search]);

  useEffect(() => {
    if (!open) return;

    inputRef.current?.focus();

    function handlePointer(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }

    document.addEventListener("mousedown", handlePointer);
    return () => document.removeEventListener("mousedown", handlePointer);
  }, [open]);

  function choose(author: ReportAuthor | null) {
    onSelect(author);
    setOpen(false);
    setSearch("");
    setActive(0);
  }

  function handleKey(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      choose(results[active].author);
    }
  }

  return (
    <div ref={ref} className="relative shrink-0">
      <div
        className={cn(
          "inline-flex h-10 items-center rounded-lg border bg-background text-xs sm:h-8",
          selected ? "border-teal-500/50 bg-teal-500/5" : "border-input",
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={() => setOpen((value) => !value)}
          className="inline-flex h-full items-center gap-1.5 rounded-lg pr-2 pl-2.5 font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {selected ? (
            <>
              <Avatar author={selected} size="xs" />
              <span className="max-w-[140px] truncate">
                {fullName(selected)}
              </span>
            </>
          ) : (
            <>
              <UserRound className="size-3.5 text-subtle" aria-hidden />
              Tüm kişiler
            </>
          )}
          <ChevronDown
            className={cn(
              "size-3.5 text-subtle transition-transform",
              open && "rotate-180",
            )}
            aria-hidden
          />
        </button>
        {selected && (
          <button
            type="button"
            onClick={() => choose(null)}
            aria-label="Kişi filtresini kaldır"
            className="mr-1 flex size-6 items-center justify-center rounded-md text-subtle hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>

      {open && (
        <div
          className="absolute left-0 top-full z-30 mt-2 flex w-72 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg"
          onKeyDown={handleKey}
        >
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="size-4 shrink-0 text-subtle" aria-hidden />
            <input
              ref={inputRef}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setActive(0);
              }}
              placeholder="Kişi ara"
              aria-label="Kişi ara"
              className="h-10 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:text-sm"
            />
          </div>

          <ul
            role="listbox"
            className="max-h-72 overflow-y-auto overscroll-contain py-1"
          >
            {!search && (
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={!selected}
                  onClick={() => choose(null)}
                  className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm hover:bg-secondary"
                >
                  <span className="flex size-6 items-center justify-center rounded-full bg-secondary">
                    <UserRound className="size-3.5 text-subtle" aria-hidden />
                  </span>
                  <span className="flex-1">Tüm kişiler</span>
                  {!selected && (
                    <Check className="size-4 text-teal-600" aria-hidden />
                  )}
                </button>
              </li>
            )}
            {results.length === 0 ? (
              <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                Bu isimde rapor gönderen yok.
              </li>
            ) : (
              results.map(({ author, count }, index) => (
                <li key={author.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected?.id === author.id}
                    onClick={() => choose(author)}
                    onMouseEnter={() => setActive(index)}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm",
                      index === active && "bg-secondary",
                    )}
                  >
                    <Avatar author={author} size="xs" />
                    <span className="min-w-0 flex-1 truncate">
                      {fullName(author)}
                    </span>
                    <span className="text-xs text-subtle tabular-nums">
                      {count}
                    </span>
                    {selected?.id === author.id && (
                      <Check className="size-4 text-teal-600" aria-hidden />
                    )}
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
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
        className="h-10 gap-1.5 border-warning-border px-2.5 text-warning hover:text-warning sm:h-8"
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

/**
 * Uzun rapor satırı: solda kişi ve meta bilgiler, sağda başlık ve
 * yerinde yumuşakça açılan içerik önizlemesi.
 */
function ReportRow({
  report,
  now,
  isExpanded,
  isSelected,
  isNew,
  newReplies,
  onToggle,
  onOpen,
  onReply,
}: {
  report: TeamReport;
  now: number;
  isExpanded: boolean;
  isSelected: boolean;
  isNew: boolean;
  /** Bu raporda görülmemiş cevap sayısı */
  newReplies: number;
  onToggle: () => void;
  onOpen: () => void;
  onReply: () => void;
}) {
  const isUnread = !report.isReadByMe;
  const sentAt = sentAtOf(report);
  const rel = relativeTime(sentAt, now);
  const text = htmlToPlainText(report.body).trim();
  const previewId = `report-preview-${report.id}`;

  const innerRef = useRef<HTMLDivElement>(null);
  const [fullHeight, setFullHeight] = useState(0);

  // Metnin gerçek yüksekliğini ölç; genişlik değişince yeniden ölç.
  useIsomorphicLayoutEffect(() => {
    const element = innerRef.current;
    if (!element) return;

    const update = () => setFullHeight(element.scrollHeight);
    update();

    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  const collapsedHeight = PREVIEW_LINES * LINE_HEIGHT;
  const isOverflowing = fullHeight > collapsedHeight + 4;
  const isOpen = isExpanded && isOverflowing;
  // Kapalıyken her önizleme aynı yükseklikte; kısa metinler de bu alanı kaplar.
  const height = isOpen ? fullHeight : collapsedHeight;

  /** Satıra tıklayınca: taşıyorsa aç/kapat, taşmıyorsa detayı aç */
  function handleRowClick(event: React.MouseEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest("a, button")) return;
    // Metin seçiliyorsa tıklamayı yok say.
    if (window.getSelection()?.toString()) return;

    if (isOverflowing) onToggle();
    else onOpen();
  }

  return (
    <article
      onClick={handleRowClick}
      aria-current={isSelected ? "true" : undefined}
      className={cn(
        "group relative grid w-full cursor-pointer gap-x-5 gap-y-0.5 px-4 py-1.5 transition-colors hover:bg-secondary/30 md:grid-cols-[200px_minmax(0,1fr)]",
        isUnread && "bg-teal-500/[0.03]",
        isExpanded && "bg-secondary/20",
        isSelected && "bg-secondary/60",
      )}
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 w-[3px] transition-colors",
          isUnread
            ? "bg-teal-500"
            : isExpanded
              ? "bg-border"
              : "bg-transparent",
        )}
        aria-hidden
      />

      {/* Sol sütun: kişi + meta */}
      <div className="flex min-w-0 items-start gap-2">
        <Avatar author={report.author} size="xs" />
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span
              className={cn(
                "truncate text-sm",
                isUnread ? "font-semibold" : "font-medium",
              )}
            >
              {fullName(report.author)}
            </span>
            <time
              dateTime={sentAt}
              title={rel}
              className="shrink-0 text-xs text-subtle tabular-nums"
            >
              {formatTime(sentAt)}
            </time>
          </span>

          {/* Durum rozetleri: isim ve saatle aynı hizada, sıkı */}
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {isNew && (
              <span className="rounded bg-teal-500 px-1.5 py-px text-[10px] font-bold tracking-wide text-white">
                YENİ
              </span>
            )}
            <span
              className={cn(
                "rounded px-1.5 py-px text-[11px] font-medium transition-colors",
                isUnread
                  ? "bg-teal-500/10 text-teal-700 dark:text-teal-300"
                  : "bg-secondary text-subtle",
              )}
            >
              {isUnread ? "Okunmadı" : "Okundu"}
            </span>
            {newReplies > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-px text-[11px] font-medium text-amber-800 tabular-nums dark:text-amber-200">
                <MessageSquare className="size-3" aria-hidden />
                {newReplies} yeni cevap
              </span>
            )}
            {report.attachments.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-px text-[11px] text-muted-foreground">
                <Paperclip className="size-3" aria-hidden />
                {report.attachments.length} ek
              </span>
            )}
            {report.vehicle && (
              <span className="rounded border border-border bg-background px-1.5 py-px font-mono text-[11px] text-foreground">
                {report.vehicle.plate}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Sağ sütun: başlık + açılır önizleme */}
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center justify-between gap-3">
          <h3
            title={report.title}
            className={cn(
              "min-w-0 truncate text-sm leading-5",
              isUnread ? "font-semibold text-foreground" : "font-medium",
            )}
          >
            {report.title}
          </h3>
          <div className="-my-0.5 flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground opacity-100 transition-[opacity,color,background-color] hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7 md:opacity-0 md:group-hover:opacity-100"
            >
              <Maximize2 className="size-3.5" aria-hidden />
              Detay
            </button>
            {/* Her zaman görünür: raporu yazan kişiye cevap */}
            <button
              type="button"
              onClick={onReply}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-teal-500/40 bg-teal-500/10 px-2.5 text-xs font-medium text-teal-700 transition-colors hover:bg-teal-500/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7 dark:text-teal-300"
            >
              <MessageSquare className="size-3.5" aria-hidden />
              Cevapla
            </button>
          </div>
        </div>

        {text ? (
          <>
            <div
              id={previewId}
              className="relative overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              style={{ height }}
            >
              <div
                ref={innerRef}
                className="max-w-[120ch] cursor-text whitespace-pre-line text-[13px] leading-5 text-muted-foreground"
              >
                {text}
              </div>

              {/* Kapalıyken alttaki yumuşak solma */}
              <div
                className={cn(
                  "pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-card to-transparent transition-opacity duration-300",
                  isOverflowing && !isOpen ? "opacity-100" : "opacity-0",
                )}
                aria-hidden
              />
            </div>

            {/* Taşmayan metinlerde de yer tutar ki tüm satırlar eşit kalsın */}
            {isOverflowing ? (
              <button
                type="button"
                onClick={onToggle}
                aria-expanded={isExpanded}
                aria-controls={previewId}
                className="-ml-1.5 inline-flex h-8 w-fit items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-teal-700 transition-colors hover:bg-teal-500/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-5 dark:text-teal-300"
              >
                {isExpanded ? "Daralt" : "Devamını oku"}
                <ChevronDown
                  className={cn(
                    "size-3.5 transition-transform duration-300",
                    isExpanded && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>
            ) : null}
          </>
        ) : (
          <>
            <div
              className="flex items-start text-[13px] italic text-subtle"
              style={{ height: collapsedHeight }}
            >
              İçerik yok
            </div>
          </>
        )}
      </div>
    </article>
  );
}

/** Sağdan kayarak açılan panel: sayfa arkada görünür kalır */
function ReportDrawer({
  reportId,
  onClose,
  children,
}: {
  reportId: number;
  onClose: () => void;
  children: (close: () => void) => React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const closingRef = useRef(false);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setShown(false);
    window.setTimeout(onClose, DRAWER_MS);
  }, [onClose]);

  // Bir kare sonra görünür yap ki giriş animasyonu çalışsın.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }

    document.addEventListener("keydown", handleKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [close]);

  // Sonraki rapora geçince panel en üstten başlasın.
  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 });
  }, [reportId]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Rapor detayı"
    >
      <div
        className={cn(
          "absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none",
          shown ? "opacity-100" : "opacity-0",
        )}
        onClick={close}
        aria-hidden
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          "relative h-full w-full max-w-3xl overflow-y-auto overscroll-contain border-l border-border bg-card p-4 shadow-2xl outline-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:p-6",
          shown ? "translate-x-0" : "translate-x-full",
        )}
      >
        {children(close)}
      </div>
    </div>
  );
}