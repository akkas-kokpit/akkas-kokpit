
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coffee,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Users,
  XCircle,
} from "lucide-react";

import { apiFetch } from "@/lib/api";
import {
  formatPdksDuration,
  formatPdksTime,
} from "@/lib/pdks";

type EmployeeStatus =
  | "NOT_STARTED"
  | "WORKING"
  | "ON_BREAK"
  | "COMPLETED";

type Employee = {
  userId: number;
  firstName: string;
  lastName: string;
  status: EmployeeStatus;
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

const PAGE_SIZE = 10;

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
  return formatPdksDuration(
    Math.max(0, Math.floor(seconds)),
  );
}

function clockTime(value: string | null) {
  return value ? formatPdksTime(value) : "—";
}

function initials(employee: Employee) {
  return (
    `${employee.firstName.charAt(0)}${employee.lastName.charAt(0)}`
      .toLocaleUpperCase("tr-TR")
  );
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  tone,
}: {
  title: string;
  value: number;
  icon: typeof Users;
  tone: "blue" | "green" | "orange" | "teal" | "red";
}) {
  const colors = {
    blue: "bg-blue-50 text-blue-600",
    green: "bg-emerald-50 text-emerald-600",
    orange: "bg-orange-50 text-orange-500",
    teal: "bg-teal-50 text-teal-600",
    red: "bg-red-50 text-red-500",
  };

  return (
    <div className="flex min-h-[100px] items-center gap-3 rounded-2xl border border-[#dce6eb] bg-white px-4 py-4 shadow-sm">
      <span
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${colors[tone]}`}
      >
        <Icon className="h-5 w-5" strokeWidth={1.8} />
      </span>

      <div className="min-w-0">
        <p className="text-[12px] font-medium leading-5 text-[#526679]">
          {title}
        </p>

        <p className="mt-1 text-[27px] font-semibold leading-none tabular-nums text-[#132c45]">
          {value}
        </p>
      </div>
    </div>
  );
}

export function PdksPersonelTakibiScreen() {
  const [date, setDate] = useState(getIstanbulToday);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [serverDate, setServerDate] = useState("");
  const [serverTime, setServerTime] = useState("");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<StatusFilter>("ALL");

  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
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

  // Çalışanların sürelerini anlık güncelle.
  // Geçmiş tarihlerin kayıtları sabit kalır.
  const elapsedSeconds = isToday
    ? Math.max(0, Math.floor((now - snapshotAt) / 1000))
    : 0;

  const liveEmployees = useMemo(
    () =>
      employees.map((employee) => {
        const active =
          employee.status === "WORKING" ||
          employee.status === "ON_BREAK";

        const extraGross = active ? elapsedSeconds : 0;
        const extraBreak =
          employee.status === "ON_BREAK"
            ? elapsedSeconds
            : 0;
        const extraNet =
          employee.status === "WORKING"
            ? elapsedSeconds
            : 0;

        return {
          ...employee,
          grossSeconds:
            employee.grossSeconds + extraGross,
          breakSeconds:
            employee.breakSeconds + extraBreak,
          netSeconds:
            employee.netSeconds + extraNet,
        };
      }),
    [employees, elapsedSeconds],
  );

  const totals = useMemo(() => {
    return {
      total: liveEmployees.length,
      working: liveEmployees.filter(
        (item) => item.status === "WORKING",
      ).length,
      onBreak: liveEmployees.filter(
        (item) => item.status === "ON_BREAK",
      ).length,
      completed: liveEmployees.filter(
        (item) => item.status === "COMPLETED",
      ).length,
      notStarted: liveEmployees.filter(
        (item) => item.status === "NOT_STARTED",
      ).length,
    };
  }, [liveEmployees]);

  const filteredEmployees = useMemo(() => {
    const query = search
      .trim()
      .toLocaleLowerCase("tr-TR");

    return liveEmployees.filter((employee) => {
      const fullName =
        `${employee.firstName} ${employee.lastName}`
          .toLocaleLowerCase("tr-TR");

      const matchesSearch =
        !query || fullName.includes(query);

      const matchesStatus =
        statusFilter === "ALL" ||
        employee.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [liveEmployees, search, statusFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredEmployees.length / PAGE_SIZE),
  );

  const currentPage = Math.min(page, totalPages);

  const visibleEmployees = filteredEmployees.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  function updateSearch(value: string) {
    setSearch(value);
    setPage(1);
  }

  function updateStatus(value: StatusFilter) {
    setStatusFilter(value);
    setPage(1);
  }

  return (
    <main className="w-full space-y-5 pb-10 text-[#142b43]">
      {/* SAYFA BAŞLIĞI */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-3 flex items-center gap-2 text-[13px] text-[#718398]">
            <span>PDKS</span>
            <span>/</span>
            <span className="font-medium text-[#1b495b]">
              Personel Takibi
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Users
              className="h-8 w-8 text-[#103f51]"
              strokeWidth={1.8}
            />

            <h1 className="text-[26px] font-semibold tracking-tight sm:text-[29px]">
              Personel Takibi
            </h1>
          </div>

          <p className="mt-2 text-[13px] text-[#60748b] sm:text-[14px]">
            Tüm personellerin günlük mesai, giriş-çıkış
            ve mola durumlarını takip edin.
          </p>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void loadEmployees()}
            className="flex h-10 items-center gap-2 rounded-xl bg-[#07616a] px-4 text-[13px] font-medium text-white transition hover:bg-[#064e56] disabled:opacity-60"
          >
            {refreshing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}

            Yenile
          </button>

          <span className="text-xs text-[#7c8da0]">
            {serverTime
              ? `Son güncelleme: ${formatPdksTime(serverTime)}`
              : "Veriler yükleniyor"}
          </span>
        </div>
      </header>

      {/* HATA */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {/* ÖZET KARTLARI */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-5">
        <SummaryCard
          title="Toplam Personel"
          value={totals.total}
          icon={Users}
          tone="blue"
        />

        <SummaryCard
          title="Çalışan"
          value={totals.working}
          icon={Play}
          tone="green"
        />

        <SummaryCard
          title="Molada"
          value={totals.onBreak}
          icon={Coffee}
          tone="orange"
        />

        <SummaryCard
          title="Mesaisi Tamamlanan"
          value={totals.completed}
          icon={CheckCircle2}
          tone="teal"
        />

        <SummaryCard
          title="Başlamayan"
          value={totals.notStarted}
          icon={XCircle}
          tone="red"
        />
      </section>

      {/* TABLO KARTI */}
      <section className="overflow-hidden rounded-2xl border border-[#dce6eb] bg-white shadow-sm">
        {/* FİLTRELER */}
        <div className="grid gap-3 border-b border-[#e7edf1] p-4 md:grid-cols-[200px_minmax(0,1fr)_190px]">
          <div className="relative">
            <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#698499]" />

            <input
              aria-label="Tarih seç"
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setPage(1);
              }}
              className="h-11 w-full rounded-xl border border-[#d8e2e9] bg-white pl-10 pr-3 text-[13px] text-[#263c52] outline-none focus:border-[#228b93]"
            />
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8da0af]" />

            <input
              type="search"
              value={search}
              onChange={(event) =>
                updateSearch(event.target.value)
              }
              placeholder="Personel ara (ad, soyad...)"
              aria-label="Personel ara"
              className="h-11 w-full rounded-xl border border-[#d8e2e9] bg-white pl-10 pr-4 text-[13px] outline-none placeholder:text-[#92a0ae] focus:border-[#228b93]"
            />
          </div>

          <select
            aria-label="Mesai durumuna göre filtrele"
            value={statusFilter}
            onChange={(event) =>
              updateStatus(event.target.value as StatusFilter)
            }
            className="h-11 w-full rounded-xl border border-[#d8e2e9] bg-white px-3 text-[13px] outline-none focus:border-[#228b93]"
          >
            <option value="ALL">Tüm Durumlar</option>
            <option value="WORKING">Çalışıyor</option>
            <option value="ON_BREAK">Molada</option>
            <option value="COMPLETED">Tamamlandı</option>
            <option value="NOT_STARTED">Başlamadı</option>
          </select>
        </div>

        {/* PERSONEL TABLOSU */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-[13px]">
            <thead className="bg-[#f2f6f8] text-[#3a5268]">
              <tr>
                <th className="w-12 px-4 py-3.5 font-medium">
                  #
                </th>

                <th className="px-4 py-3.5 font-medium">
                  Personel
                </th>

                <th className="px-4 py-3.5 font-medium">
                  Durum
                </th>

                <th className="px-4 py-3.5 font-medium">
                  İlk Giriş
                </th>

                <th className="px-4 py-3.5 font-medium">
                  Son Çıkış
                </th>

                <th className="px-4 py-3.5 font-medium">
                  Çalışma Süresi
                </th>

                <th className="px-4 py-3.5 font-medium">
                  Mola Süresi
                </th>

                <th className="px-4 py-3.5 font-medium">
                  Toplam Süre
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#e8eef2]">
              {loading ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-16 text-center text-[#71859a]"
                  >
                    <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin" />
                    Personel kayıtları yükleniyor...
                  </td>
                </tr>
              ) : visibleEmployees.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-14 text-center text-[#71859a]"
                  >
                    Bu filtrelere uygun personel bulunamadı.
                  </td>
                </tr>
              ) : (
                visibleEmployees.map((employee, index) => (
                  <tr
                    key={employee.userId}
                    className="transition-colors hover:bg-[#f7fafb]"
                  >
                    <td className="px-4 py-3 text-[#718398]">
                      {(currentPage - 1) * PAGE_SIZE +
                        index +
                        1}
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e8f0f8] text-[11px] font-semibold text-[#325a7c]">
                          {initials(employee)}
                        </span>

                        <span className="font-medium text-[#21374b]">
                          {employee.firstName}{" "}
                          {employee.lastName}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-medium ${STATUS_COLORS[employee.status]}`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${STATUS_DOTS[employee.status]}`}
                        />

                        {STATUS_LABELS[employee.status]}
                      </span>
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-[#465e75]">
                      {clockTime(employee.firstClockIn)}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-[#465e75]">
                      {clockTime(employee.lastClockOut)}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums text-[#203b52]">
                      {formatSeconds(employee.netSeconds)}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-[#465e75]">
                      {formatSeconds(employee.breakSeconds)}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums text-[#203b52]">
                      {formatSeconds(employee.grossSeconds)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* SAYFALAMA */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8eef2] px-4 py-4">
          <p className="text-[12px] text-[#61758a]">
            Toplam {filteredEmployees.length} personel
            {filteredEmployees.length > 0 && (
              <>
                {" · "}
                {(currentPage - 1) * PAGE_SIZE + 1}
                {"–"}
                {Math.min(
                  currentPage * PAGE_SIZE,
                  filteredEmployees.length,
                )}{" "}
                gösteriliyor
              </>
            )}
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() =>
                setPage((value) =>
                  Math.max(1, value - 1),
                )
              }
              aria-label="Önceki sayfa"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#dce6eb] text-[#4b687d] disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <span className="min-w-[75px] text-center text-xs tabular-nums text-[#52687b]">
              {currentPage} / {totalPages}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() =>
                setPage((value) => value + 1)
              }
              aria-label="Sonraki sayfa"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#dce6eb] text-[#4b687d] disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      <p className="flex items-center gap-2 px-1 text-xs text-[#7b8c9b]">
        <Clock3 className="h-4 w-4" />
        Veriler 30 saniyede bir yenilenir. Aktif mesai
        süreleri ekranda saniye saniye güncellenir.
      </p>
    </main>
  );
}
