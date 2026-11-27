"use client";

import { Fragment as PdksDepartmentFragment } from "react";

import { PDKS_SCHEDULED_BREAKS, pdksLunchSeconds } from "@/lib/pdks-lunch";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Clock3,
  Coffee,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Users,
  XCircle,
} from "lucide-react";

import { apiFetch } from "@/lib/api";
import { PdksMesaiTakvimi } from "./pdks-mesai-takvimi";
import { formatPdksDuration, formatPdksTime, type PdksPresence } from "@/lib/pdks";

type EmployeeStatus = "NOT_STARTED" | "WORKING" | "ON_BREAK" | "COMPLETED";

type Employee = {
  userId: number;
  firstName: string;
  lastName: string;
  departments?: string[];  status: EmployeeStatus;
  presence: PdksPresence | null;
  missedPresences?: PdksPresence[];
  firstClockIn: string | null;
  lastClockOut: string | null;
  grossSeconds: number;
  breakSeconds: number;
  netSeconds: number;
};

type AdminResponse = {
  data: {
    date: string;
    serverTime: string;
    total: number;
    items: Employee[];
  };
};

type StatusFilter = "ALL" | EmployeeStatus;

const STATUS_LABELS: Record<EmployeeStatus, string> = {
  NOT_STARTED: "Başlamadı",
  WORKING: "Çalışıyor",
  ON_BREAK: "Molada",
  COMPLETED: "Tamamlandı",
};

const STATUS_COLORS: Record<EmployeeStatus, string> = {
  NOT_STARTED: "bg-slate-100 text-slate-600",
  WORKING: "bg-emerald-50 text-emerald-700",
  ON_BREAK: "bg-amber-50 text-amber-700",
  COMPLETED: "bg-sky-50 text-sky-700",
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
  tone: "blue" | "green" | "orange" | "teal" | "red";
  selected: boolean;
  onClick: () => void;
}) {
  const colors = {
    blue: "bg-blue-50 text-blue-600",
    green: "bg-emerald-50 text-emerald-600",
    orange: "bg-orange-50 text-orange-500",
    teal: "bg-teal-50 text-teal-600",
    red: "bg-red-50 text-red-500",
  };

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className="flex min-h-14 min-w-0 items-center gap-2 rounded-xl border border-[#dce6eb] bg-white px-2.5 py-2 text-left shadow-sm hover:bg-[#f0f8fa] focus-visible:outline-2 focus-visible:outline-[#07616a] aria-pressed:border-[#07616a] aria-pressed:bg-[#e9f5f7]"
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${colors[tone]}`}
      >
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </span>

      <div className="min-w-0">
        <p className="text-xs font-medium leading-4 text-[#526679] [overflow-wrap:anywhere]">
          {title}
        </p>
        <p className="mt-1 text-xl font-semibold leading-none tabular-nums text-[#132c45]">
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

  const lunchSeconds = pdksLunchSeconds(Date.parse(serverTime), elapsedSeconds);

  const liveEmployees = useMemo(
    () =>
      employees.map((employee) => {
        const isWorking = employee.status === "WORKING";
        const isOnBreak = employee.status === "ON_BREAK";

        return {
          ...employee,
          grossSeconds:
            employee.grossSeconds +
            (isWorking || isOnBreak ? elapsedSeconds : 0),
          breakSeconds:
            employee.breakSeconds + (isOnBreak ? elapsedSeconds : isWorking ? lunchSeconds : 0),
          netSeconds:
            employee.netSeconds + (isWorking ? elapsedSeconds - lunchSeconds : 0),
        };
      }),
    [employees, elapsedSeconds, lunchSeconds],
  );

  const totals = useMemo(
    () => ({
      total: employees.length,
      working: employees.filter((item) => item.status === "WORKING").length,
      onBreak: employees.filter((item) => item.status === "ON_BREAK").length,
      completed: employees.filter((item) => item.status === "COMPLETED").length,
      notStarted: employees.filter((item) => item.status === "NOT_STARTED").length,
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
        statusFilter === "ALL" || employee.status === statusFilter;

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
        { header: "Son Çıkış", key: "lastClockOut", width: 14 },
        { header: "Çalışma Süresi", key: "net", width: 19 },
        { header: "Mola Süresi", key: "break", width: 18 },
        { header: "Toplam Süre", key: "gross", width: 18 },
        { header: "Mesai Teyidi", key: "presence", width: 28 },
        { header: "Teyit Sonuç Saati", key: "presenceTime", width: 23 },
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
          lastClockOut: employee.lastClockOut ? formatPdksTime(employee.lastClockOut) : "",
          net: employee.netSeconds / 86400,
          break: employee.breakSeconds / 86400,
          gross: employee.grossSeconds / 86400,
          presence: presence?.status === "MISSED" ? "Teyit alınamadı"
            : presence?.status === "CONFIRMED" ? "Teyit edildi"
            : presence?.status === "PENDING" ? "Teyit bekleniyor" : "",
          presenceTime: presence?.status === "MISSED" ? formatPdksTime(presence.expiresAt)
            : presence?.status === "CONFIRMED" ? formatPdksTime(presence.confirmedAt) : "",
        });
      }
      sheet.autoFilter = { from: "A1", to: "J1" };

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
    .sort((a, b) => departmentFor(a).localeCompare(departmentFor(b), "tr"));

  const missedCount = employees.reduce((total, employee) => total + (employee.missedPresences?.length ?? 0), 0);

  return (
    <main className="w-full min-w-0 space-y-2.5 pb-4 text-[#142b43]">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="mb-1 flex items-center gap-1.5 text-xs text-[#718398]">
            <span>Çalışma Süresi Yönetim Sistemi</span>
            <span>/</span>
            <span className="font-medium text-[#1b495b]">{title}</span>
          </div>

          <div className="flex items-center gap-2">
            <Users className="h-6 w-6 text-[#103f51]" strokeWidth={1.8} />
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              {title}
            </h1>
          </div>

          <p className="mt-1 text-xs text-[#60748b]">
            {missedOnly
              ? "Seçili tarihte teyit alınamayan uzaktan mesailer."
              : "Tüm personellerin günlük mesai, giriş-çıkış ve mola durumlarını takip edin."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {missedOnly && (
            <Link
              href="/csys/personel-takibi"
              className="rounded-lg border border-[#07616a] px-3 py-2 text-xs font-semibold text-[#07616a] hover:bg-[#e5f3f4]"
            >
              Personel Takibi
            </Link>
          )}
          {!missedOnly && (
            <button
              type="button"
              disabled={!canExport}
              onClick={() => void downloadExcel()}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                : <Download className="h-4 w-4" aria-hidden="true" />}
              {exporting ? "Hazırlanıyor…" : "Excel İndir"}
            </button>
          )}

          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void loadEmployees()}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-[#07616a] px-3 text-xs font-medium text-white transition hover:bg-[#064e56] disabled:opacity-60"
          >
            {refreshing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Yenile
          </button>

          <span className="basis-full text-xs text-[#7c8da0] sm:text-right">
            {serverTime
              ? `Son güncelleme: ${formatPdksTime(serverTime)}`
              : "Veriler yükleniyor"}
          </span>
        </div>
      </header>

      {missedOnly && (
        <section aria-label="Planlı mola saatleri" className="rounded-xl border border-slate-200 bg-white p-4">
          <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <div>
              <dt className="text-slate-600">Günlük net hedef</dt>
              <dd className="font-semibold text-slate-900">
                {formatPdksDuration((9 * 60 + 45 - PDKS_SCHEDULED_BREAKS.reduce(
                  (total, [start, end]) => total + end - start,
                  0,
                )) * 60)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-600">Toplam planlı mola</dt>
              <dd className="font-semibold text-slate-900">
                {PDKS_SCHEDULED_BREAKS.reduce((total, [start, end]) => total + end - start, 0)} dk
              </dd>
            </div>
          </dl>
          <ul className="mt-3 flex flex-wrap gap-2 text-xs text-slate-700">
            {PDKS_SCHEDULED_BREAKS.map(([start, end]) => (
              <li key={start} className="rounded-md bg-slate-100 px-2 py-1">
                {formatPdksDuration(start * 60).slice(0, 5)}–{formatPdksDuration(end * 60).slice(0, 5)}
                {" · "}{end - start} dk
              </li>
            ))}
          </ul>
        </section>
      )}

      <dialog
        id="pdks-employee-calendar"
        aria-labelledby="pdks-employee-calendar-title"
        onClose={() => setCalendarEmployee(null)}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-xl bg-white p-4 shadow-xl backdrop:bg-slate-900/40"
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
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {error ?? exportError}
        </div>
      )}

      {missedOnly ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
          <p className="text-xs font-semibold">Teyit Alınamayan Denemeler</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{loading || error ? "—" : missedCount}</p>
        </section>
      ) : (
        <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <SummaryCard title="Toplam Personel" value={totals.total} selected={statusFilter === "ALL"} onClick={() => setStatusFilter("ALL")} icon={Users} tone="blue" />
        <SummaryCard title="Çalışan" value={totals.working} selected={statusFilter === "WORKING"} onClick={() => setStatusFilter("WORKING")} icon={Play} tone="green" />
        <SummaryCard title="Molada" value={totals.onBreak} selected={statusFilter === "ON_BREAK"} onClick={() => setStatusFilter("ON_BREAK")} icon={Coffee} tone="orange" />
          <SummaryCard
            title="Mesaisi Tamamlanan"
            value={totals.completed}
          selected={statusFilter === "COMPLETED"}
          onClick={() => setStatusFilter("COMPLETED")}
            icon={CheckCircle2}
            tone="teal"
          />
        <SummaryCard title="Başlamayan" value={totals.notStarted} selected={statusFilter === "NOT_STARTED"} onClick={() => setStatusFilter("NOT_STARTED")} icon={XCircle} tone="red" />
        </section>
      )}

      <section className="min-w-0 overflow-hidden rounded-xl border border-[#dce6eb] bg-white shadow-sm">
        <div className="grid gap-2 border-b border-[#e7edf1] p-2.5 md:grid-cols-[150px_minmax(0,1fr)_145px]">
          <div className="relative min-w-0">
            <CalendarDays className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#698499]" />
            <input
              aria-label="Tarih seç"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-8 w-full min-w-0 rounded-lg border border-[#d8e2e9] bg-white pl-8 pr-2 text-xs text-[#263c52] outline-none focus:border-[#228b93]"
            />
          </div>

          <div className="grid col-span-full w-full min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,6rem)_minmax(0,7rem)] items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_8rem_10rem]">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8da0af]" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Personel ara (ad, soyad...)"
                aria-label="Personel ara"
                className="h-8 w-full min-w-0 rounded-lg border border-[#d8e2e9] bg-white pl-8 pr-2 text-xs outline-none placeholder:text-[#92a0ae] focus:border-[#228b93]"
              />
            </div>
            <select
              aria-label="Mesai durumuna göre filtrele"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              className="h-8 w-full min-w-0 rounded-lg border border-[#d8e2e9] bg-white px-2 text-xs outline-none focus:border-[#228b93]"
            >
              <option value="ALL">Tüm Durumlar</option>
              <option value="WORKING">Çalışıyor</option>
              <option value="ON_BREAK">Molada</option>
              <option value="COMPLETED">Tamamlandı</option>
              <option value="NOT_STARTED">Başlamadı</option>
            </select>
            {!missedOnly && (
            <select aria-label="Departmana göre filtrele" value={departmentFilter}
              onChange={(event) => setDepartmentFilter(event.target.value)}
              className="h-8 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-xs">
              <option value="">Tüm departmanlar</option>
              {departments.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
          </div>
        </div>

        <div
          role="region"
          aria-label="Personel durum tablosu"
          tabIndex={0}
          className="max-h-[65dvh] min-h-32 overflow-auto focus-visible:outline-2 focus-visible:outline-[#07616a]"
        >
        <table className="w-full min-w-[42rem] table-fixed text-left text-[10px] sm:text-[11px] lg:text-xs">
          <colgroup>
            <col className="w-[5%]" />
            <col className="w-[19%]" />
            <col className="w-[13%]" />
            <col className="w-[11%]" />
            <col className="w-[11%]" />
            <col className="w-[13%]" />
            <col className="w-[9%]" />
            <col className="w-[10%]" />
            <col className="w-[13%]" />
          </colgroup>

          <thead className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[#f2f6f8] bg-[#f2f6f8] text-[#3a5268] [&_th]:px-1 [&_th]:py-1.5 [&_th]:font-medium [&_th]:[overflow-wrap:anywhere] sm:[&_th]:px-2">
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
            </tr>
          </thead>

          <tbody className="divide-y divide-[#e8eef2] [&_td]:px-1 [&_td]:[overflow-wrap:anywhere] sm:[&_td]:px-2">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-[#71859a]">
                  <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
                  Personel kayıtları yükleniyor...
                </td>
              </tr>
            ) : displayedEmployees.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-[#71859a]">
                  {missedOnly
                    ? "Bu tarihte ve filtrelerde teyit alınamayan personel yok."
                    : "Bu filtrelere uygun personel bulunamadı."}
                </td>
              </tr>
            ) : (
              displayedEmployees.map((employee, index) => (
                <PdksDepartmentFragment key={missedOnly ? `${employee.userId}-${employee.presence?.requestedAt}` : employee.userId}>
                  {!missedOnly && (index === 0 || departmentFor(displayedEmployees[index - 1]) !== departmentFor(employee)) && (
                    <tr className="bg-slate-100">
                      <th colSpan={100} scope="row" className="px-3 py-2 text-left text-xs font-semibold text-slate-700">
                        {departmentFor(employee)}
                      </th>
                    </tr>
                  )}
                  <tr
                  key={missedOnly ? `${employee.userId}-${employee.presence?.requestedAt}` : employee.userId}
                  className="transition-colors hover:bg-[#f7fafb] [&_td]:py-1.5"
                >
                  <td className="text-[#718398]">{index + 1}</td>

                  <td>
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="space-y-1.5">
                        <span className="block font-medium text-[#21374b]">{employee.firstName} {employee.lastName}</span>
                        <button
                        type="button"
                        aria-haspopup="dialog"
                        className="block w-fit rounded-md border border-[#b9dde3] px-2 py-1 text-xs font-semibold text-[#07616a] hover:bg-[#e9f5f7]"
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

                  <td className="tabular-nums text-[#465e75]">
                    {clockTime(employee.firstClockIn)}
                  </td>
                  <td className="tabular-nums text-[#465e75]">
                    {clockTime(employee.lastClockOut)}
                  </td>
                  <td className="font-medium tabular-nums text-[#203b52]">
                    {formatSeconds(employee.netSeconds)}
                  </td>
                  <td className="tabular-nums text-[#465e75]">
                    {formatSeconds(employee.breakSeconds)}
                  </td>
                  <td className="font-medium tabular-nums text-[#203b52]">
                    {formatSeconds(employee.grossSeconds)}
                  </td>
                  <td className="tabular-nums text-[#465e75]">
                    {employee.presence && employee.presence.status !== "CONFIRMED" && (
                      <>
                        <p className="font-semibold text-amber-800">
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
                </tr>
                </PdksDepartmentFragment>
              ))
            )}
          </tbody>
        </table>
        </div>

        <p className="border-t border-[#e8eef2] px-3 py-1.5 text-xs text-[#61758a]">
          Toplam {displayedEmployees.length} {missedOnly ? "teyit uyarısı" : "personel"}
        </p>
      </section>

      <p className="flex items-center gap-1.5 px-1 text-xs text-[#7b8c9b]">
        <Clock3 className="h-3.5 w-3.5 shrink-0" />
        Veriler 30 saniyede bir yenilenir. Aktif mesai süreleri ekranda saniye
        saniye güncellenir.
      </p>
    </main>
  );
}