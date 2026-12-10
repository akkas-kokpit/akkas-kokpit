"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Flag,
  LoaderCircle,
  Lock,
  Search,
} from "lucide-react";

import { ReportReplies } from "@/app/(dashboard)/_components/report-replies";
import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { formatTime } from "@/lib/daily-entries";
import {
  fetchReportCalendar,
  leaveLabel,
  type ReportCalendar,
  type ReportCalendarReport,
} from "@/lib/my-teams";
import { cn } from "@/lib/utils";
import { markReportRead, type TeamReport } from "@/lib/work-reports";

import { ReportDrawer, Segmented } from "./reports-screen";
import { ReportDetail } from "./reports/report-detail";

/* ---------- Tarih yardımcıları ("YYYY-MM-DD", UTC) ---------- */

const ALL = "all";
const WEEKDAYS = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];

function istanbulToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
  }).format(new Date());
}

function monthDays(month: string): string[] {
  const [year, monthIndex] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  return Array.from(
    { length: count },
    (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
  );
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthIndex - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function dayLong(date: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/* ---------- Hücre durumu ---------- */

type Leave = ReportCalendar["leaves"][number];

type Cell =
  | { kind: "report"; reports: ReportCalendarReport[] }
  | { kind: "leave"; leave: Leave }
  | { kind: "missing"; leave: Leave | null }
  | { kind: "off"; reason: string }
  | { kind: "future" };

type Person = ReportCalendar["people"][number];

function personName(person: Person): string {
  return `${person.firstName} ${person.lastName}`;
}

/**
 * Rapor Takvimi: satırlarda kişiler, sütunlarda ayın günleri. Hücrede
 * o gün gönderilen rapor (önemli olan mor), izin, eksik rapor ya da tatil.
 * Rapora basınca rapor yan panelde açılır (görme yetkisi varsa).
 */
/**
 * Takvim tablosu ekrana tam sığsın: üstündeki başlık / filtre / renk
 * açıklaması ne kadar yer kaplarsa kaplasın tablonun alt kenarı ekranın
 * içinde kalır. Böylece tablo içinde en sona kaydırınca en alttaki kişiler
 * de görünür (sayfayı ayrıca kaydırmak gerekmez). Telefonda sayfa zaten
 * kendisi kaydığı için dokunulmaz.
 */
function useFitToViewport() {
  const cleanupRef = useRef<(() => void) | null>(null);

  return useCallback((el: HTMLDivElement | null) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    if (!el) return;

    const scroller = el.closest("main");
    const wide = window.matchMedia("(min-width: 768px)");

    const fit = () => {
      if (!wide.matches || !scroller) {
        el.style.maxHeight = "";
        return;
      }
      const top =
        el.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;
      const padBottom =
        parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
      el.style.maxHeight = `${Math.max(240, scroller.clientHeight - top - padBottom)}px`;
    };

    fit();
    // Üstteki alan (filtreler, açıklama) ya da pencere boyu değişirse yeniden hesapla
    const observer = new ResizeObserver(fit);
    if (el.parentElement) observer.observe(el.parentElement);
    observer.observe(scroller ?? document.body);
    window.addEventListener("resize", fit);
    wide.addEventListener("change", fit);

    cleanupRef.current = () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      wide.removeEventListener("change", fit);
    };
  }, []);
}

export function ReportCalendarScreen() {
  const fitRef = useFitToViewport();
  useSessionUser();
  const searchParams = useSearchParams();
  const [month, setMonth] = useState(() => istanbulToday().slice(0, 7));
  const [teamKey, setTeamKey] = useState(() => searchParams.get("ekip") ?? ALL);
  const [query, setQuery] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  /** Telefonda isim sütunu dar başlar; "Kişi" başlığına basınca genişler */
  const [wideNames, setWideNames] = useState(false);
  const [data, setData] = useState<ReportCalendar | null>(null);
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<ReportCalendarReport[] | null>(null);

  const days = useMemo(() => monthDays(month), [month]);
  const isLoading = loadedMonth !== month && error === null;

  useEffect(() => {
    let cancelled = false;
    const range = monthDays(month);

    fetchReportCalendar(range[0], range[range.length - 1])
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setLoadedMonth(month);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError ? err.message : "Rapor takvimi yüklenemedi.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [month]);

  function changeMonth(next: string) {
    setError(null);
    setMonth(next);
  }

  const today = data?.today ?? istanbulToday();

  /** Gün → tatil (tam gün ise iş günü sayılmaz) */
  const holidays = useMemo(
    () =>
      new Map((data?.holidays ?? []).map((holiday) => [holiday.date, holiday])),
    [data],
  );

  const reportsByCell = useMemo(() => {
    const map = new Map<string, ReportCalendarReport[]>();
    for (const report of data?.reports ?? []) {
      const key = `${report.userId}|${report.reportDate}`;
      const list = map.get(key) ?? [];
      list.push(report);
      map.set(key, list);
    }
    return map;
  }, [data]);

  const leavesByUser = useMemo(() => {
    const map = new Map<number, Leave[]>();
    for (const leave of data?.leaves ?? []) {
      const list = map.get(leave.userId) ?? [];
      list.push(leave);
      map.set(leave.userId, list);
    }
    return map;
  }, [data]);

  const cellOf = useCallback(
    (userId: number, date: string): Cell => {
      const reports = reportsByCell.get(`${userId}|${date}`);
      if (reports && reports.length > 0) return { kind: "report", reports };

      const day = weekday(date);
      const holiday = holidays.get(date);
      if (day === 0 || day === 6) return { kind: "off", reason: "Hafta sonu" };
      if (holiday && !holiday.half)
        return { kind: "off", reason: holiday.name };

      const leaves = (leavesByUser.get(userId) ?? []).filter(
        (leave) => leave.startDate <= date && leave.endDate >= date,
      );
      const fullDay = leaves.find((leave) => leave.period === "FULL_DAY");
      if (fullDay) return { kind: "leave", leave: fullDay };

      if (date > today) return { kind: "future" };
      return { kind: "missing", leave: leaves[0] ?? null };
    },
    [reportsByCell, holidays, leavesByUser, today],
  );

  const peopleById = useMemo(
    () => new Map((data?.people ?? []).map((person) => [person.id, person])),
    [data],
  );

  /** Ekip sekmeleri: birden fazla ekip varsa "Tümü" de */
  const teamTabs = useMemo(() => {
    const teams = data?.teams ?? [];
    return [
      ...(teams.length > 1 ? [{ value: ALL, label: "Tümü" }] : []),
      ...teams.map((team) => ({ value: String(team.id), label: team.name })),
    ];
  }, [data]);

  const activeTeamKey = teamTabs.some((tab) => tab.value === teamKey)
    ? teamKey
    : (teamTabs[0]?.value ?? ALL);

  /**
   * Bir kişinin satır özeti: gönderdiği / beklenen gün. İş günleri sayılır;
   * hafta sonu ya da tatilde rapor gönderdiyse o gün de eklenir (ör. cumartesi
   * çalışılan gün), göndermediyse eksik sayılmaz.
   */
  const rowTotals = useCallback(
    (userId: number) => {
      let expected = 0;
      let sent = 0;
      for (const date of days) {
        if (date > today) break;
        const cell = cellOf(userId, date);
        if (cell.kind === "missing") expected += 1;
        if (cell.kind === "report") {
          expected += 1;
          sent += 1;
        }
      }
      return { sent, expected };
    },
    [days, today, cellOf],
  );

  /** Kişinin ekipleri (isminin altında yazar) */
  const teamNamesByPerson = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const team of data?.teams ?? []) {
      // "Ekipsiz" ve "Diğer" birer ekip değil
      if (team.id < 0) continue;
      for (const id of team.memberIds) {
        map.set(id, [...(map.get(id) ?? []), team.name]);
      }
    }
    return map;
  }, [data]);

  /** Yönetici olanlar: Tümü'nde herhangi bir ekibin, değilse seçili ekibin yöneticisi */
  const managerIds = useMemo(() => {
    const teams = (data?.teams ?? []).filter(
      (team) => activeTeamKey === ALL || String(team.id) === activeTeamKey,
    );
    return new Set(
      teams.flatMap((team) => (team.manager ? [team.manager.id] : [])),
    );
  }, [data, activeTeamKey]);

  /** Gösterilecek kişiler: Tümü'nde herkes bir kez, değilse seçili ekip; ada göre */
  const rows = useMemo(() => {
    if (!data) return [];
    const search = query.trim().toLocaleLowerCase("tr-TR");
    const ids =
      activeTeamKey === ALL
        ? data.people.map((person) => person.id)
        : (data.teams.find((team) => String(team.id) === activeTeamKey)
            ?.memberIds ?? []);

    return [...new Set(ids)]
      .map((id) => peopleById.get(id))
      .filter((person): person is Person => !!person)
      .filter(
        (person) =>
          !search ||
          personName(person).toLocaleLowerCase("tr-TR").includes(search),
      )
      .filter((person) => {
        if (!onlyMissing) return true;
        const totals = rowTotals(person.id);
        return totals.sent < totals.expected;
      })
      .sort((a, b) => personName(a).localeCompare(personName(b), "tr"));
  }, [data, activeTeamKey, query, onlyMissing, peopleById, rowTotals]);

  const selectedTeam =
    activeTeamKey === ALL
      ? null
      : (data?.teams.find((team) => String(team.id) === activeTeamKey) ?? null);

  /** Rapor açılınca: okundu olarak işaretlenmiş sayılır */
  const handleRead = useCallback((id: number) => {
    setData((current) =>
      current
        ? {
            ...current,
            reports: current.reports.map((report) =>
              report.id === id ? { ...report, isReadByMe: true } : report,
            ),
          }
        : current,
    );
  }, []);

  const closeDrawer = useCallback(() => setOpened(null), []);

  return (
    <div className="flex flex-col gap-2">
      {/* 1. satır: başlık solda, ay seçimi sağda */}
      <header className="flex items-center justify-between gap-x-3">
        <div className="flex min-w-0 flex-col gap-x-3 sm:flex-row sm:items-baseline">
          <h1 className="text-base font-semibold tracking-tight sm:text-lg">
            Rapor Takvimi
          </h1>
          <Link
            href="/reports"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Günlük Çalışma Raporları
          </Link>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Önceki ay"
            onClick={() => changeMonth(shiftMonth(month, -1))}
            className="size-8"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span className="min-w-24 text-center text-sm font-medium capitalize sm:min-w-28">
            {monthLabel(month)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Sonraki ay"
            onClick={() => changeMonth(shiftMonth(month, 1))}
            disabled={month >= istanbulToday().slice(0, 7)}
            className="size-8"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          {month !== istanbulToday().slice(0, 7) && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => changeMonth(istanbulToday().slice(0, 7))}
              className="h-8 px-2.5"
            >
              Bu ay
            </Button>
          )}
        </div>
      </header>

      {/* 2. satır: ekip, arama, eksikler, yönetici ve renkler */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {teamTabs.length > 1 && (
          <Segmented
            label="Ekip"
            value={activeTeamKey}
            options={teamTabs}
            onChange={setTeamKey}
          />
        )}
        {/* Arama ve "eksikler": telefonda kendi satırında yan yana */}
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 sm:h-8 sm:w-44 sm:flex-none">
            <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
            <span className="sr-only">Kişi ara</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Kişi ara"
              className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-subtle sm:text-xs"
            />
          </label>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-xs text-muted-foreground select-none hover:text-foreground">
            <input
              type="checkbox"
              checked={onlyMissing}
              onChange={(event) => setOnlyMissing(event.target.checked)}
              className="size-3.5 accent-teal-600"
            />
            <span className="sm:hidden">Eksikler</span>
            <span className="hidden sm:inline">Yalnız eksiği olanlar</span>
          </label>
        </div>
        {selectedTeam?.manager && (
          <span className="text-xs text-muted-foreground">
            Yönetici:{" "}
            <span className="font-medium text-foreground">
              {selectedTeam.manager.fullName}
            </span>
          </span>
        )}
        <Legend />
      </div>

      {error ? (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        >
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
          {error}
        </p>
      ) : !data ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Yükleniyor…
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {query || onlyMissing
            ? "Aramaya uyan kişi yok."
            : "Takvimde gösterilecek kişi yok. Ekip yöneticisi değilsen yalnızca sana rapor gönderenler listelenir."}
        </p>
      ) : (
        <div
          ref={fitRef}
          className={cn(
            "relative max-h-[calc(100dvh-10.5rem)] overflow-auto overscroll-contain rounded-xl border border-border bg-card transition-opacity",
            isLoading && "opacity-60",
          )}
        >
          <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th
                  scope="col"
                  className={cn(
                    "sticky top-0 left-0 z-30 border-r border-b border-border bg-card p-0 text-left font-semibold sm:w-48 sm:min-w-48",
                    wideNames ? "w-44 min-w-44" : "w-24 min-w-24",
                  )}
                >
                  {/* Telefonda isimler kısalır; basınca açılır */}
                  <button
                    type="button"
                    onClick={() => setWideNames((current) => !current)}
                    aria-pressed={wideNames}
                    className="flex h-full w-full items-center gap-1 px-2.5 py-1 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:pointer-events-none"
                  >
                    Kişi
                    <span className="text-[10px] font-normal text-teal-700 sm:hidden dark:text-teal-300">
                      {wideNames ? "‹ daralt" : "genişlet ›"}
                    </span>
                  </button>
                </th>
                {days.map((date) => {
                  const day = weekday(date);
                  const holiday = holidays.get(date);
                  const isOff =
                    day === 0 || day === 6 || (holiday && !holiday.half);
                  const isToday = date === today;
                  return (
                    <th
                      key={date}
                      scope="col"
                      title={[dayLong(date), holiday?.name]
                        .filter(Boolean)
                        .join(" · ")}
                      className={cn(
                        "sticky top-0 z-20 w-[26px] min-w-[26px] border-b border-border px-0 py-0.5 text-center font-normal",
                        isOff ? "bg-muted" : "bg-card",
                        isToday && "bg-teal-500/15",
                      )}
                    >
                      <span
                        className={cn(
                          "block text-[10px] leading-3 text-subtle",
                          isToday &&
                            "font-semibold text-teal-700 dark:text-teal-300",
                        )}
                      >
                        {WEEKDAYS[day]}
                      </span>
                      <span
                        className={cn(
                          "block font-semibold tabular-nums",
                          isOff && "text-muted-foreground",
                          isToday && "text-teal-700 dark:text-teal-300",
                        )}
                      >
                        {Number(date.slice(8))}
                      </span>
                    </th>
                  );
                })}
                <th
                  scope="col"
                  title="Rapor gönderilen gün / beklenen gün. Hafta sonu ya da tatilde rapor gelirse o gün de sayılır."
                  className="sticky top-0 right-0 z-30 w-14 min-w-14 border-b border-l border-border bg-card px-2 py-1 text-right font-semibold"
                >
                  Toplam
                </th>
              </tr>
            </thead>

            <tbody>
              <PersonRows
                people={rows}
                days={days}
                teamNamesOf={(id) =>
                  activeTeamKey === ALL ? (teamNamesByPerson.get(id) ?? []) : []
                }
                isManager={(id) => managerIds.has(id)}
                wideNames={wideNames}
                cellOf={cellOf}
                rowTotals={rowTotals}
                onOpen={setOpened}
              />
            </tbody>
          </table>
        </div>
      )}

      {opened && (
        <ReportDrawer reportId={opened[0].id} onClose={closeDrawer}>
          {(close) => (
            <OpenedReports
              reports={opened}
              onClose={close}
              onRead={handleRead}
            />
          )}
        </ReportDrawer>
      )}
    </div>
  );
}

/* ---------- Tablo satırları ---------- */

function PersonRows({
  people,
  days,
  teamNamesOf,
  isManager,
  wideNames,
  cellOf,
  rowTotals,
  onOpen,
}: {
  /** Telefonda isim sütunu geniş mi */
  wideNames: boolean;
  people: Person[];
  days: string[];
  /** İsmin yanında yazacak ekipler (Tümü'nde) */
  teamNamesOf: (userId: number) => string[];
  /** İsmin yanında "Yönetici" yazsın mı */
  isManager: (userId: number) => boolean;
  cellOf: (userId: number, date: string) => Cell;
  rowTotals: (userId: number) => { sent: number; expected: number };
  onOpen: (reports: ReportCalendarReport[]) => void;
}) {
  return (
    <>
      {people.map((person) => {
        const totals = rowTotals(person.id);
        const complete = totals.expected > 0 && totals.sent >= totals.expected;
        return (
          <tr key={person.id} className="group">
            <th
              scope="row"
              className={cn(
                "sticky left-0 z-10 truncate border-r border-b border-border bg-card px-2.5 py-0 text-left font-medium group-hover:bg-secondary sm:w-48 sm:max-w-48 sm:min-w-48",
                wideNames ? "w-44 max-w-44 min-w-44" : "w-24 max-w-24 min-w-24",
              )}
              title={personName(person)}
            >
              {personName(person)}
              {isManager(person.id) && (
                <span className="ml-1 font-normal text-muted-foreground">
                  (Yönetici)
                </span>
              )}
              {teamNamesOf(person.id).length > 0 && (
                <span
                  className={cn(
                    "ml-1.5 text-[10px] font-normal text-subtle",
                    !wideNames && "hidden sm:inline",
                  )}
                >
                  {teamNamesOf(person.id).join(", ")}
                </span>
              )}
            </th>
            {days.map((date) => (
              <td
                key={date}
                className={cn(
                  "h-7 border-b border-border p-0 text-center group-hover:bg-secondary/40",
                  (weekday(date) === 0 || weekday(date) === 6) && "bg-muted/60",
                )}
              >
                <CalendarCell
                  cell={cellOf(person.id, date)}
                  date={date}
                  person={person}
                  onOpen={onOpen}
                />
              </td>
            ))}
            <td
              className={cn(
                "sticky right-0 z-10 border-b border-l border-border bg-card px-2 text-right font-medium tabular-nums group-hover:bg-secondary",
                complete
                  ? "text-emerald-700 dark:text-emerald-300"
                  : totals.sent < totals.expected
                    ? "text-warning"
                    : "text-muted-foreground",
              )}
            >
              {totals.sent}/{totals.expected}
            </td>
          </tr>
        );
      })}
    </>
  );
}

function CalendarCell({
  cell,
  date,
  person,
  onOpen,
}: {
  cell: Cell;
  date: string;
  person: Person;
  onOpen: (reports: ReportCalendarReport[]) => void;
}) {
  const when = `${personName(person)} · ${dayLong(date)}`;

  if (cell.kind === "report") {
    const { reports } = cell;
    const important = reports.some((report) => report.isImportant);
    const canOpen = reports.some((report) => report.canOpen);
    const unread = reports.some(
      (report) => report.canOpen && !report.isReadByMe,
    );
    const title = [
      when,
      ...reports.map(
        (report) =>
          `${report.isImportant ? "Önemli · " : ""}${report.title}${
            report.submittedAt ? ` (${formatTime(report.submittedAt)})` : ""
          }`,
      ),
      !canOpen && "Bu rapor sana gönderilmedi; içeriğini göremezsin.",
      unread && "Okunmadı",
    ]
      .filter(Boolean)
      .join("\n");

    return (
      <button
        type="button"
        disabled={!canOpen}
        onClick={() => onOpen(reports.filter((report) => report.canOpen))}
        title={title}
        aria-label={title}
        className={cn(
          "relative mx-auto inline-flex size-5 items-center justify-center rounded-md text-[11px] font-semibold text-white transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none",
          important ? "bg-violet-600" : "bg-emerald-500",
          canOpen ? "hover:scale-110" : "cursor-not-allowed opacity-50",
        )}
      >
        {reports.length > 1 ? (
          reports.length
        ) : important ? (
          <Flag className="size-3 fill-current" aria-hidden />
        ) : canOpen ? (
          <Check className="size-3" strokeWidth={3} aria-hidden />
        ) : (
          <Lock className="size-3" aria-hidden />
        )}
        {unread && (
          <span
            className="absolute -top-0.5 -right-0.5 size-2 rounded-full border border-card bg-teal-400"
            aria-hidden
          />
        )}
      </button>
    );
  }

  if (cell.kind === "leave") {
    const title = `${when}\n${leaveLabel(cell.leave)}${cell.leave.note ? ` · ${cell.leave.note}` : ""}`;
    return (
      <span
        title={title}
        aria-label={title}
        className="mx-auto inline-flex size-5 items-center justify-center rounded-md bg-red-500/15 text-[11px] font-semibold text-red-600 dark:text-red-400"
      >
        İ
      </span>
    );
  }

  if (cell.kind === "missing") {
    const title = `${when}\nRapor göndermedi${cell.leave ? ` · ${leaveLabel(cell.leave)}` : ""}`;
    return (
      <span
        title={title}
        aria-label={title}
        className="mx-auto inline-flex size-5 items-center justify-center rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      >
        <span aria-hidden>–</span>
      </span>
    );
  }

  if (cell.kind === "off") {
    return <span className="sr-only">{cell.reason}</span>;
  }

  return null;
}

/** Renk açıklaması: her ekranda açık (telefonda tam satır, sıkı) */
function Legend() {
  return (
    <div className="w-full sm:ml-auto sm:w-auto">
      <LegendItems />
    </div>
  );
}

function LegendItems() {
  const items = [
    {
      box: "bg-emerald-500 text-white",
      icon: <Check className="size-3" strokeWidth={3} />,
      label: "Gönderdi",
    },
    {
      box: "bg-violet-600 text-white",
      icon: <Flag className="size-3 fill-current" />,
      label: "Önemli",
    },
    {
      box: "border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      icon: "–",
      label: "Göndermedi",
    },
    {
      box: "bg-red-500/15 text-red-600 dark:text-red-400",
      icon: "İ",
      label: "İzinli",
    },
    { box: "bg-muted", icon: null, label: "Hafta sonu / tatil" },
  ];

  return (
    <ul className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground sm:gap-x-3">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex size-4 items-center justify-center rounded text-[10px] font-semibold",
              item.box,
            )}
            aria-hidden
          >
            {item.icon}
          </span>
          {item.label}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-full bg-teal-400" aria-hidden />
        Okunmadı
      </li>
    </ul>
  );
}

/* ---------- Açılan rapor(lar) ---------- */

function OpenedReports({
  reports,
  onClose,
  onRead,
}: {
  reports: ReportCalendarReport[];
  onClose: () => void;
  onRead: (id: number) => void;
}) {
  const [activeId, setActiveId] = useState(reports[0].id);
  const [loaded, setLoaded] = useState<TeamReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    markReportRead(activeId)
      .then((report) => {
        if (cancelled) return;
        setLoaded(report);
        setError(null);
        onRead(report.id);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Rapor açılamadı.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeId, onRead]);

  const report = loaded?.id === activeId ? loaded : null;

  return (
    <div className="flex flex-col gap-3">
      {/* Her zaman görünen geri dönüş: panel kaydırılsa da üstte kalır */}
      <div className="sticky -top-4 z-20 -mx-4 -mt-4 flex items-center justify-between gap-2 border-b border-border bg-card/95 px-4 py-2 backdrop-blur sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-9"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Takvime dön
        </button>
        <span className="hidden text-xs text-muted-foreground sm:inline">
          Esc ile de kapanır
        </span>
      </div>

      {reports.length > 1 && (
        <div
          role="group"
          aria-label="Bu günün raporları"
          className="flex flex-wrap gap-1.5"
        >
          {reports.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === activeId}
              onClick={() => setActiveId(item.id)}
              className={cn(
                "inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-xs",
                item.id === activeId
                  ? "border-teal-600 bg-teal-500/15 font-medium"
                  : "border-border hover:bg-secondary",
              )}
            >
              {item.isImportant && (
                <Flag
                  className="size-3 fill-current text-violet-600"
                  aria-hidden
                />
              )}
              <span className="truncate">{item.title}</span>
              {item.submittedAt && (
                <span className="text-muted-foreground tabular-nums">
                  {formatTime(item.submittedAt)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {error ? (
        <p role="alert" className="text-sm text-warning">
          {error}
        </p>
      ) : !report ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Rapor açılıyor…
        </p>
      ) : (
        <>
          <ReportDetail
            report={report}
            hasNextUnread={false}
            onBack={onClose}
            onNextUnread={() => undefined}
            hideBack
          />
          <ReportReplies
            reportId={report.id}
            owner={{
              id: report.author.id,
              fullName: `${report.author.firstName} ${report.author.lastName}`,
            }}
            recipients={report.recipients.map((person) => ({
              id: person.id,
              fullName: `${person.firstName} ${person.lastName}`,
            }))}
          />
        </>
      )}
    </div>
  );
}
