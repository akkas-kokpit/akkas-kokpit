"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileWarning,
  Hourglass,
  Inbox,
  LayoutGrid,
  List,
  Loader2,
  PartyPopper,
  Sun,
  Users,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { addDays, formatDayLong } from "@/lib/daily-entries";
import {
  decideLeave,
  deleteLeave,
  downloadLeaveReport,
  fetchHolidays,
  fetchLeaves,
  LEAVE_STATUS_LABELS,
  LEAVE_TYPES,
  LEAVES_CHANGED_EVENT,
  leaveDateRange,
  markLeaveInfoSeen,
  leaveDuration,
  leaveTypeLabel,
  leaveTypeFullLabel,
  missingDocument,
  resolveAttendance,
  type LeaveHoliday,
  type LeaveList,
  type LeaveListItem,
  type LeaveStatus,
  type LeaveType,
} from "@/lib/my-teams";
import { cn } from "@/lib/utils";

import { LeaveFiles } from "@/app/(dashboard)/_components/leave-files";

import { LeaveConfirmDialog, type LeaveAction } from "./reports-screen";

/* ---------- Yardımcılar ---------- */

/** Görünüm sekmeleri */
const VIEW_TABS = [
  { value: "list", label: "Liste", icon: List },
  { value: "teams", label: "Ekiplere göre", icon: LayoutGrid },
  { value: "calendar", label: "Takvim", icon: CalendarDays },
] as const;

type RangeKey = "week" | "month" | "next30" | "custom";

const RANGES: { value: RangeKey; label: string }[] = [
  { value: "week", label: "Bu hafta" },
  { value: "month", label: "Bu ay" },
  { value: "next30", label: "Önümüzdeki 30 gün" },
  { value: "custom", label: "Tarih seç" },
];

type StatusFilter = "all" | "waiting" | "approved" | "closed";

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Tüm durumlar" },
  { value: "waiting", label: "Bekleyen" },
  { value: "approved", label: "Onaylanan" },
  { value: "closed", label: "Reddedilen / iptal" },
];

const STATUS_STYLES: Record<LeaveStatus, string> = {
  PENDING: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  MANAGER_APPROVED: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  APPROVED: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  REJECTED: "bg-destructive/10 text-destructive",
  CANCELLED: "bg-secondary text-muted-foreground",
};

function todayInIstanbul(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
  }).format(new Date());
}

function rangeOf(key: RangeKey, today: string): { from: string; to: string } {
  const date = new Date(`${today}T12:00:00`);

  if (key === "week") {
    const weekday = (date.getDay() + 6) % 7;
    const from = addDays(today, -weekday);
    return { from, to: addDays(from, 6) };
  }

  if (key === "month") {
    const year = date.getFullYear();
    const month = date.getMonth();
    const pad = (n: number) => String(n).padStart(2, "0");
    const last = new Date(year, month + 1, 0).getDate();
    return {
      from: `${year}-${pad(month + 1)}-01`,
      to: `${year}-${pad(month + 1)}-${pad(last)}`,
    };
  }

  return { from: today, to: addDays(today, 29) };
}

/** "2026-11" → o ayın ilk ve son günü */
function monthRange(month: string): { from: string; to: string } {
  const [year, m] = month.split("-").map(Number);
  const last = new Date(year, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split("-").map(Number);
  const date = new Date(year, m - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(month: string): string {
  return new Date(`${month}-01T12:00:00`).toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
  });
}

function personName(leave: LeaveListItem): string {
  return `${leave.person.firstName} ${leave.person.lastName}`;
}

function initialsOf(leave: LeaveListItem): string {
  return `${leave.person.firstName.charAt(0)}${leave.person.lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

/** Ekip renkleri: her ekip kendi kimliğine göre hep aynı rengi alır */
const TEAM_COLORS = [
  "#0d9488", // turkuaz
  "#2563eb", // mavi
  "#d97706", // turuncu
  "#7c3aed", // mor
  "#db2777", // pembe
  "#16a34a", // yeşil
  "#dc2626", // kırmızı
  "#0891b2", // camgöbeği
  "#ca8a04", // hardal
  "#4f46e5", // lacivert
  "#c026d3", // fuşya
  "#65a30d", // fıstık yeşili
];
const NO_TEAM_COLOR = "#64748b";

function primaryTeam(leave: LeaveListItem): { id: number; name: string } | null {
  return leave.teams.find((team) => team.id > 0) ?? null;
}

function teamColor(teamId: number | null | undefined): string {
  if (!teamId || teamId <= 0) return NO_TEAM_COLOR;
  return TEAM_COLORS[(teamId - 1) % TEAM_COLORS.length];
}

function teamNames(leave: LeaveListItem): string {
  return leave.teams
    .filter((team) => team.id > 0)
    .map((team) => team.name)
    .join(", ");
}

function formatDays(days: number): string {
  return days.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
}

function matchesStatus(leave: LeaveListItem, filter: StatusFilter): boolean {
  if (filter === "waiting")
    return leave.status === "PENDING" || leave.status === "MANAGER_APPROVED";
  if (filter === "approved") return leave.status === "APPROVED";
  if (filter === "closed")
    return leave.status === "REJECTED" || leave.status === "CANCELLED";
  return true;
}

type CardKey = "pending" | "today" | "approved" | "people";

const CARD_FILTER_LABELS: Record<Exclude<CardKey, "pending">, string> = {
  today: "Bugün izinde olanlar",
  approved: "Onaylı izinler",
  people: "Onaylı izni olan kişiler",
};

/* ---------- Sayfa ---------- */

/**
 * İzin talepleri (yöneticiler ve son onay yetkisi olanlar):
 * onay bekleyen talepler, bugün izinde olanlar ve ekibin izin listesi.
 */
/**
 * İzin sayfaları (aynı ekran, iki kapsam):
 * - team (İzin Talepleri): yöneticinin ekibi; onay bekleyenler, PDKS uyuşmazlıkları,
 *   ekip izinleri. İK'nın son onayına düşen talepler de burada görünür.
 * - all (Tüm İzinler): yalnızca İK (leaves:approve); şirketteki herkesin izinleri.
 *   Onay işleri burada değil, İzin Talepleri'nde.
 */
export function LeaveRequestsScreen({
  scope = "team",
}: {
  scope?: "team" | "all";
} = {}) {
  const isAllPage = scope === "all";
  const [today] = useState(todayInIstanbul);
  const [rangeKey, setRangeKey] = useState<RangeKey>("month");
  const [custom, setCustom] = useState(() => rangeOf("month", todayInIstanbul()));
  const [typeFilter, setTypeFilter] = useState<LeaveType | "all">("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  /** Tablo sırası: en yeni (güncel) izin en üstte ya da en eski en üstte */
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  /** Ekip izinleri görünümü: düz liste ya da ekiplere göre gruplu */
  const [viewMode, setViewMode] = useState<"list" | "teams" | "calendar">(
    // Tüm İzinler kişi adlarıyla aylık takvimle açılır
    isAllPage ? "calendar" : "list",
  );
  /** Takvim görünümünde gösterilen ay (YYYY-AA) ve seçili gün */
  const [calMonth, setCalMonth] = useState(() => todayInIstanbul().slice(0, 7));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [data, setData] = useState<LeaveList | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  async function exportExcel() {
    setIsExporting(true);
    try {
      await downloadLeaveReport();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rapor indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  }
  const [action, setAction] = useState<LeaveAction | null>(null);
  /** "Bugün izinde" kartına basınca tablo yalnızca bugün izinde olanları gösterir */
  const [onlyToday, setOnlyToday] = useState(false);
  /** Hangi özet kartı seçili (vurgulamak için) */
  const [activeCard, setActiveCard] = useState<CardKey | null>(null);
  const pendingRef = useRef<HTMLElement>(null);
  const tableRef = useRef<HTMLElement>(null);

  const range =
    viewMode === "calendar"
      ? monthRange(calMonth)
      : rangeKey === "custom"
        ? custom
        : rangeOf(rangeKey, today);

  const load = useCallback(async (from: string, to: string) => {
    setIsLoading(true);
    try {
      setData(await fetchLeaves(from, to, scope));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "İzinler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, [scope]);

  // Sayfa açıldı: "X izinli" bildirimleri görüldü sayılır
  // (İK için Tüm İzinler, yönetici için İzin Talepleri)
  useEffect(() => {
    void markLeaveInfoSeen(isAllPage ? "all" : "team").catch(() => {});
  }, [isAllPage]);

  useEffect(() => {
    if (!range.from || !range.to || range.from > range.to) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(range.from, range.to);
    const reload = () => void load(range.from, range.to);
    window.addEventListener(LEAVES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(LEAVES_CHANGED_EVENT, reload);
  }, [load, range.from, range.to]);

  const leaves = useMemo(() => data?.leaves ?? [], [data]);
  const pending = data?.pending ?? [];
  const conflicts = data?.attendanceConflicts ?? [];

  const teamOptions = useMemo(() => {
    const map = new Map<number, string>();
    leaves.forEach((leave) =>
      leave.teams.forEach((team) => {
        if (team.id > 0) map.set(team.id, team.name);
      }),
    );
    return [...map]
      .map(([id, name]) => ({ value: String(id), label: name }))
      .sort((a, b) => a.label.localeCompare(b.label, "tr"));
  }, [leaves]);

  const filtered = leaves.filter(
    (leave) =>
      (!onlyToday ||
        (leave.status === "APPROVED" &&
          leave.startDate <= today &&
          leave.endDate >= today)) &&
      matchesStatus(leave, statusFilter) &&
      (typeFilter === "all" || leave.type === typeFilter) &&
      (teamFilter === "all" ||
        leave.teams.some((team) => String(team.id) === teamFilter)),
  );

  // Tarihe göre sırala; aynı gündekilerde son girilen önce/sonra
  const visible = [...filtered].sort((a, b) => {
    const diff =
      a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate) || a.id - b.id;
    return sortOrder === "newest" ? -diff : diff;
  });

  const approvedInRange = leaves.filter((leave) => leave.status === "APPROVED");
  const onLeaveToday = approvedInRange.filter(
    (leave) => leave.startDate <= today && leave.endDate >= today,
  );
  const approvedDays = approvedInRange.reduce(
    (sum, leave) => sum + leave.workDays,
    0,
  );
  const peopleOnLeave = new Set(approvedInRange.map((leave) => leave.person.id))
    .size;

  /** Özet kartına basınca ilgili kayıtları getir ve oraya kaydır */
  function openCard(card: CardKey) {
    if (activeCard === card) {
      clearCardFilter();
      return;
    }
    setActiveCard(card);

    if (card === "pending") {
      setOnlyToday(false);
      pendingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    setTypeFilter("all");
    setTeamFilter("all");
    if (card === "today") {
      setOnlyToday(true);
      setStatusFilter("approved");
    } else {
      setOnlyToday(false);
      setStatusFilter("approved");
    }
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function clearCardFilter() {
    setActiveCard(null);
    setOnlyToday(false);
    setStatusFilter("all");
  }

  /** Bir günü takvimde aç: o gün kimin izinli olduğu altta listelenir */
  function showOnCalendar(day: string) {
    setViewMode("calendar");
    setCalMonth(day.slice(0, 7));
    setSelectedDay(day);
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function askDecision(leave: LeaveListItem, approve: boolean) {
    setAction({
      title: approve ? "İzin talebini onayla" : "İzin talebini reddet",
      message:
        `${personName(leave)}\n${leaveDateRange(leave)} · ${leaveDuration(leave)} · ${leaveTypeLabel(leave.type)}\n\n` +
        (approve
          ? "Onayınızla izin kesinleşecek. Onaylıyor musunuz?"
          : "Bu izin talebini reddetmek istiyor musunuz?"),
      confirmLabel: approve ? "Onayla" : "Talebi reddet",
      askReason: !approve,
      onConfirm: async (reason) => {
        await decideLeave(leave.id, approve, reason);
        await load(range.from, range.to);
      },
    });
  }

  function askCancel(leave: LeaveListItem) {
    setAction({
      title: "İzni iptal et",
      message:
        `${personName(leave)} · ${leaveDateRange(leave)}\n\n` +
        "Bu izin iptal edilsin mi? Kayıt silinmez, “İptal edildi” olarak kalır.",
      confirmLabel: "İzni iptal et",
      onConfirm: async () => {
        await deleteLeave(leave.id);
        await load(range.from, range.to);
      },
    });
  }

  function askAttendance(leave: LeaveListItem, decision: "VALID" | "WORKED") {
    setAction({
      title: decision === "VALID" ? "İzin geçerli sayılsın" : "Çalıştı, izni iptal et",
      message:
        `${personName(leave)}\n${leaveDateRange(leave)} · ${leaveDuration(leave)} · ${leaveTypeLabel(leave.type)}\n` +
        `${leave.attendanceDetail ?? ""}\n\n` +
        (decision === "VALID"
          ? "İzin geçerli sayılacak ve yıllık izinden düşülecek; çalışana bildirim gidecek."
          : "İzin iptal edilecek, gün yıllık izinden düşülmeyecek; çalışana bildirim gidecek."),
      confirmLabel: decision === "VALID" ? "İzin geçerli" : "İzni iptal et",
      onConfirm: async () => {
        await resolveAttendance(leave.id, decision);
        await load(range.from, range.to);
      },
    });
  }

  const noAccess = data !== null && !data.canManage && pending.length === 0;

  const fieldClass =
    "h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="person-card-scale page-fit flex flex-col gap-4 sm:gap-6 lg:gap-2.5 lg:overflow-y-auto lg:p-px">
      <LeaveConfirmDialog action={action} onClose={() => setAction(null)} />

      <PageHeader
        compact
        title={isAllPage ? "Tüm izinler" : "İzin talepleri"}
        description={
          isAllPage
            ? "Şirketteki herkesin izinleri: kim ne zaman izinli, listede, ekiplere göre ya da takvimde."
            : "Ekibinin izin taleplerini onayla, kimin ne zaman izinde olduğunu gör."
        }
        actions={
          data?.canManage && (
            <Button
              type="button"
              variant="outline"
              className="gap-1.5"
              disabled={isExporting}
              onClick={() => void exportExcel()}
              title="Her çalışan için kalan, kullanılan, planlanan yıllık izin ve mazeret hakları"
            >
              {isExporting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Download className="size-4" aria-hidden />
              )}
              <span className="sm:hidden">Excel</span>
              <span className="hidden sm:inline">Excel&apos;e aktar</span>
            </Button>
          )
        }
      />

      {error && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {noAccess ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card px-4 py-16 text-center">
          <Users className="size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">Yönettiğin bir ekip yok</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Bir ekibin yöneticisi olduğunda ekibinin izin talepleri burada görünür.
            {data?.canSeeAll && " Şirketteki herkesin izinleri Tüm İzinler sayfasında."}
          </p>
        </div>
      ) : (
        <>
          {/* Özet kartları */}
          <section
            aria-label="Özet"
            className={cn(
              "grid gap-2 sm:gap-3",
              isAllPage ? "grid-cols-3" : "grid-cols-2 xl:grid-cols-4",
            )}
          >
            {!isAllPage && (
            <StatCard
              compact
              active={activeCard === "pending"}
              onClick={() => openCard("pending")}
              icon={Hourglass}
              tone="amber"
              label="Onayını bekleyen"
              value={data ? String(pending.length) : "…"}
              hint={pending.length > 0 ? "Aşağıdan onayla ya da reddet" : "Bekleyen talep yok"}
            />
            )}
            <StatCard
              compact
              active={activeCard === "today"}
              onClick={() => openCard("today")}
              icon={Sun}
              tone="sky"
              label="Bugün izinde"
              value={data ? String(onLeaveToday.length) : "…"}
              hint={formatDayLong(today)}
            />
            <StatCard
              compact
              active={activeCard === "approved"}
              onClick={() => openCard("approved")}
              icon={CalendarDays}
              tone="teal"
              label="Onaylı izin (seçili dönem)"
              value={data ? `${formatDays(approvedDays)} gün` : "…"}
              hint="Hafta sonları sayılmaz"
            />
            <StatCard
              compact
              active={activeCard === "people"}
              onClick={() => openCard("people")}
              icon={Users}
              tone="violet"
              label="İzin alan kişi (seçili dönem)"
              value={data ? String(peopleOnLeave) : "…"}
              hint="Onaylı izni olanlar"
            />
          </section>

          {/* Onayını bekleyenler (yalnızca İzin Talepleri) */}
          {!isAllPage && (
          // Bilgisayarda bekleyen yoksa yer kaplamaz (üstteki kart zaten söylüyor)
          <section
            ref={pendingRef}
            className={cn(
              "flex scroll-mt-4 flex-col gap-3 lg:shrink-0 lg:gap-1.5",
              pending.length === 0 && "lg:hidden",
            )}
          >
            <SectionTitle
              title="Onayını bekleyenler"
              count={pending.length}
              tone="amber"
            />
            {pending.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
                <span className="flex size-7 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <PartyPopper className="size-3.5" aria-hidden />
                </span>
                Şu an onayını bekleyen izin talebi yok.
              </div>
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-amber-500/40 bg-card lg:max-h-[24dvh] lg:overflow-y-auto">
                {pending.map((leave) => (
                  <PendingRow
                    key={leave.id}
                    leave={leave}
                    onApprove={() => askDecision(leave, true)}
                    onReject={() => askDecision(leave, false)}
                    onShowDay={() => showOnCalendar(leave.startDate)}
                  />
                ))}
              </ul>
            )}
          </section>

          )}

          {/* İzinliyken PDKS kaydı çıkanlar (yalnızca İzin Talepleri) */}
          {!isAllPage && conflicts.length > 0 && (
            <section className="flex flex-col gap-3 lg:shrink-0 lg:gap-1.5">
              <SectionTitle
                title="İzinliyken PDKS kaydı olanlar"
                count={conflicts.length}
                tone="amber"
              />
              <p className="-mt-1 text-xs text-muted-foreground">
                İzinli görünen günde giriş ya da uzaktan mesai kaydı bulundu. Karar verilene kadar
                izin yıllık izinden düşülmez.
              </p>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-amber-500/40 bg-card lg:max-h-[24dvh] lg:overflow-y-auto">
                {conflicts.map((leave) => (
                  <li
                    key={leave.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 text-sm"
                  >
                    <span className="min-w-[140px] font-medium">{personName(leave)}</span>
                    <span className="whitespace-nowrap tabular-nums">{leaveDateRange(leave)}</span>
                    <span className="text-xs text-muted-foreground">
                      {leaveDuration(leave)} · {leaveTypeLabel(leave.type)}
                    </span>
                    <span className="ml-auto flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => askAttendance(leave, "WORKED")}
                      >
                        Çalıştı, izni iptal et
                      </Button>
                      <Button type="button" size="sm" onClick={() => askAttendance(leave, "VALID")}>
                        İzin geçerli
                      </Button>
                    </span>
                    {leave.attendanceDetail && (
                      <span className="basis-full text-xs text-amber-800 dark:text-amber-200">
                        {leave.attendanceDetail}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Bugün izinde (Tüm İzinler'de yok: üstteki kart ve takvim yeterli) */}
          {!isAllPage && onLeaveToday.length > 0 && (
            <section className="flex flex-col gap-3 lg:shrink-0 lg:flex-row lg:items-start">
              <SectionTitle title="Bugün izinde" count={onLeaveToday.length} tone="sky" />
              <ul className="flex flex-wrap gap-2 lg:max-h-16 lg:flex-1 lg:gap-1.5 lg:overflow-y-auto">
                {onLeaveToday.map((leave) => (
                  <li
                    key={leave.id}
                    className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pr-3 pl-1"
                  >
                    <Initials leave={leave} size="sm" />
                    <span className="text-sm font-medium">{personName(leave)}</span>
                    <span className="text-xs text-muted-foreground">
                      {leaveTypeLabel(leave.type)} · {leaveDuration(leave)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Ekip izinleri */}
          <section
            ref={tableRef}
            className={cn(
              "flex scroll-mt-4 flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 lg:min-h-[240px] lg:gap-2 lg:p-3",
              // Takvim kalan yüksekliği doldurur; liste kısaysa kutu uzamaz
              viewMode === "calendar" && "lg:flex-1",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <CalendarRange className="size-4 text-muted-foreground" aria-hidden />
                {isAllPage ? "Tüm çalışanların izinleri" : "Ekip izinleri"}
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatDayLong(range.from)} – {formatDayLong(range.to)}
                </span>
                <div
                  role="tablist"
                  aria-label="Görünüm"
                  className="flex gap-1 rounded-lg bg-secondary/60 p-1"
                >
                  {VIEW_TABS.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      role="tab"
                      aria-selected={viewMode === item.value}
                      onClick={() => setViewMode(item.value)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        viewMode === item.value
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <item.icon className="size-3.5" aria-hidden />
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {activeCard && activeCard !== "pending" && (
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/10 py-1 pr-1 pl-3 text-xs font-medium text-teal-800 dark:text-teal-200">
                  {CARD_FILTER_LABELS[activeCard]}
                  <button
                    type="button"
                    onClick={clearCardFilter}
                    aria-label="Süzgeci kaldır"
                    className="flex size-5 items-center justify-center rounded-full hover:bg-teal-500/20"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                </span>
              </div>
            )}

            {/* Süzgeçler */}
            <div className="flex flex-wrap items-center gap-2">
              {viewMode === "calendar" ? (
                <div className="flex items-center gap-1 rounded-lg bg-secondary/60 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCalMonth(shiftMonth(calMonth, -1));
                      setSelectedDay(null);
                    }}
                    aria-label="Önceki ay"
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
                  >
                    <ChevronLeft className="size-4" aria-hidden />
                  </button>
                  <span className="min-w-[110px] text-center text-xs font-semibold capitalize">
                    {monthLabel(calMonth)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCalMonth(shiftMonth(calMonth, 1));
                      setSelectedDay(null);
                    }}
                    aria-label="Sonraki ay"
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
                  >
                    <ChevronRight className="size-4" aria-hidden />
                  </button>
                </div>
              ) : (
              <div
                role="tablist"
                aria-label="Tarih aralığı"
                className="flex flex-wrap gap-1 rounded-lg bg-secondary/60 p-1"
              >
                {RANGES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    role="tab"
                    aria-selected={rangeKey === item.value}
                    onClick={() => {
                      if (item.value === "custom") setCustom(range);
                      setRangeKey(item.value);
                    }}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      rangeKey === item.value
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              )}

              {viewMode !== "calendar" && rangeKey === "custom" && (
                <span className="flex items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    aria-label="Başlangıç"
                    value={custom.from}
                    onChange={(event) =>
                      setCustom((current) => ({ ...current, from: event.target.value }))
                    }
                    className={fieldClass}
                  />
                  –
                  <input
                    type="date"
                    aria-label="Bitiş"
                    min={custom.from}
                    value={custom.to}
                    onChange={(event) =>
                      setCustom((current) => ({ ...current, to: event.target.value }))
                    }
                    className={fieldClass}
                  />
                </span>
              )}

              <div className="ml-auto flex flex-wrap gap-2">
                <select
                  aria-label="Sıralama"
                  value={sortOrder}
                  onChange={(event) =>
                    setSortOrder(event.target.value as "newest" | "oldest")
                  }
                  className={fieldClass}
                >
                  <option value="newest">En yeni üstte</option>
                  <option value="oldest">En eski üstte</option>
                </select>
                <select
                  aria-label="Durum"
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value as StatusFilter);
                    setActiveCard(null);
                    setOnlyToday(false);
                  }}
                  className={fieldClass}
                >
                  {STATUS_FILTERS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="İzin türü"
                  value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value as LeaveType | "all")}
                  className={fieldClass}
                >
                  <option value="all">Tüm türler</option>
                  {LEAVE_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                {teamOptions.length > 1 && (
                  <select
                    aria-label="Ekip"
                    value={teamFilter}
                    onChange={(event) => setTeamFilter(event.target.value)}
                    className={fieldClass}
                  >
                    <option value="all">Tüm ekipler</option>
                    {teamOptions.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {viewMode === "calendar" ? (
              <LeaveCalendar
                showNames={isAllPage}
                month={calMonth}
                today={today}
                leaves={visible}
                selectedDay={selectedDay}
                onSelectDay={setSelectedDay}
              />
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
                <Inbox className="size-7" aria-hidden />
                {isLoading ? "Yükleniyor..." : "Bu dönemde izin kaydı yok."}
              </div>
            ) : viewMode === "teams" ? (
              <TeamGroups leaves={visible} today={today} />
            ) : (
              <div
                className={cn(
                  "overflow-x-auto rounded-xl border border-border transition-opacity lg:relative lg:min-h-0 lg:overflow-y-auto",
                  isLoading && "opacity-60",
                )}
              >
                <table className="w-full min-w-[760px] text-sm lg:[&_td]:py-1 lg:[&_th]:py-1.5">
                  <thead className="bg-secondary/40 text-left text-xs text-muted-foreground lg:sticky lg:top-0 lg:z-10 lg:bg-secondary">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Kişi</th>
                      <th className="px-3 py-2.5 font-medium">Tarih</th>
                      <th className="px-3 py-2.5 font-medium">Süre</th>
                      <th className="px-3 py-2.5 font-medium">Tür</th>
                      <th className="px-3 py-2.5 font-medium">Durum</th>
                      <th className="px-3 py-2.5 font-medium">Onaylayan</th>
                      <th className="w-10" aria-label="İşlem" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visible.map((leave) => {
                      const isClosed =
                        leave.status === "CANCELLED" || leave.status === "REJECTED";
                      const isToday =
                        leave.status === "APPROVED" &&
                        leave.startDate <= today &&
                        leave.endDate >= today;
                      return (
                        <tr
                          key={leave.id}
                          className={cn(
                            "transition-colors hover:bg-secondary/30",
                            isClosed && "opacity-60",
                          )}
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <Initials leave={leave} size="sm" />
                              <div className="flex min-w-0 flex-col leading-tight">
                                <span className="font-medium whitespace-nowrap">
                                  {personName(leave)}
                                </span>
                                {teamNames(leave) && (
                                  <span className="truncate text-xs text-muted-foreground">
                                    {teamNames(leave)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                            {leaveDateRange(leave)}
                            {isToday && (
                              <span className="ml-1.5 rounded-full bg-sky-500/10 px-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                                Bugün
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">
                            {leaveDuration(leave)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {leaveTypeFullLabel(leave)}
                            {leave.deductAnnual && (
                              <span className="ml-1 text-[11px] text-muted-foreground">
                                (yıllık)
                              </span>
                            )}
                            <span className="ml-1.5 inline-flex align-middle">
                              <LeaveFiles leave={leave} compact />
                            </span>
                            {missingDocument(leave) && (
                              <span
                                className="ml-1.5 inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200"
                                title="Beklenen belge henüz yüklenmedi"
                              >
                                <FileWarning className="size-3" aria-hidden />
                                {missingDocument(leave)} bekleniyor
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                                STATUS_STYLES[leave.status],
                              )}
                            >
                              {LEAVE_STATUS_LABELS[leave.status]}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-xs whitespace-nowrap text-muted-foreground">
                            {leave.status === "CANCELLED"
                              ? `İptal: ${leave.decidedBy?.fullName ?? "kendisi"}`
                              : [
                                  ...new Set(
                                    [leave.managerApprovedBy?.fullName, leave.decidedBy?.fullName].filter(Boolean),
                                  ),
                                ].join(" → ") || "—"}
                          </td>
                          <td className="px-1 py-1">
                            {!isClosed && (data?.canCancel ?? data?.canManage) && (
                              <button
                                type="button"
                                onClick={() => askCancel(leave)}
                                aria-label="İzni iptal et"
                                title="İzni iptal et"
                                className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-destructive"
                              >
                                <Ban className="size-3.5" aria-hidden />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* ---------- Parçalar ---------- */

const TONES = {
  teal: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  sky: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
} as const;

function SectionTitle({
  title,
  count,
  tone,
}: {
  title: string;
  count: number;
  tone: "amber" | "sky";
}) {
  return (
    <h2 className="flex items-center gap-2 text-base font-semibold">
      {title}
      {count > 0 && (
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
            TONES[tone],
          )}
        >
          {count}
        </span>
      )}
    </h2>
  );
}

function Initials({
  leave,
  size = "md",
}: {
  leave: LeaveListItem;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-teal-500/15 font-semibold text-teal-800 dark:text-teal-200",
        size === "sm" ? "size-7 text-[11px]" : "size-10 text-sm",
      )}
      aria-hidden
    >
      {initialsOf(leave)}
    </span>
  );
}

function PendingRow({
  leave,
  onApprove,
  onReject,
  onShowDay,
}: {
  leave: LeaveListItem;
  onApprove: () => void;
  onReject: () => void;
  onShowDay: () => void;
}) {
  const isFinal = leave.status === "MANAGER_APPROVED";

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 text-sm transition-colors hover:bg-secondary/30">
      {/* Kişi */}
      <div className="flex min-w-[200px] items-center gap-2.5">
        <Initials leave={leave} size="sm" />
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="font-medium whitespace-nowrap">{personName(leave)}</span>
          <span className="truncate text-xs text-muted-foreground">
            {teamNames(leave) || "Ekipsiz"}
          </span>
        </div>
      </div>

      {/* Aşama */}
      <span
        className={cn(
          "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
          isFinal ? TONES.sky : TONES.amber,
        )}
        title={
          isFinal
            ? leave.managerApprovedBy
              ? `${leave.managerApprovedBy.fullName} onayladı`
              : "Yöneticisi yok, doğrudan Admin onayına geldi"
            : undefined
        }
      >
        {isFinal ? "Admin onayı" : "Yönetici onayı"}
      </span>

      {/* İzin bilgisi */}
      <button
        type="button"
        onClick={onShowDay}
        title="Takvimde göster: o gün kimler izinli"
        className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium whitespace-nowrap tabular-nums underline-offset-2 hover:bg-secondary hover:underline"
      >
        <CalendarDays className="size-3.5 text-muted-foreground" aria-hidden />
        {leaveDateRange(leave)}
      </button>
      <span className="whitespace-nowrap text-muted-foreground">
        {leaveDuration(leave)} · {leaveTypeFullLabel(leave)}
        {leave.deductAnnual && " · yıllıktan"}
      </span>
      {leave.deductAnnual &&
        leave.annualRemaining !== undefined &&
        leave.annualRemaining !== null && (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
              leave.workDays > leave.annualRemaining
                ? "bg-destructive/10 text-destructive"
                : "bg-teal-500/10 text-teal-800 dark:text-teal-200",
            )}
            title="Kişinin bu izin yılında kalan yıllık izni (bu talep düşülmeden)"
          >
            Kalan yıllık: {leave.annualRemaining.toLocaleString("tr-TR")} gün
          </span>
        )}
      {leave.excuseInfo && (
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
            leave.excuseInfo.remaining <
              (leave.excuseInfo.kind === "YEARLY"
                ? leave.workDays
                : leave.period === "FULL_DAY"
                  ? Math.round(
                      (Date.parse(leave.endDate) - Date.parse(leave.startDate)) / 86400000,
                    ) + 1
                  : leave.period === "HOURS"
                    ? 0
                    : 0.5)
              ? "bg-destructive/10 text-destructive"
              : "bg-teal-500/10 text-teal-800 dark:text-teal-200",
          )}
          title={`${leave.excuseInfo.label}: ${leave.excuseInfo.note} (bu talep hariç)`}
        >
          Kalan mazeret hakkı: {leave.excuseInfo.remaining.toLocaleString("tr-TR")} /{" "}
          {leave.excuseInfo.limit} gün
        </span>
      )}
      {isFinal && leave.managerApprovedBy && (
        <span className="flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
          <Check className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
          {leave.managerApprovedBy.fullName}
        </span>
      )}
            {leave.note && (
        <span
          className="min-w-0 basis-[260px] flex-1 text-xs whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]"
          title={leave.note}
        >
          “{leave.note}”
        </span>
      )}
      <LeaveFiles leave={leave} />
      {leave.isDoctorVisit && (
        <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-sky-700 dark:text-sky-300">
          Doktor randevusu
        </span>
      )}
      {missingDocument(leave) && (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-amber-800 dark:text-amber-200">
          <FileWarning className="size-3" aria-hidden />
          {missingDocument(leave)} bekleniyor
        </span>
      )}

      {/* İşlemler */}
      <div className="ml-auto flex shrink-0 gap-1.5">
        <Button
          type="button"
          variant="outline"
          onClick={onReject}
          className="h-8 gap-1 px-2.5 text-xs"
        >
          <X className="size-3.5" aria-hidden />
          Reddet
        </Button>
        <Button type="button" onClick={onApprove} className="h-8 gap-1 px-2.5 text-xs">
          <Check className="size-3.5" aria-hidden />
          Onayla
        </Button>
      </div>
    </li>
  );
}

/* ---------- Ekiplere göre görünüm ---------- */

/**
 * İzinleri ekiplere göre gruplar: her ekip için kim, ne zaman, ne kadar izinli.
 * Birden fazla ekipte olan kişi her ekibinde görünür; ekibi olmayanlar "Ekipsiz".
 */
function TeamGroups({
  leaves,
  today,
}: {
  leaves: LeaveListItem[];
  today: string;
}) {
  const groups = new Map<string, { name: string; leaves: LeaveListItem[] }>();

  for (const leave of leaves) {
    const teams = leave.teams.filter((team) => team.id > 0);
    const keys = teams.length > 0 ? teams : [{ id: 0, name: "Ekipsiz" }];
    for (const team of keys) {
      const key = String(team.id);
      const group = groups.get(key) ?? { name: team.name, leaves: [] };
      group.leaves.push(leave);
      groups.set(key, group);
    }
  }

  const sorted = [...groups.values()].sort((a, b) => {
    if (a.name === "Ekipsiz") return 1;
    if (b.name === "Ekipsiz") return -1;
    return a.name.localeCompare(b.name, "tr");
  });

  return (
    <div className="grid gap-3 lg:relative lg:min-h-0 lg:auto-rows-max lg:grid-cols-2 lg:gap-2 lg:overflow-y-auto">
      {sorted.map((group) => {
        const approved = group.leaves.filter((leave) => leave.status === "APPROVED");
        const todayCount = approved.filter(
          (leave) => leave.startDate <= today && leave.endDate >= today,
        ).length;
        const days = approved.reduce((sum, leave) => sum + leave.workDays, 0);

        return (
          <section
            key={group.name}
            className="flex flex-col overflow-hidden rounded-xl border border-border"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/40 px-3 py-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Users className="size-4 text-muted-foreground" aria-hidden />
                {group.name}
              </h3>
              <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                {todayCount > 0 && (
                  <span className={cn("rounded-full px-2 py-0.5", TONES.sky)}>
                    Bugün {todayCount} kişi izinde
                  </span>
                )}
                <span className="rounded-full bg-card px-2 py-0.5 text-muted-foreground">
                  {new Set(group.leaves.map((leave) => leave.person.id)).size} kişi ·{" "}
                  {formatDays(days)} gün
                </span>
              </span>
            </header>
            <ul className="divide-y divide-border">
              {group.leaves.map((leave) => {
                const isClosed =
                  leave.status === "CANCELLED" || leave.status === "REJECTED";
                const isToday =
                  leave.status === "APPROVED" &&
                  leave.startDate <= today &&
                  leave.endDate >= today;
                return (
                  <li
                    key={leave.id}
                    className={cn(
                      "flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm",
                      isClosed && "opacity-60",
                      isToday && "bg-sky-500/[0.05]",
                    )}
                  >
                    <Initials leave={leave} size="sm" />
                    <span className="min-w-[120px] font-medium">{personName(leave)}</span>
                    <span className="whitespace-nowrap tabular-nums">
                      {leaveDateRange(leave)}
                    </span>
                    <span className="whitespace-nowrap text-xs text-muted-foreground">
                      {leaveDuration(leave)} · {leaveTypeLabel(leave.type)}
                    </span>
                    <span
                      className={cn(
                        "ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                        STATUS_STYLES[leave.status],
                      )}
                    >
                      {isToday ? "Bugün izinde" : LEAVE_STATUS_LABELS[leave.status]}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/* ---------- Takvim görünümü ---------- */

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/**
 * Aylık takvim: her günde o gün izinli olanlar. Bir güne basınca altta
 * o günün izinleri (kim, ne kadar, hangi durumda) listelenir.
 */
function LeaveCalendar({
  showNames = false,
  month,
  today,
  leaves,
  selectedDay,
  onSelectDay,
}: {
  /** Gün kutularında baş harf yerine kişi adları (Tüm İzinler) */
  showNames?: boolean;
  month: string;
  today: string;
  leaves: LeaveListItem[];
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
}) {
  const { from, to } = monthRange(month);
  const [holidays, setHolidays] = useState<Map<string, LeaveHoliday>>(new Map());

  useEffect(() => {
    let cancelled = false;
    void fetchHolidays().then((list) => {
      if (!cancelled) setHolidays(new Map(list.map((item) => [item.date, item])));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const active = leaves.filter(
    (leave) => leave.status !== "CANCELLED" && leave.status !== "REJECTED",
  );

  const lastDay = Number(to.slice(8, 10));
  const firstWeekday = (new Date(`${from}T12:00:00`).getDay() + 6) % 7;
  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from(
      { length: lastDay },
      (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`,
    ),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const onDay = (day: string) =>
    active.filter((leave) => leave.startDate <= day && leave.endDate >= day);

  const selectedLeaves = selectedDay ? onDay(selectedDay) : [];

  // Bu ay takvimde görünen ekipler (renk açıklaması için)
  const monthTeams = new Map<number, string>();
  active
    .filter((leave) => leave.startDate <= to && leave.endDate >= from)
    .forEach((leave) => {
      const team = primaryTeam(leave);
      monthTeams.set(team?.id ?? 0, team?.name ?? "Ekipsiz");
    });
  const legendTeams = [...monthTeams.entries()].sort((a, b) =>
    a[1].localeCompare(b[1], "tr-TR"),
  );

  return (
    // Bilgisayarda takvim kalan yüksekliğe yayılır; seçilen günün listesi yanda açılır
    <div
      className={cn(
        "flex flex-col gap-3 lg:grid lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)_auto] lg:gap-2",
        selectedDay && "lg:grid-cols-[minmax(0,1fr)_320px]",
      )}
    >
      <div className="overflow-hidden rounded-xl border border-border lg:relative lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto">
        <div className="grid grid-cols-7 border-b border-border bg-secondary/40 text-center text-[11px] font-semibold text-muted-foreground lg:sticky lg:top-0 lg:z-10 lg:shrink-0 lg:bg-secondary">
          {WEEKDAYS.map((day) => (
            <span key={day} className="py-1.5 lg:py-1">
              {day}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 lg:shrink-0 lg:grow">
          {cells.map((day, index) => {
            if (!day) {
              return (
                <span
                  key={`empty-${index}`}
                  className="min-h-[76px] lg:min-h-12 border-r border-b border-border bg-secondary/20 last:border-r-0"
                />
              );
            }
            const people = onDay(day);
            const weekday = index % 7;
            const isWeekend = weekday >= 5;
            const isSelected = day === selectedDay;
            const isToday = day === today;
            const holiday = holidays.get(day);

            return (
              <button
                key={day}
                type="button"
                onClick={() => onSelectDay(isSelected ? null : day)}
                aria-pressed={isSelected}
                aria-label={`${formatDayLong(day)}: ${people.length} kişi izinli`}
                className={cn(
                  "flex flex-col items-start gap-1 border-b border-border p-1.5 text-left transition-colors hover:bg-teal-500/[0.06] lg:gap-0.5 lg:p-1",
                  showNames ? "min-h-[84px]" : "min-h-[76px]",
                  "lg:min-h-12",
                  weekday !== 6 && "border-r",
                  isWeekend && "bg-secondary/30",
                  holiday && !holiday.half && "bg-rose-500/[0.06]",
                  isSelected && "bg-teal-500/10 ring-2 ring-teal-500 ring-inset",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                    isToday ? "bg-teal-600 text-white" : "text-muted-foreground",
                  )}
                >
                  {Number(day.slice(8, 10))}
                </span>
                {holiday && (
                  <span
                    className="line-clamp-1 text-[10px] font-medium text-rose-700 dark:text-rose-300"
                    title={holiday.name}
                  >
                    {holiday.half ? "½ " : ""}
                    {holiday.name}
                  </span>
                )}
                {people.length > 0 && showNames && (
                  <span className="flex w-full min-w-0 flex-col gap-0.5">
                    {people.slice(0, 4).map((leave) => {
                      const color = teamColor(primaryTeam(leave)?.id);
                      const approved = leave.status === "APPROVED";
                      return (
                        <span
                          key={leave.id}
                          title={`${personName(leave)} · ${teamNames(leave) || "Ekipsiz"} · ${leaveTypeLabel(leave.type)} · ${leaveDuration(leave)}${approved ? "" : " · onay bekliyor"}`}
                          className={cn(
                            "truncate rounded border-l-2 px-1 text-[10px] leading-4 font-medium",
                            !approved && "border border-dashed",
                          )}
                          style={{
                            borderColor: color,
                            backgroundColor: approved ? `${color}1f` : "transparent",
                          }}
                        >
                          {leave.person.firstName} {leave.person.lastName.charAt(0)}.
                        </span>
                      );
                    })}
                    {people.length > 4 && (
                      <span className="text-[10px] font-semibold text-muted-foreground">
                        +{people.length - 4} kişi daha
                      </span>
                    )}
                  </span>
                )}
                {people.length > 0 && !showNames && (
                  <span className="flex flex-wrap gap-0.5">
                    {people.slice(0, 3).map((leave) => {
                      const color = teamColor(primaryTeam(leave)?.id);
                      const approved = leave.status === "APPROVED";
                      return (
                        <span
                          key={leave.id}
                          title={`${personName(leave)} · ${teamNames(leave) || "Ekipsiz"} · ${leaveDuration(leave)}${approved ? "" : " · onay bekliyor"}`}
                          className={cn(
                            "rounded border px-1 text-[10px] font-semibold",
                            !approved && "border-dashed",
                          )}
                          style={{
                            color,
                            borderColor: approved ? `${color}55` : color,
                            backgroundColor: approved ? `${color}26` : "transparent",
                          }}
                        >
                          {initialsOf(leave)}
                        </span>
                      );
                    })}
                    {people.length > 3 && (
                      <span className="rounded bg-secondary px-1 text-[10px] font-semibold text-muted-foreground">
                        +{people.length - 3}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <p className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
        {legendTeams.map(([id, name]) => (
          <span key={id} className="flex items-center gap-1">
            <span
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: teamColor(id) }}
            />
            {name}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm border border-dashed border-muted-foreground" />
          Onay bekliyor
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm bg-rose-500/30" /> Resmi tatil
        </span>
        <span>Bir güne basınca o gün izinli olanlar listelenir.</span>
      </p>

      {selectedDay && (
        <section className="flex flex-col overflow-hidden rounded-xl border border-teal-500/40 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-0">
          <header className="flex items-center justify-between gap-2 border-b border-teal-500/30 bg-teal-500/[0.06] px-3 py-2">
            <h3 className="text-sm font-semibold capitalize">
              {formatDayLong(selectedDay)}
            </h3>
            <span className="text-xs text-muted-foreground">
              {selectedLeaves.length} kişi izinli
            </span>
          </header>
          {selectedLeaves.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              Bu gün izinli kimse yok.
            </p>
          ) : (
            <ul className="divide-y divide-border lg:min-h-0 lg:overflow-y-auto">
              {selectedLeaves.map((leave) => (
                <li
                  key={leave.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
                >
                  <Initials leave={leave} size="sm" />
                  <span className="min-w-[140px] font-medium">{personName(leave)}</span>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: teamColor(primaryTeam(leave)?.id) }}
                    />
                    {teamNames(leave) || "Ekipsiz"}
                  </span>
                  <span className="whitespace-nowrap tabular-nums">
                    {leaveDateRange(leave)}
                  </span>
                  <span className="whitespace-nowrap text-xs text-muted-foreground">
                    {leaveDuration(leave)} · {leaveTypeLabel(leave.type)}
                  </span>
                  <span
                    className={cn(
                      "ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                      STATUS_STYLES[leave.status],
                    )}
                  >
                    {LEAVE_STATUS_LABELS[leave.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
