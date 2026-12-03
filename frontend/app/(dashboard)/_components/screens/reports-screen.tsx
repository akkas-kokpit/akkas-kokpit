/* eslint-disable react-hooks/refs */
"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownUp,
  BellRing,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Flag,
  Maximize2,
  MessageSquare,
  Paperclip,
  Phone,
  Search,
  Users,
  X,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import {
  addDays,
  formatDayLong,
  formatTime,
  relativeDayLabel,
} from "@/lib/daily-entries";
import { DatePicker } from "./date-picker";
import {
  fetchReportHistory,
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
import {
  fetchMyTeams,
  leaveLabel,
  type MyTeamMember,
  type MyTeamsOverview,
} from "@/lib/my-teams";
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

type Filter = "all" | "unread" | "read" | "important";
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

const SHORT_DATE = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const SHORT_DATE_YEAR = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** Raporun günü kısa haliyle: "20 Kas" (başka yıldansa "20 Kas 2025") */
function shortDate(day: string, today?: string): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  const sameYear = !today || today.slice(0, 4) === day.slice(0, 4);
  return (sameYear ? SHORT_DATE : SHORT_DATE_YEAR).format(date);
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
  { value: "important", label: "Önemli" },
];

/** Filtre uygulanınca en az bu kadar eski rapor görünsün diye otomatik yükleme yapılır */
const HISTORY_MIN_VISIBLE = 15;
/** Bir filtre için kendiliğinden yüklenecek en fazla sayfa */
const AUTO_PAGES = 8;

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

function fullName(author: ReportAuthor): string {
  return `${author.firstName} ${author.lastName}`;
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
      // Sığmayan seçenekler (ör. çok sayıda ekip) sayfayı yana kaydırmasın:
      // grup ekran genişliğinde kalır, kendi içinde yana kaydırılır.
      className="inline-flex max-w-full shrink-0 overflow-x-auto overscroll-x-contain rounded-lg bg-secondary/60 p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          onClick={() => onChange(item.value)}
          className={cn(
            "h-9 shrink-0 rounded-md px-2.5 text-xs whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:h-7",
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


/** Ekip listesindeki "Tümü" ve "Diğer" seçimleri */
const ALL_TEAMS = "all";
const OTHER = "other";

/** Ekip seçimi (sekme) için: raporun yazanı bu ekipte mi? (gönderildiği andaki ekipler) */
function reportInTeam(report: TeamReport, teamId: number): boolean {
  const teams = teamsOf(report.author);
  if (teamId === -2) return teams.length === 0;
  return teams.some((team) => team.id === teamId);
}

function isFullDayLeave(member: MyTeamMember): boolean {
  return member.leave?.period === "FULL_DAY";
}

export function ReportsScreen() {
  useSessionUser();
  const [data, setData] = useState<ReportsOverview | null>(null);
  const [teamsData, setTeamsData] = useState<MyTeamsOverview | null>(null);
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
  /** "all" = tüm ekipler, "other" = ekip dışından gelenler, aksi halde ekip id'si */
  const [teamKey, setTeamKey] = useState<string>(ALL_TEAMS);
  /** Soldaki listeden seçilen kişi: sağda yalnızca onun raporları görünür */
  const [personId, setPersonId] = useState<number | null>(null);
  const now = useNow();
  const unreadReplies = useUnreadReplies();
  const requestRef = useRef(0);
  const dataRef = useRef<ReportsOverview | null>(null);

  /* "Önceki raporlar": seçili günden önceki raporlar, sayfa sayfa */
  const [history, setHistory] = useState<TeamReport[]>([]);
  /** Devamı için yüklenecek günden önceki gün; devamı yoksa null */
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequestRef = useRef(0);
  /** Yüklü listenin hangi gün ve kişiye ait olduğu ("gün|kişi") */
  const [historyKey, setHistoryKey] = useState<string | null>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const load = useCallback(async (date?: string) => {
    const requestId = ++requestRef.current;
    setIsLoading(true);

    try {
      const [result, teams] = await Promise.all([
        fetchReports(date),
        fetchMyTeams(date).catch(() => null),
      ]);

      // Kullanıcı hızlıca başka bir güne geçtiyse eski cevabı yok say.
      if (requestId !== requestRef.current) return;

      setData(result);
      setTeamsData(teams);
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
        const [result, teams] = await Promise.all([
          fetchReports(viewedDate),
          fetchMyTeams(viewedDate).catch(() => null),
        ]);
        const current = dataRef.current;

        if (cancelled || !current || current.date !== result.date) return;

        // Ekip durumu (kim gönderdi) her kontrolde güncellenir.
        if (teams) setTeamsData(teams);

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

  const loadHistory = useCallback(
    /** before: seçili gün; cursor: devamı yükleniyorsa bir önceki sayfanın en eski günü */
    async (before: string, authorId: number | null, cursor: string | null) => {
      const requestId = ++historyRequestRef.current;
      setHistoryLoading(true);
      setHistoryError(null);

      try {
        const result = await fetchReportHistory({
          before: cursor ?? before,
          authorId,
        });
        // Gün ya da kişi değiştiyse eski cevabı yok say.
        if (requestId !== historyRequestRef.current) return;

        setHistory((current) =>
          cursor ? [...current, ...result.reports] : result.reports,
        );
        setHistoryCursor(result.nextBefore);
        setHistoryKey(`${before}|${authorId ?? ""}`);
      } catch (err) {
        if (requestId === historyRequestRef.current) {
          setHistoryError(
            err instanceof Error ? err.message : "Önceki raporlar yüklenemedi.",
          );
        }
      } finally {
        if (requestId === historyRequestRef.current) setHistoryLoading(false);
      }
    },
    [],
  );

  // Gün ya da seçili kişi değişince önceki raporlar baştan yüklenir.
  useEffect(() => {
    if (!viewedDate) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHistory([]);
    setHistoryCursor(null);
    void loadHistory(viewedDate, personId, null);
  }, [viewedDate, personId, loadHistory]);

  const teams = teamsData?.teams ?? [];
  const hasTeams = teams.length > 0;

  /** Seçili sekmedeki kişiler (aynı kişi birden fazla ekipteyse bir kez) */
  const members = useMemo(() => {
    const source =
      teamKey === ALL_TEAMS
        ? teams
        : teams.filter((team) => String(team.id) === teamKey);
    const map = new Map<number, MyTeamMember>();
    source.forEach((team) =>
      team.members.forEach((member) => map.set(member.id, member)),
    );
    return [...map.values()];
  }, [teams, teamKey]);

  /** Ekiplerimden birindeki kişiler (ekip dışı raporları bulmak için) */
  const teamMemberIds = useMemo(
    () =>
      new Set(teams.flatMap((team) => team.members.map((member) => member.id))),
    [teams],
  );

  /** Ekip, kişi, okunma ve arama filtreleri (günün listesi ve önceki raporlar için ortak) */
  const matchesFilters = useCallback(
    (report: TeamReport) => {
      const search = query.trim().toLocaleLowerCase("tr-TR");
      if (personId !== null && report.author.id !== personId) return false;
      if (teamKey === OTHER && teamMemberIds.has(report.author.id)) return false;
      if (
        teamKey !== ALL_TEAMS &&
        teamKey !== OTHER &&
        !reportInTeam(report, Number(teamKey))
      ) {
        return false;
      }
      if (filter === "unread" && report.isReadByMe) return false;
      if (filter === "read" && !report.isReadByMe) return false;
      if (filter === "important" && !report.isImportant) return false;
      if (!search) return true;

      const text =
        `${fullName(report.author)} ${report.title} ${htmlToPlainText(
          report.body,
        )} ${report.vehicle?.plate ?? ""}`.toLocaleLowerCase("tr-TR");

      return text.includes(search);
    },
    [query, filter, personId, teamKey, teamMemberIds],
  );

  /** Seçili sıralama (her gün kendi içinde sıralanır; önemli raporlar hep üstte) */
  const compareReports = useCallback(
    (a: TeamReport, b: TeamReport) => {
      const time = (report: TeamReport) => new Date(sentAtOf(report)).getTime();
      const flag = Number(!!b.isImportant) - Number(!!a.isImportant);
      if (flag !== 0) return flag;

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
    },
    [sort],
  );

  const visibleReports = useMemo(
    () => (data ? data.reports.filter(matchesFilters).sort(compareReports) : []),
    [data, matchesFilters, compareReports],
  );

  /** Önceki günlerin raporları, gün gün (günler yeniden eskiye) */
  const historyGroups = useMemo(() => {
    const groups: { date: string; reports: TeamReport[] }[] = [];
    for (const report of history) {
      if (!matchesFilters(report)) continue;
      const date = report.reportDate.slice(0, 10);
      const last = groups[groups.length - 1];
      if (last && last.date === date) last.reports.push(report);
      else groups.push({ date, reports: [report] });
    }
    groups.forEach((group) => group.reports.sort(compareReports));
    return groups;
  }, [history, matchesFilters, compareReports]);

  const historyMatchCount = historyGroups.reduce(
    (sum, group) => sum + group.reports.length,
    0,
  );

  /*
   * Filtre uygulanınca eşleşen eski rapor azsa, kullanıcı beklemesin diye
   * birkaç sayfa daha kendiliğinden yüklenir (her filtre değişiminde en fazla AUTO_PAGES).
   */
  const autoPagesRef = useRef(0);
  /** Devam bilgisi şu an görünen gün ve kişiye mi ait? (gün değişirken eskisi kullanılmasın) */
  const historyIsCurrent = historyKey === `${viewedDate}|${personId ?? ""}`;
  useEffect(() => {
    autoPagesRef.current = 0;
  }, [query, filter, teamKey, personId, viewedDate]);

  useEffect(() => {
    if (!viewedDate || !historyIsCurrent) return;
    if (historyLoading || historyError || !historyCursor) return;
    if (historyMatchCount >= HISTORY_MIN_VISIBLE) return;
    if (autoPagesRef.current >= AUTO_PAGES) return;

    autoPagesRef.current += 1;
    void loadHistory(viewedDate, personId, historyCursor);
  }, [
    viewedDate,
    personId,
    historyCursor,
    historyLoading,
    historyError,
    historyMatchCount,
    historyIsCurrent,
    loadHistory,
  ]);

  /* Listenin sonuna gelince devamı kendiliğinden yüklenir */
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = sentinelRef.current;
    if (!element || !viewedDate || !historyIsCurrent) return;
    if (!historyCursor || historyLoading || historyError) return;

    const observer = new IntersectionObserver(
      (items) => {
        if (items.some((item) => item.isIntersecting)) {
          void loadHistory(viewedDate, personId, historyCursor);
        }
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [
    viewedDate,
    personId,
    historyCursor,
    historyLoading,
    historyError,
    historyIsCurrent,
    loadHistory,
  ]);

  /** Ekiplerim dışından bana gönderilmiş raporlar var mı? ("Diğer" sekmesi) */
  const hasOtherReports =
    hasTeams &&
    [...(data?.reports ?? []), ...history].some(
      (report) => !teamMemberIds.has(report.author.id),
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
        <div className="grid gap-3 lg:grid-cols-[280px_1fr]">
          <div className="h-80 rounded-xl bg-card motion-safe:animate-pulse" />
          <div className="h-80 rounded-xl bg-card motion-safe:animate-pulse" />
        </div>
      </div>
    );
  }

  const selected =
    data.reports.find((report) => report.id === selectedId) ??
    history.find((report) => report.id === selectedId) ??
    null;
  const unreadCount = data.reports.filter(
    (report) => !report.isReadByMe,
  ).length;
  const isToday = data.date === data.today;
  const relative = relativeDayLabel(data.date, data.today);
  const hasNextUnread = data.reports.some(
    (report) => !report.isReadByMe && report.id !== selectedId,
  );

  // Özet: tam gün izinliler rapor yazması beklenenlere sayılmaz.
  const expected = members.filter((member) => !isFullDayLeave(member));
  const sentCount = expected.filter((member) => member.reportCount > 0).length;
  const percent =
    expected.length > 0 ? Math.round((sentCount / expected.length) * 100) : 0;
  const selectedPerson =
    members.find((member) => member.id === personId) ?? null;

  const teamTabs = [
    ...(teams.length > 1 ? [{ value: ALL_TEAMS, label: "Tümü" }] : []),
    ...teams.map((team) => ({ value: String(team.id), label: team.name })),
    ...(hasOtherReports ? [{ value: OTHER, label: "Diğer" }] : []),
  ];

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
              item.id === updated.id
                ? { ...updated, commentCount: item.commentCount }
                : item,
            ),
          }
          : current,
      );
      setHistory((current) =>
        current.map((item) =>
          item.id === updated.id
            ? { ...updated, commentCount: item.commentCount }
            : item,
        ),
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

  const emptyMessage =
    data.reports.length === 0
      ? isToday
        ? "Henüz rapor gelmedi. Geldikçe burada görünecek."
        : "Bu gün için gelen rapor yok."
      : selectedPerson
        ? selectedPerson.reportCount > 0
          ? `${fullName(selectedPerson)} rapor gönderdi ama sana göndermedi.`
          : `${fullName(selectedPerson)} bu gün rapor göndermedi.`
        : teamKey !== ALL_TEAMS
          ? "Bu ekipten sana gelen rapor yok."
          : "Aramana uygun rapor yok.";

  return (
    <div className="flex flex-col gap-2 sm:gap-3">

      {/* Üst bar: başlık + özet solda, tarih sağda */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-border pb-2 sm:gap-y-2 sm:pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight sm:text-xl">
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
            {hasTeams && (
              <>
                <span className="tabular-nums">
                  <span className="font-semibold">{sentCount}</span>
                  <span className="text-muted-foreground">
                    /{expected.length} kişi gönderdi
                  </span>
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
              </>
            )}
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

        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            aria-label="Önceki gün"
            onClick={() => void load(addDays(data.date, -1))}
            className="size-9 sm:size-8"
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
            className="size-9 sm:size-8"
          >
            <ChevronRight aria-hidden />
          </Button>
          {!isToday && (
            <Button
              variant="outline"
              onClick={() => void load()}
              className="h-9 px-3 sm:h-8"
            >
              Bugün
            </Button>
          )}
        </div>
      </header>

      <>
        {/* Ekip sekmeleri: yalnızca birden fazla seçenek varsa */}
        {teamTabs.length > 1 && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="hidden items-center gap-1.5 text-xs text-subtle sm:inline-flex">
              <Users className="size-3.5" aria-hidden />
              Ekip
            </span>
            <Segmented
              label="Ekip"
              value={teamKey}
              options={teamTabs}
              onChange={(value) => {
                setTeamKey(value);
                setPersonId(null);
              }}
            />
          </div>
        )}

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

        <div
          className={cn(
            "grid items-start gap-3",
            hasTeams && teamKey !== OTHER && "lg:grid-cols-[280px_minmax(0,1fr)]",
          )}
        >
          {/* Sol: ekip üyeleri ve durumları */}
          {hasTeams && teamKey !== OTHER && (
            <TeamPanel
              title={
                teamKey === ALL_TEAMS
                  ? "Tüm ekipler"
                  : (teamTabs.find((tab) => tab.value === teamKey)?.label ??
                    "Ekip")
              }
              members={members}
              selectedId={personId}
              isToday={isToday}
              onSelect={(id) => setPersonId((current) => (current === id ? null : id))}
            />
          )}

          {/* Sağ: raporlar */}
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex min-w-0 flex-1 basis-48 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:max-w-sm sm:min-w-[180px] sm:basis-auto">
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

              {selectedPerson && (
                <button
                  type="button"
                  onClick={() => setPersonId(null)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-teal-500/50 bg-teal-500/5 px-2.5 text-xs font-medium sm:h-8"
                >
                  {fullName(selectedPerson)}
                  <X className="size-3.5 text-subtle" aria-label="Kişi filtresini kaldır" />
                </button>
              )}

              {/* Telefonda yalnız simge (dokununca seçenekler açılır), arama kutusunun yanında */}
              <label
                title="Sıralama"
                className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-input bg-background text-xs focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:h-8 sm:w-auto sm:justify-start sm:pr-2 sm:pl-2.5"
              >
                <ArrowDownUp className="size-4 text-subtle sm:size-3.5" aria-hidden />
                <span className="sr-only">Sıralama</span>
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SortKey)}
                  className="absolute inset-0 cursor-pointer appearance-none bg-transparent font-medium opacity-0 outline-none sm:static sm:h-full sm:pr-5 sm:pl-1.5 sm:opacity-100"
                >
                  {SORTS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2 hidden size-3.5 text-subtle sm:block"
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
                {visibleReports.length + historyMatchCount} rapor
              </span>
            </div>

            {/*
              Tek zaman akışı: seçili gün en üstte, altında önceki günler.
              Her gün kendi başlığıyla; filtreler ve sıralama hepsinde aynı.
            */}
            <div
              aria-busy={isLoading}
              className={cn(
                "flex flex-col gap-3 transition-opacity",
                isLoading && "opacity-60",
              )}
            >
              {/*
                Seçili gün boşsa büyük kutu yerine yalnızca tek satırlık başlık:
                bugünse "henüz gelmedi", geçmiş bir günse hiç gösterilmez
                (önceki günler hemen başlar). Hiç rapor yoksa açıklama yazılır.
              */}
              {(visibleReports.length > 0 ||
                isToday ||
                (!historyLoading && !historyCursor && historyGroups.length === 0)) && (
                  <DayGroup
                    date={data.date}
                    today={data.today}
                    count={visibleReports.length}
                    emptyText={visibleReports.length === 0 ? emptyMessage : null}
                  >
                    {visibleReports.map((report) => (
                      <li key={report.id}>
                        <ReportRow
                          report={report}
                          now={now}
                          today={data.today}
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
                  </DayGroup>
                )}

              {historyGroups.map((group) => (
                <DayGroup
                  key={group.date}
                  date={group.date}
                  today={data.today}
                  count={group.reports.length}
                >
                  {group.reports.map((report) => (
                    <li key={report.id}>
                      <ReportRow
                        report={report}
                        now={now}
                        today={data.today}
                        isExpanded={expandedIds.has(report.id)}
                        isSelected={report.id === selectedId}
                        isNew={false}
                        newReplies={unreadReplies.get(report.id) ?? 0}
                        onToggle={() => toggleExpanded(report)}
                        onOpen={() => openReport(report)}
                        onReply={() => openReport(report, true)}
                      />
                    </li>
                  ))}
                </DayGroup>
              ))}

              {historyError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning"
                >
                  <CircleAlert className="size-4 shrink-0" aria-hidden />
                  <span>{historyError}</span>
                  <Button
                    variant="outline"
                    className="h-8 px-3"
                    onClick={() =>
                      void loadHistory(data.date, personId, historyCursor)
                    }
                  >
                    Tekrar dene
                  </Button>
                </div>
              )}

              {historyLoading && (
                <div
                  className="h-14 rounded-xl bg-card motion-safe:animate-pulse"
                  aria-label="Önceki raporlar yükleniyor"
                />
              )}

              {/* Görününce devamı yüklenir; düğme de yedek olarak durur */}
              <div ref={sentinelRef} aria-hidden />
              {!historyLoading && !historyError && historyCursor && (
                <Button
                  variant="outline"
                  className="h-10 self-center px-4 sm:h-8"
                  onClick={() =>
                    void loadHistory(data.date, personId, historyCursor)
                  }
                >
                  Daha eski raporları göster
                </Button>
              )}
              {!historyLoading &&
                !historyError &&
                !historyCursor &&
                (visibleReports.length > 0 || historyGroups.length > 0) && (
                  <p className="text-center text-xs text-subtle">
                    Daha eski rapor yok.
                  </p>
                )}
            </div>
          </div>
        </div>

      </>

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
                  recipients={selected.recipients.map((person) => ({
                    id: person.id,
                    fullName: `${person.firstName} ${person.lastName}`,
                  }))}
                />
              </div>
            </>
          )}
        </ReportDrawer>
      )}
    </div>
  );
}

/* ---------- Sol panel: ekip üyeleri ---------- */

function TeamPanel({
  title,
  members,
  selectedId,
  isToday,
  onSelect,
}: {
  /** Seçili birimin adı (ör. "Yazılım"); "Tümü" seçiliyse "Tüm ekipler" */
  title: string;
  members: MyTeamMember[];
  selectedId: number | null;
  isToday: boolean;
  onSelect: (id: number) => void;
}) {
  // Sıra: göndermeyenler, izinliler, gönderenler; her grup kendi içinde ada göre
  const rank = (member: MyTeamMember) =>
    isFullDayLeave(member) ? 1 : member.reportCount > 0 ? 2 : 0;
  const sorted = [...members].sort(
    (a, b) =>
      rank(a) - rank(b) || fullName(a).localeCompare(fullName(b), "tr"),
  );
  /*
    Telefonda liste raporların üstünde bütün ekranı kaplamasın: kapalı başlar,
    başlıkta özet görünür. Masaüstünde (lg) liste her zaman açıktır.
  */
  const [isOpen, setIsOpen] = useState(false);
  const onLeaveCount = members.filter(isFullDayLeave).length;
  const sentCount = members.filter(
    (member) => member.reportCount > 0 && !isFullDayLeave(member),
  ).length;
  const notSentCount = members.length - onLeaveCount - sentCount;
  const summary = [
    sentCount > 0 && `${sentCount} gönderdi`,
    notSentCount > 0 && `${notSentCount} göndermedi`,
    onLeaveCount > 0 && `${onLeaveCount} izinli`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      aria-label={title}
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-card lg:sticky lg:top-3"
    >
      <h2
        className={cn(
          "flex items-center justify-between gap-2 border-border text-xs font-semibold text-muted-foreground lg:border-b",
          isOpen && "border-b",
        )}
      >
        <button
          type="button"
          onClick={() => setIsOpen((current) => !current)}
          aria-expanded={isOpen}
          aria-controls="team-panel-list"
          className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:pointer-events-none lg:min-h-0"
        >
          <Users className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 shrink truncate">
            {title} ({members.length})
          </span>
          {summary && (
            <span className="min-w-0 truncate font-normal text-subtle lg:hidden">
              · {summary}
            </span>
          )}
          <ChevronDown
            className={cn(
              "ml-auto size-4 shrink-0 transition-transform lg:hidden",
              isOpen && "rotate-180",
            )}
            aria-hidden
          />
        </button>
        {selectedId !== null && (
          <button
            type="button"
            onClick={() => onSelect(selectedId)}
            className="shrink-0 px-3 py-2 font-medium text-teal-700 hover:underline dark:text-teal-300"
          >
            Tüm kişiler
          </button>
        )}
      </h2>

      {sorted.length === 0 ? (
        <p
          id="team-panel-list"
          className={cn(
            "px-3 py-6 text-sm text-muted-foreground lg:block",
            !isOpen && "hidden",
          )}
        >
          Bu ekipte üye yok.
        </p>
      ) : (
        <ul
          id="team-panel-list"
          className={cn(
            "max-h-[60vh] divide-y divide-border overflow-y-auto lg:block lg:max-h-[70vh]",
            !isOpen && "hidden",
          )}
        >
          {sorted.map((member) => (
            <li
              key={member.id}
              className={cn(
                "group flex items-center gap-2 px-3 py-1.5",
                member.id === selectedId && "bg-secondary/60",
              )}
            >
              <button
                type="button"
                onClick={() => {
                  onSelect(member.id);
                  setIsOpen(false);
                }}
                aria-pressed={member.id === selectedId}
                className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none"
              >
                <Avatar author={{ ...member, teams: [] }} size="xs" />
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate text-sm font-medium">
                    {fullName(member)}
                  </span>
                  <MemberStatus member={member} isToday={isToday} />
                </span>
              </button>

              <span className="flex shrink-0 items-center opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
                {member.phone && (
                  <a
                    href={`tel:${member.phone}`}
                    aria-label={`${fullName(member)} kişisini ara`}
                    title={member.phone}
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <Phone className="size-3.5" aria-hidden />
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MemberStatus({
  member,
  isToday,
}: {
  member: MyTeamMember;
  isToday: boolean;
}) {
  const leave = member.leave;

  return (
    <span className="flex flex-wrap items-center gap-1 text-[11px]">
      {member.reportCount > 0 ? (
        <span className="font-medium text-emerald-700 tabular-nums dark:text-emerald-300">
          ✓ {formatTime(member.lastSubmittedAt!)}
          {member.reportCount > 1 && ` · ${member.reportCount} rapor`}
        </span>
      ) : !isFullDayLeave(member) ? (
        <span className="font-medium text-warning">
          {isToday ? "Henüz göndermedi" : "Göndermedi"}
        </span>
      ) : null}
      {leave && (
        // Listede yalnızca "İzinli"; izin türü ve açıklama üzerine gelince görünür
        <span
          className="cursor-help rounded bg-sky-500/10 px-1 font-medium text-sky-700 dark:text-sky-300"
          title={[leaveLabel(leave), leave.note].filter(Boolean).join(" · ")}
        >
          İzinli
        </span>
      )}
    </span>
  );
}

function Avatar({
  author,
  size = "md",
}: {
  author: ReportAuthor;
  size?: "xs" | "sm" | "md";
}) {
  // Profil fotoğrafı, yoksa cinsiyet avatarı; o da yoksa renkli baş harfler
  return (
    <PersonAvatar
      person={{ id: author.id, firstName: author.firstName, lastName: author.lastName }}
      className={cn(
        size === "md" && "size-8 text-[11px]",
        size === "sm" && "size-7 text-[11px]",
        size === "xs" && "size-6 text-[10px]",
        AVATAR_COLORS[author.id % AVATAR_COLORS.length],
      )}
    />
  );
}


/** Bir günün raporları: başlık (tarih · göreli gün · sayı) ve liste */
function DayGroup({
  date,
  today,
  count,
  emptyText,
  children,
}: {
  date: string;
  today: string;
  count: number;
  /** Gün boşsa başlığın yanında tek satır açıklama (büyük boş kutu yerine) */
  emptyText?: string | null;
  children: React.ReactNode;
}) {
  const label = relativeDayLabel(date, today);

  return (
    <section aria-label={formatDayLong(date)} className="flex flex-col gap-1">
      <h2 className="flex flex-wrap items-baseline gap-x-1.5 px-1 text-xs font-semibold text-foreground">
        {formatDayLong(date)}
        {label ? (
          <span className="font-normal text-subtle">· {label}</span>
        ) : null}
        {count > 0 ? (
          <span className="font-normal text-subtle tabular-nums">
            · {count} rapor
          </span>
        ) : emptyText ? (
          <span className="font-normal text-subtle">· {emptyText}</span>
        ) : null}
      </h2>
      {count > 0 && (
        <ul
          aria-label={`${formatDayLong(date)} raporları`}
          className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
        >
          {children}
        </ul>
      )}
    </section>
  );
}

/**
 * Uzun rapor satırı: solda kişi ve meta bilgiler, sağda başlık ve
 * yerinde yumuşakça açılan içerik önizlemesi.
 */
function ReportRow({
  report,
  now,
  today,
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
  /** Bugünün tarihi (YYYY-AA-GG): başka yılın raporlarında yıl da yazılır */
  today?: string;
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
        "group relative grid w-full cursor-pointer gap-x-5 gap-y-0.5 px-3 py-1.5 transition-colors sm:px-4 hover:bg-secondary/30 md:grid-cols-[200px_minmax(0,1fr)]",
        isUnread && "bg-teal-500/[0.03]",
        isExpanded && "bg-secondary/20",
        isSelected && "bg-secondary/60",
      )}
    >
      <span
        className={cn(
          "absolute inset-y-0 left-0 w-[3px] transition-colors",
          report.isImportant
            ? "bg-violet-500"
            : isUnread
              ? "bg-teal-500"
              : isExpanded
                ? "bg-border"
                : "bg-transparent",
        )}
        aria-hidden
      />

      {/* Sol sütun: kişi + meta. Telefonda sağdaki düğmeler bu satırların yanına çıkar. */}
      <div className="flex min-w-0 items-start gap-2 pr-28 md:pr-0">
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
            {/* Raporun günü + gönderildiği saat: "20 Kas 18:50" */}
            <time
              dateTime={sentAt}
              title={`${formatDayLong(report.reportDate)} · ${formatTime(sentAt)} (${rel})`}
              className="shrink-0 text-xs text-subtle tabular-nums"
            >
              {shortDate(report.reportDate, today)} {formatTime(sentAt)}
            </time>
          </span>

          {/* Durum rozetleri: isim ve saatle aynı hizada, sıkı */}
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {report.isImportant && (
              <span className="inline-flex items-center gap-1 rounded bg-violet-500/15 px-1.5 py-px text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                <Flag className="size-3 fill-current" aria-hidden />
                Önemli
              </span>
            )}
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
            {/* Raporda yazışma varsa (yeni cevap olmasa da) belli olsun */}
            {newReplies === 0 && (report.commentCount ?? 0) > 0 && (
              <span
                title="Bu raporda yazışma var"
                // Telefonda sayı zaten yanıt düğmesinde görünüyor
                className="hidden items-center gap-1 rounded border md:inline-flex border-teal-500/40 bg-teal-500/10 px-1.5 py-px text-[11px] font-medium text-teal-700 tabular-nums dark:text-teal-300"
              >
                <MessageSquare className="size-3" aria-hidden />
                {report.commentCount} mesaj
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
              "line-clamp-2 min-w-0 text-sm leading-5 break-words md:line-clamp-none md:truncate",
              isUnread ? "font-semibold text-foreground" : "font-medium",
            )}
          >
            {report.title}
          </h3>
          <div className="absolute top-1.5 right-2 flex shrink-0 items-center gap-1 md:static md:-my-0.5">
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground opacity-100 transition-[opacity,color,background-color] hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7 md:opacity-0 md:group-hover:opacity-100"
            >
              <Maximize2 className="size-3.5" aria-hidden />
              <span className="sr-only md:not-sr-only">Detay</span>
            </button>
            {/* Her zaman görünür: raporu yazan kişiye cevap */}
            <button
              type="button"
              onClick={onReply}
              aria-label={
                (report.commentCount ?? 0) > 0
                  ? `Yazışma (${report.commentCount})`
                  : "Cevapla"
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-teal-500/40 bg-teal-500/10 px-2 text-xs font-medium sm:px-2.5 text-teal-700 transition-colors hover:bg-teal-500/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-7 dark:text-teal-300"
            >
              <MessageSquare className="size-3.5" aria-hidden />
              {/* Telefonda kısa: mesaj sayısı ya da "Cevapla" */}
              <span aria-hidden>
                {(report.commentCount ?? 0) > 0 ? (
                  <>
                    <span className="md:hidden">{report.commentCount}</span>
                    <span className="hidden md:inline">
                      Yazışma ({report.commentCount})
                    </span>
                  </>
                ) : (
                  "Cevapla"
                )}
              </span>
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
                className="-ml-1.5 inline-flex h-7 w-fit items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-teal-700 transition-colors hover:bg-teal-500/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-5 dark:text-teal-300"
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

export type LeaveAction = {
  title: string;
  message: string;
  confirmLabel: string;
  askReason?: boolean;
  onConfirm: (reason?: string) => Promise<void>;
};

export function LeaveConfirmDialog({
  action,
  onClose,
}: {
  action: LeaveAction | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const busyRef = useRef(false);
  const titleId = useId();

  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (action && !dialog.open) dialog.showModal();
    if (!action && dialog.open) dialog.close();
  }, [action]);

  function close() {
    if (busyRef.current) return;
    setReason("");
    setError(null);
    onClose();
  }

  async function submit() {
    if (!action || busyRef.current) return;

    busyRef.current = true;
    setBusy(true);
    setError(null);

    try {
      await action.onConfirm(reason.trim() || undefined);
      busyRef.current = false;
      close();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "İşlem tamamlanamadı.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      className="m-auto w-[calc(100%-32px)] max-w-md rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/40"
    >
      <h2 id={titleId} className="text-lg font-semibold">
        {action?.title}
      </h2>

      <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">
        {action?.message}
      </p>

      {action?.askReason && (
        <label className="mt-4 flex flex-col gap-2 text-sm">
          Ret nedeni (isteğe bağlı)
          <textarea
            rows={3}
            maxLength={2000}
            value={reason}
            disabled={busy}
            onChange={(event) => setReason(event.target.value)}
            className="w-full rounded-lg border border-input bg-background p-3"
          />
        </label>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="mt-6 flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={close}
          autoFocus
        >
          Vazgeç
        </Button>

        <Button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
        >
          {busy ? "İşleniyor…" : action?.confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}