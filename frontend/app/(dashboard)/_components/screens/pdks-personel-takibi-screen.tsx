"use client";

import { Fragment as PdksDepartmentFragment } from "react";

import { pdksCountedSince, pdksLunchSeconds } from "@/lib/pdks-lunch";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlarmClock,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Coffee,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sunrise,
  Users,
  XCircle,
} from "lucide-react";

import { apiFetch } from "@/lib/api";
import { PdksMesaiTakvimi } from "./pdks-mesai-takvimi";
import { PdksAylikExcelButton } from "./pdks-aylik-excel";
import { formatPdksDuration, formatPdksTime, type PdksPresence } from "@/lib/pdks";
import { Segmented } from "./reports-screen";

type EmployeeStatus = "NOT_STARTED" | "WORKING" | "ON_BREAK" | "COMPLETED";

type Activity = { id: number; occurredAt: string; kind: string };

type Employee = {
  userId: number;
  firstName: string;
  lastName: string;
  departments?: string[];  status: EmployeeStatus;
  presence: PdksPresence | null;
  missedPresences?: PdksPresence[];
  /** Günün giriş-çıkış hareketleri, saat sırasıyla */
  activities?: Activity[];
  firstClockIn: string | null;
  lastClockOut: string | null;
  /** Mesai / vardiya bilgisi (kişi kartı) */
  shift?: { name: string | null; startTime: string | null; endTime: string | null };
  /** Çalışmanın sayılmaya başladığı an (mesai başlama saati) */
  countingStartsAt?: string;
  /** Aktif mesai uzaktan mı (planlı molalar düşülmez) */
  activeSessionIsRemote?: boolean;
  /** İlk girişin mesai başlangıcından kaç dakika sonra olduğu; 0 = geç değil */
  lateMinutes?: number;
  grossSeconds: number;
  breakSeconds: number;
  netSeconds: number;
};

type AdminResponse = {
  data: {
    date: string;
    serverTime: string;
    total: number;
    /** ALL: herkes (Admin); TEAM: yalnız yönettiği ekipler */
    scope?: "ALL" | "TEAM";
    items: Employee[];
  };
};

/**
 * "LATE": mesai başlangıcından (tolerans sonrası) geç giriş yapanlar
 * "EARLY": ilk girişi mesai başlangıcından önce olanlar
 */
type StatusFilter = "ALL" | "LATE" | "EARLY" | EmployeeStatus;

/** İlk giriş mesai başlangıcından kaç dakika önce; erken değilse 0 */
function earlyMinutesOf(employee: Pick<Employee, "firstClockIn" | "countingStartsAt">) {
  if (!employee.firstClockIn || !employee.countingStartsAt) return 0;
  const diff = Date.parse(employee.countingStartsAt) - Date.parse(employee.firstClockIn);
  return diff >= 60_000 ? Math.floor(diff / 60_000) : 0;
}

function earlyLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h ? `${h} sa ` : ""}${m ? `${m} dk` : ""}`.trim() + " erken";
}

function lateLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h ? `${h} sa ` : ""}${m ? `${m} dk` : ""}`.trim() + " geç";
}

const STATUS_LABELS: Record<EmployeeStatus, string> = {
  NOT_STARTED: "Başlamadı",
  WORKING: "Çalışıyor",
  ON_BREAK: "Molada",
  COMPLETED: "Tamamlandı",
};

const ACTIVITY_LABELS: Record<string, string> = {
  QR_IN: "QR ile giriş",
  REMOTE_IN: "Uzaktan mesai başladı",
  CLOCK_IN: "Mesai başladı",
  QR_OUT: "QR ile çıkış",
  AUTO_OUT: "Otomatik sonlandırıldı",
  CLOCK_OUT: "Çıkış kaydedildi",
  BUTTON_OUT: "Butonla çıkış yaptı",
};

const activityLabel = (kind: string) => ACTIVITY_LABELS[kind] ?? "Mesai işlemi";

/** Kapalıyken gösterilen hareket sayısı; kalanı "daha" düğmesiyle açılır */
const VISIBLE_ACTIVITIES = 4;

function ActivityList({ activities, name }: { activities: Activity[]; name: string }) {
  const [open, setOpen] = useState(false);
  if (activities.length === 0) return <span className="text-[#71859a] dark:text-muted-foreground">Kayıt yok</span>;

  const hidden = activities.length - VISIBLE_ACTIVITIES;
  const shown = open ? activities : activities.slice(0, VISIBLE_ACTIVITIES);

  return (
    <>
      <ul className="space-y-0.5">
        {shown.map((activity) => (
          <li key={activity.id} className="flex items-center gap-1.5">
            <time dateTime={activity.occurredAt} className="tabular-nums text-[#465e75] dark:text-muted-foreground">
              {formatPdksTime(activity.occurredAt)}
            </time>
            <span className={activity.kind === "AUTO_OUT" ? "font-medium text-amber-800 dark:text-amber-300" : "text-[#132c45] dark:text-foreground"}>
              {activityLabel(activity.kind)}
            </span>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? `${name}: hareketleri daralt` : `${name}: ${hidden} hareket daha göster`}
          onClick={() => setOpen((value) => !value)}
          className="mt-0.5 rounded text-[10px] font-semibold text-[#07616a] dark:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-[#07616a]"
        >
          {open ? "Daralt" : `+${hidden} hareket daha`}
        </button>
      )}
    </>
  );
}

const STATUS_COLORS: Record<EmployeeStatus, string> = {
  NOT_STARTED: "bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground",
  WORKING: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300",
  ON_BREAK: "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300",
  COMPLETED: "bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300",
};

const STATUS_DOTS: Record<EmployeeStatus, string> = {
  NOT_STARTED: "bg-slate-400",
  WORKING: "bg-emerald-500",
  ON_BREAK: "bg-amber-500",
  COMPLETED: "bg-sky-500",
};

function getIstanbulToday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";

  return `${part("year")}-${part("month")}-${part("day")}`;
}

function formatSeconds(seconds: number) {
  return formatPdksDuration(Math.max(0, Math.floor(seconds)));
}

function clockTime(value: string | null) {
  return value ? formatPdksTime(value) : "—";
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  tone,
  selected,
  onClick,
}: {
  title: string;
  value: number;
  icon: typeof Users;
  tone: "blue" | "green" | "orange" | "teal" | "red" | "amber";
  selected: boolean;
  onClick: () => void;
}) {
  const colors = {
    blue: "bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400",
    green: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400",
    orange: "bg-orange-50 dark:bg-orange-950/40 text-orange-500",
    teal: "bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400",
    red: "bg-red-50 dark:bg-red-950/40 text-red-500",
    amber: "bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400",
  };

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      title={title}
      className="flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg border last:col-span-2 sm:last:col-span-1 border-[#dce6eb] dark:border-border bg-white dark:bg-card px-2 py-1.5 text-left shadow-sm hover:bg-[#f0f8fa] dark:hover:bg-accent focus-visible:outline-2 focus-visible:outline-[#07616a] aria-pressed:border-[#07616a] aria-pressed:bg-[#e9f5f7] dark:aria-pressed:bg-accent"
    >
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${colors[tone]}`}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
      </span>

      <div className="min-w-0">
        <p className="truncate whitespace-nowrap text-[11px] font-medium leading-3.5 text-[#526679] dark:text-muted-foreground">
          {title}
        </p>
        <p className="mt-0.5 text-lg font-semibold leading-none tabular-nums text-[#132c45] dark:text-foreground">
          {value}
        </p>
      </div>
    </button>
  );
}

export function PdksPersonelTakibiScreen({
  missedOnly = false,
}: { missedOnly?: boolean } = {}) {
  const title = missedOnly ? "Mesai Takip Raporu" : "Personel Takibi";
  const [date, setDate] = useState(getIstanbulToday);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [serverDate, setServerDate] = useState("");
  const [serverTime, setServerTime] = useState("");
  const [teamScope, setTeamScope] = useState(false);

  const [calendarEmployee, setCalendarEmployee] = useState<Employee | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");

  const [departmentFilter, setDepartmentFilter] = useState("");  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [snapshotAt, setSnapshotAt] = useState(Date.now);
  const [now, setNow] = useState(Date.now);

  const loadEmployees = useCallback(
    async (initial = false) => {
      if (initial) setLoading(true);
      else setRefreshing(true);

      try {
        const response = await apiFetch<AdminResponse>(
          `/pdks/admin/employees?date=${encodeURIComponent(date)}`,
        );

        const timestamp = Date.now();

        setEmployees(response.data.items);
        setServerDate(response.data.date);
        setServerTime(response.data.serverTime);
        setTeamScope(response.data.scope === "TEAM");
        setSnapshotAt(timestamp);
        setNow(timestamp);
        setError(null);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Personel kayıtları alınamadı.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [date],
  );

  useEffect(() => {
    void loadEmployees(true);
  }, [loadEmployees]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadEmployees();
    }, 30000);

    return () => window.clearInterval(timer);
  }, [loadEmployees]);

  const isToday = serverDate === getIstanbulToday();
  const elapsedSeconds = isToday
    ? Math.max(0, Math.floor((now - snapshotAt) / 1000))
    : 0;

  const liveEmployees = useMemo(
    () =>
      employees.map((employee) => {
        const isWorking = employee.status === "WORKING";
        const isOnBreak = employee.status === "ON_BREAK";
        // Mesai başlama saatinden önceki süre sayılmaz
        const counted = pdksCountedSince(Date.parse(serverTime), elapsedSeconds, employee.countingStartsAt);
        const lunchSeconds = employee.activeSessionIsRemote
          ? 0
          : pdksLunchSeconds(counted.from, counted.seconds);

        return {
          ...employee,
          grossSeconds:
            employee.grossSeconds +
            (isWorking || isOnBreak ? counted.seconds : 0),
          breakSeconds:
            employee.breakSeconds + (isOnBreak ? counted.seconds : isWorking ? lunchSeconds : 0),
          netSeconds:
            employee.netSeconds + (isWorking ? counted.seconds - lunchSeconds : 0),
        };
      }),
    [employees, elapsedSeconds, serverTime],
  );

  const totals = useMemo(
    () => ({
      total: employees.length,
      working: employees.filter((item) => item.status === "WORKING").length,
      onBreak: employees.filter((item) => item.status === "ON_BREAK").length,
      completed: employees.filter((item) => item.status === "COMPLETED").length,
      notStarted: employees.filter((item) => item.status === "NOT_STARTED").length,
      late: employees.filter((item) => (item.lateMinutes ?? 0) > 0).length,
      early: employees.filter((item) => earlyMinutesOf(item) > 0).length,
    }),
    [employees],
  );

  const filteredEmployees = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("tr-TR");

    const matchingEmployees = liveEmployees.filter((employee) => {
      const fullName = `${employee.firstName} ${employee.lastName}`
        .toLocaleLowerCase("tr-TR");

      const matchesSearch = !query || fullName.includes(query);
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "LATE" ? (employee.lateMinutes ?? 0) > 0
          : statusFilter === "EARLY" ? earlyMinutesOf(employee) > 0
          : employee.status === statusFilter);

      return matchesSearch && matchesStatus;
    });
    if (!missedOnly) return matchingEmployees;

    return matchingEmployees
      .flatMap((employee) => (employee.missedPresences ?? []).map(
        (presence) => ({ ...employee, presence }),
      ))
      .sort((a, b) => b.presence.expiresAt.localeCompare(a.presence.expiresAt));
  }, [liveEmployees, missedOnly, search, statusFilter]);

  const canExport = serverDate === date && !loading && !refreshing && !error && !exporting;

  async function downloadExcel() {
    if (!canExport) return;

    setExporting(true);
    setExportError(null);

    try {
      const { default: ExcelJS } = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("Çalışma Süresi Yönetim Sistemi", {
        views: [{ state: "frozen", ySplit: 1 }],
      });
      sheet.columns = [
        { header: "Tarih", key: "date", width: 14 },
        { header: "Personel", key: "employee", width: 34 },
        { header: "Durum", key: "status", width: 18 },
        { header: "İlk Giriş", key: "firstClockIn", width: 14 },
        { header: "Geç Kalma (dk)", key: "late", width: 16 },
        { header: "Erken Gelme (dk)", key: "early", width: 17 },
        { header: "Son Çıkış", key: "lastClockOut", width: 14 },
        { header: "Çalışma Süresi", key: "net", width: 19 },
        { header: "Mola Süresi", key: "break", width: 18 },
        { header: "Toplam Süre", key: "gross", width: 18 },
        { header: "Mesai Teyidi", key: "presence", width: 28 },
        { header: "Teyit Sonuç Saati", key: "presenceTime", width: 23 },
        { header: "Giriş-Çıkış Hareketleri", key: "activities", width: 38, style: { alignment: { wrapText: true, vertical: "top" } } },
      ];
      sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07616A" } };
      for (const key of ["net", "break", "gross"]) {
        sheet.getColumn(key).numFmt = "[h]:mm:ss";
      }

      for (const employee of liveEmployees) {
        const presence = employee.presence;
        sheet.addRow({
          date: serverDate,
          employee: `${employee.firstName} ${employee.lastName}`,
          status: STATUS_LABELS[employee.status],
          firstClockIn: employee.firstClockIn ? formatPdksTime(employee.firstClockIn) : "",
          late: employee.lateMinutes || "",
          early: earlyMinutesOf(employee) || "",
          lastClockOut: employee.lastClockOut ? formatPdksTime(employee.lastClockOut) : "",
          net: employee.netSeconds / 86400,
          break: employee.breakSeconds / 86400,
          gross: employee.grossSeconds / 86400,
          presence: presence?.status === "MISSED" ? "Teyit alınamadı"
            : presence?.status === "CONFIRMED" ? "Teyit edildi"
            : presence?.status === "PENDING" ? "Teyit bekleniyor" : "",
          presenceTime: presence?.status === "MISSED" ? formatPdksTime(presence.expiresAt)
            : presence?.status === "CONFIRMED" ? formatPdksTime(presence.confirmedAt) : "",
          activities: (employee.activities ?? [])
            .map((activity) => `${formatPdksTime(activity.occurredAt)} ${activityLabel(activity.kind)}`)
            .join("\n"),
        });
      }
      sheet.autoFilter = { from: "A1", to: "M1" };

      const buffer = await workbook.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `tum-personel-calisma-suresi-${serverDate}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError("Excel raporu hazırlanamadı. Tekrar deneyin.");
    } finally {
      setExporting(false);
    }
  }

  const departments = [...new Set(liveEmployees.flatMap((employee) => employee.departments ?? []))]
    .sort((a, b) => a.localeCompare(b, "tr"));
  const departmentFor = (employee: Employee) =>
    departmentFilter || employee.departments?.[0] || "Departman belirtilmemiş";
  const displayedEmployees = missedOnly ? filteredEmployees : filteredEmployees
    .filter((employee) => !departmentFilter || employee.departments?.includes(departmentFilter))
    .sort((a, b) => departmentFor(a).localeCompare(departmentFor(b), "tr") ||
      // Geç kalanlar listesinde en çok geç kalan üstte
      (statusFilter === "LATE" ? (b.lateMinutes ?? 0) - (a.lateMinutes ?? 0)
        // Erken gelenler listesinde en erken gelen üstte
        : statusFilter === "EARLY" ? earlyMinutesOf(b) - earlyMinutesOf(a) : 0));

  const missedCount = employees.reduce((total, employee) => total + (employee.missedPresences?.length ?? 0), 0);

  return (
    <main className="w-full min-w-0 space-y-2 pb-4 text-[#142b43] dark:text-foreground">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-[#718398] dark:text-muted-foreground">
            <span>Çalışma Süresi Yönetim Sistemi</span>
            <span>/</span>
            <span className="font-medium text-[#1b495b] dark:text-foreground">{title}</span>
          </div>

          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[#103f51] dark:text-foreground" strokeWidth={1.8} />
            <h1 className="text-base font-semibold tracking-tight sm:text-lg">
              {title}
            </h1>
          </div>

          <p className="mt-0.5 text-[11px] text-[#60748b] dark:text-muted-foreground">
            {missedOnly
              ? "Seçili tarihte teyit alınamayan uzaktan mesailer."
              : teamScope
                ? "Yönettiğiniz ekiplerdeki personelin günlük mesai, giriş-çıkış ve mola durumlarını takip edin."
                : "Tüm personellerin günlük mesai, giriş-çıkış ve mola durumlarını takip edin."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {missedOnly && (
            <Link
              href="/csys/personel-takibi"
              className="flex h-7 items-center rounded-md border border-[#07616a] px-2.5 text-xs font-semibold text-[#07616a] dark:text-primary hover:bg-[#e5f3f4] dark:hover:bg-accent"
            >
              Personel Takibi
            </Link>
          )}
          {!missedOnly && (
            <button
              type="button"
              disabled={!canExport}
              onClick={() => void downloadExcel()}
              className="flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-60"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                : <Download className="h-4 w-4" aria-hidden="true" />}
              {exporting ? "Hazırlanıyor…" : <>Günlük Excel<span className="hidden sm:inline"> İndir</span></>}
            </button>
          )}
          {!missedOnly && (
            // Seçilen ayın herkes için günlük çalışma süreleri (Özet, Günlük, Hareketler)
            <PdksAylikExcelButton people={employees} disabled={loading || employees.length === 0} />
          )}

          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void loadEmployees()}
            className="flex h-7 items-center gap-1 rounded-md bg-[#07616a] px-2.5 text-xs font-medium text-white transition hover:bg-[#064e56] disabled:opacity-60"
          >
            {refreshing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Yenile
          </button>

          <span className="basis-full text-[11px] text-[#7c8da0] dark:text-muted-foreground sm:text-right">
            {serverTime
              ? `Son güncelleme: ${formatPdksTime(serverTime)}`
              : "Veriler yükleniyor"}
          </span>
        </div>
      </header>

      <dialog
        id="pdks-employee-calendar"
        aria-labelledby="pdks-employee-calendar-title"
        onClose={() => setCalendarEmployee(null)}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-xl bg-white dark:bg-card p-4 shadow-xl backdrop:bg-slate-900/40"
      >
        {calendarEmployee && (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="pdks-employee-calendar-title" className="font-semibold">
                {calendarEmployee.firstName} {calendarEmployee.lastName} · Mesai Takvimi
              </h2>
              <form method="dialog">
                <button type="submit" className="rounded-lg border px-3 py-2 text-sm">Kapat</button>
              </form>
            </div>
            <PdksMesaiTakvimi key={calendarEmployee.userId} employeeId={calendarEmployee.userId} />
          </>
        )}
      </dialog>

      {(error || exportError) && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300"
        >
          {error ?? exportError}
        </div>
      )}

      {missedOnly ? (
        <section className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-amber-950 dark:text-amber-300">
          <p className="text-[11px] font-semibold">Teyit Alınamayan Denemeler</p>
          <p className="text-base font-semibold leading-none tabular-nums">{loading || error ? "—" : missedCount}</p>
        </section>
      ) : (
        <section className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-7">
        <SummaryCard title="Toplam" value={totals.total} selected={statusFilter === "ALL"} onClick={() => setStatusFilter("ALL")} icon={Users} tone="blue" />
        <SummaryCard title="Çalışan" value={totals.working} selected={statusFilter === "WORKING"} onClick={() => setStatusFilter("WORKING")} icon={Play} tone="green" />
        <SummaryCard title="Molada" value={totals.onBreak} selected={statusFilter === "ON_BREAK"} onClick={() => setStatusFilter("ON_BREAK")} icon={Coffee} tone="orange" />
          <SummaryCard
            title="Tamamlanan"
            value={totals.completed}
          selected={statusFilter === "COMPLETED"}
          onClick={() => setStatusFilter("COMPLETED")}
            icon={CheckCircle2}
            tone="teal"
          />
        <SummaryCard title="Başlamayan" value={totals.notStarted} selected={statusFilter === "NOT_STARTED"} onClick={() => setStatusFilter("NOT_STARTED")} icon={XCircle} tone="red" />
        <SummaryCard title="Geç Kalan" value={totals.late} selected={statusFilter === "LATE"} onClick={() => setStatusFilter("LATE")} icon={AlarmClock} tone="amber" />
        <SummaryCard title="Erken Gelen" value={totals.early} selected={statusFilter === "EARLY"} onClick={() => setStatusFilter("EARLY")} icon={Sunrise} tone="green" />
        </section>
      )}

      <section className="min-w-0 overflow-hidden rounded-xl border border-[#dce6eb] dark:border-border bg-white dark:bg-card shadow-sm">
        <div className="grid gap-1.5 border-b border-[#e7edf1] dark:border-border p-2 md:grid-cols-[140px_minmax(0,1fr)]">
          <div className="relative min-w-0">
            <CalendarDays className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#698499] dark:text-muted-foreground" />
            <input
              aria-label="Tarih seç"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-7 w-full min-w-0 rounded-md border border-[#d8e2e9] dark:border-border bg-white dark:bg-card pl-8 pr-2 text-xs text-[#263c52] dark:text-foreground outline-none focus:border-[#228b93]"
            />
          </div>

          <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)] items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_9rem]">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8da0af] dark:text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Personel ara (ad, soyad...)"
                aria-label="Personel ara"
                className="h-7 w-full min-w-0 rounded-md border border-[#d8e2e9] dark:border-border bg-white dark:bg-card pl-8 pr-2 text-xs outline-none placeholder:text-[#92a0ae] dark:placeholder:text-muted-foreground focus:border-[#228b93]"
              />
            </div>
            <select
              aria-label="Mesai durumuna göre filtrele"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              className="h-7 w-full min-w-0 rounded-md border border-[#d8e2e9] dark:border-border bg-white dark:bg-card px-2 text-xs outline-none focus:border-[#228b93]"
            >
              <option value="ALL">Tüm Durumlar</option>
              <option value="WORKING">Çalışıyor</option>
              <option value="ON_BREAK">Molada</option>
              <option value="COMPLETED">Tamamlandı</option>
              <option value="NOT_STARTED">Başlamadı</option>
              <option value="LATE">Geç kalanlar</option>
              <option value="EARLY">Erken gelenler</option>
            </select>
          </div>
          {/* Bölüm seçimi: Mesai Takvimi'ndeki gibi sekmeler */}
          {!missedOnly && departments.length > 1 && (
            <div className="col-span-full min-w-0">
              <Segmented
                label="Bölüm"
                value={departmentFilter}
                options={[{ value: "", label: "Tümü" }, ...departments.map((name) => ({ value: name, label: name }))]}
                onChange={setDepartmentFilter}
              />
            </div>
          )}
        </div>

        <div
          role="region"
          aria-label="Personel durum tablosu"
          tabIndex={0}
          className="max-h-[65dvh] min-h-32 overflow-auto focus-visible:outline-2 focus-visible:outline-[#07616a]"
        >
        <table className={`w-full text-left ${missedOnly ? "min-w-[40rem]" : "min-w-[52rem]"} text-[10px] sm:text-[11px]`}>

          <thead className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[#f2f6f8] bg-[#f2f6f8] dark:bg-muted text-[#3a5268] dark:text-muted-foreground [&_th]:px-1 [&_th]:py-1 [&_th]:font-medium [&_th]:whitespace-nowrap sm:[&_th]:px-2">
            <tr>
              <th scope="col">#</th>
              <th scope="col">Personel</th>
              <th scope="col">Durum</th>
              <th scope="col">İlk Giriş</th>
              <th scope="col">Son Çıkış</th>
              <th scope="col">Çalışma Süresi</th>
              <th scope="col">Mola Süresi</th>
              <th scope="col">Toplam Süre</th>
              <th scope="col">Mesai Teyidi</th>
              {!missedOnly && <th scope="col">Giriş-Çıkış Hareketleri</th>}
            </tr>
          </thead>

          <tbody className="divide-y divide-[#e8eef2] dark:divide-border [&_td]:px-1 [&_td]:whitespace-nowrap sm:[&_td]:px-2">
            {loading ? (
              <tr>
                <td colSpan={missedOnly ? 9 : 10} className="py-8 text-center text-[#71859a] dark:text-muted-foreground">
                  <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
                  Personel kayıtları yükleniyor...
                </td>
              </tr>
            ) : displayedEmployees.length === 0 ? (
              <tr>
                <td colSpan={missedOnly ? 9 : 10} className="py-8 text-center text-[#71859a] dark:text-muted-foreground">
                  {missedOnly
                    ? "Bu tarihte ve filtrelerde teyit alınamayan personel yok."
                    : "Bu filtrelere uygun personel bulunamadı."}
                </td>
              </tr>
            ) : (
              displayedEmployees.map((employee, index) => (
                <PdksDepartmentFragment key={missedOnly ? `${employee.userId}-${employee.presence?.requestedAt}` : employee.userId}>
                  {!missedOnly && (index === 0 || departmentFor(displayedEmployees[index - 1]) !== departmentFor(employee)) && (
                    <tr className="bg-slate-100 dark:bg-muted">
                      <th colSpan={100} scope="row" className="px-2 py-1 text-left text-[11px] font-semibold text-slate-700 dark:text-foreground">
                        {departmentFor(employee)}
                      </th>
                    </tr>
                  )}
                  <tr
                  key={missedOnly ? `${employee.userId}-${employee.presence?.requestedAt}` : employee.userId}
                  className="transition-colors hover:bg-[#f7fafb] dark:hover:bg-accent [&_td]:py-1"
                >
                  <td className="text-[#718398] dark:text-muted-foreground">{index + 1}</td>

                  <td>
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="space-y-0.5">
                        <span className="block font-medium text-[#21374b] dark:text-foreground">{employee.firstName} {employee.lastName}</span>
                        <div className="flex gap-1">
                        <button
                        type="button"
                        aria-haspopup="dialog"
                        className="block w-fit rounded border border-[#b9dde3] dark:border-border px-1.5 py-0.5 text-[10px] font-semibold text-[#07616a] dark:text-primary hover:bg-[#e9f5f7] dark:hover:bg-accent"
                        onClick={() => {
                          const dialog = document.getElementById("pdks-employee-calendar");
                          if (dialog instanceof HTMLDialogElement) {
                            setCalendarEmployee(employee);
                            dialog.showModal();
                          }
                        }}
                      >
                          Mesai Takvimini Gör
                        </button>
                        <Link
                          href={`/csys/personel-takibi/${employee.userId}?ay=${date.slice(0, 7)}`}
                          className="block w-fit rounded border border-[#b9dde3] dark:border-border px-1.5 py-0.5 text-[10px] font-semibold text-[#07616a] dark:text-primary hover:bg-[#e9f5f7] dark:hover:bg-accent"
                        >
                          Aylık Rapor
                        </Link>
                        </div>
                      </div>
                    </div>
                  </td>

                  <td>
                    <span
                      className={`inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 font-medium sm:px-2 ${STATUS_COLORS[employee.status]}`}
                    >
                      <span
                        className={`hidden h-1.5 w-1.5 shrink-0 rounded-full lg:inline-block ${STATUS_DOTS[employee.status]}`}
                      />
                      <span className="min-w-0">{STATUS_LABELS[employee.status]}</span>
                    </span>
                  </td>

                  <td className="tabular-nums text-[#465e75] dark:text-muted-foreground">
                    <span className="block font-medium text-[#132c45] dark:text-foreground">
                      {clockTime(employee.firstClockIn)}
                    </span>
                    {/* Geç / erken etiketi saatin altında; dar sütunda satır kırılmasın */}
                    {(employee.lateMinutes ?? 0) > 0 && (
                      <span className="mt-0.5 inline-flex items-center whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-700 dark:text-amber-300">
                        {lateLabel(employee.lateMinutes ?? 0)}
                      </span>
                    )}
                    {earlyMinutesOf(employee) > 0 && (
                      <span className="mt-0.5 inline-flex items-center whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-emerald-700 dark:text-emerald-300">
                        {earlyLabel(earlyMinutesOf(employee))}
                      </span>
                    )}
                    {employee.shift?.startTime && (
                      <span
                        className="block text-[10px] text-[#8b9daf] dark:text-muted-foreground"
                        title="Mesai başlama saatinden önceki süre çalışmaya sayılmaz"
                      >
                        Mesai {employee.shift.startTime}
                      </span>
                    )}
                  </td>
                  <td className="tabular-nums text-[#465e75] dark:text-muted-foreground">
                    {clockTime(employee.lastClockOut)}
                  </td>
                  <td className="font-medium tabular-nums text-[#203b52] dark:text-foreground">
                    {formatSeconds(employee.netSeconds)}
                  </td>
                  <td className="tabular-nums text-[#465e75] dark:text-muted-foreground">
                    {formatSeconds(employee.breakSeconds)}
                  </td>
                  <td className="font-medium tabular-nums text-[#203b52] dark:text-foreground">
                    {formatSeconds(employee.grossSeconds)}
                  </td>
                  <td className="tabular-nums text-[#465e75] dark:text-muted-foreground">
                    {employee.presence && employee.presence.status !== "CONFIRMED" && (
                      <>
                        <p className="font-semibold text-amber-800 dark:text-amber-300">
                          {clockTime(new Date(Date.parse(employee.presence.requestedAt) - 5 * 60_000).toISOString())} itibarıyla pasif
                        </p>
                        <p>
                          {employee.presence.status === "MISSED"
                            ? `Teyit alınamadı · ${clockTime(employee.presence.expiresAt)}`
                            : "Teyit bekleniyor"}
                        </p>
                      </>
                    )}
                    {employee.presence?.status === "CONFIRMED" && (
                      <p>Teyit edildi · {clockTime(employee.presence.confirmedAt)}</p>
                    )}
                    {!employee.presence && "—"}
                  </td>
                  {!missedOnly && (
                    <td>
                      <ActivityList
                        // Gün değişince açık liste yeniden kapalı başlar
                        key={serverDate}
                        activities={employee.activities ?? []}
                        name={`${employee.firstName} ${employee.lastName}`}
                      />
                    </td>
                  )}
                </tr>
                </PdksDepartmentFragment>
              ))
            )}
          </tbody>
        </table>
        </div>

        <p className="border-t border-[#e8eef2] dark:border-border px-2 py-1 text-[11px] text-[#61758a] dark:text-muted-foreground">
          Toplam {displayedEmployees.length} {missedOnly ? "teyit uyarısı" : "personel"}
        </p>
      </section>

      <p className="flex items-center gap-1.5 px-1 text-[11px] text-[#7b8c9b] dark:text-muted-foreground">
        <Clock3 className="h-3.5 w-3.5 shrink-0" />
        Veriler 30 saniyede bir yenilenir. Aktif mesai süreleri ekranda saniye
        saniye güncellenir.
      </p>
    </main>
  );
}