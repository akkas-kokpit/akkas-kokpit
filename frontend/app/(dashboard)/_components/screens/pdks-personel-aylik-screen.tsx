"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlarmClock,
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  CalendarX,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coffee,
  Download,
  Home,
  Hourglass,
  Loader2,
  Scale,
  TreePalm,
} from "lucide-react";

import {
  formatPdksDuration,
  formatPdksTime,
  getPdksEmployeeMonth,
  type PdksEvent,
  type PdksMonthDay,
  type PdksMonthReport,
} from "@/lib/pdks";

/* ------------------------------------------------------------------ */
/* Yardımcılar                                                         */
/* ------------------------------------------------------------------ */

export const WEEKDAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
export const monthTitle = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });

export function istanbulMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit",
  }).formatToParts();
  const part = (key: string) => parts.find(({ type }) => type === key)?.value;
  return `${part("year")}-${part("month")}`;
}

function shiftMonth(month: string, delta: number) {
  const [year, m] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, m - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

/** Saniye → "8 sa 05 dk" ya da negatifse "-1 sa 10 dk" */
export function hm(seconds: number) {
  const sign = seconds < 0 ? "-" : "";
  const total = Math.round(Math.abs(seconds) / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${sign}${h} sa ${String(m).padStart(2, "0")} dk`;
}

function lateText(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h ? `${h} sa ` : ""}${m ? `${m} dk` : ""}`.trim();
}

export type DayKind =
  | "future" | "today" | "holiday" | "weekend" | "leave"
  | "absent" | "complete" | "short" | "extra";

export const KIND_LABEL: Record<DayKind, string> = {
  future: "—",
  today: "Bugün",
  holiday: "Resmi tatil",
  weekend: "Hafta sonu",
  leave: "İzinli",
  absent: "Gelmedi",
  complete: "Tamamlandı",
  short: "Eksik",
  extra: "Ek çalışma",
};

const KIND_STYLE: Record<DayKind, string> = {
  future: "text-slate-400 dark:text-muted-foreground",
  today: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  holiday: "bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300",
  weekend: "text-slate-500 dark:text-muted-foreground",
  leave: "bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300",
  absent: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
  complete: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  short: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  extra: "bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
};

export type DayRow = {
  day: PdksMonthDay;
  kind: DayKind;
  /** Bu gün için beklenen net çalışma (sn); hafta sonu / tatil / tam gün izin 0 */
  expected: number;
  net: number;
  breakSeconds: number;
  gross: number;
  late: number;
  remote: boolean;
  leaveText: string;
};

function leaveText(day: PdksMonthDay) {
  return (day.report?.approvedLeaves ?? []).map(({ period, startTime, endTime }) => {
    if (period === "FULL_DAY") return "Tam gün izin";
    if (period === "MORNING") return "Öğleden önce izin";
    if (period === "AFTERNOON") return "Öğleden sonra izin";
    return `Saatlik izin ${startTime ?? "—"}–${endTime ?? "—"}`;
  }).join(", ");
}

export function buildRow(day: PdksMonthDay, today: string): DayRow {
  const report = day.report;
  const leave = leaveText(day);
  if (!report) {
    return { day, kind: "future", expected: 0, net: 0, breakSeconds: 0, gross: 0, late: 0, remote: false, leaveText: leave };
  }
  // Özel çalışma günü (ör. cumartesi mesaisi) tatil olsa da iş günüdür
  const offDay = !isWorkday(day);
  const fullLeave = (report.approvedLeaves ?? []).some(({ period }) => period === "FULL_DAY");
  const expected = offDay || fullLeave ? 0 : report.dailyTargetMinutes * 60;
  const worked = report.grossSeconds > 0 || report.events.length > 0;

  let kind: DayKind;
  if (fullLeave && !worked) kind = "leave";
  else if (offDay) kind = worked ? "extra" : day.holiday ? "holiday" : "weekend";
  else if (day.date === today && report.netSeconds < expected) kind = "today";
  else if (!worked) kind = "absent";
  else kind = report.netSeconds >= expected ? "complete" : "short";

  return {
    day,
    kind,
    expected,
    net: report.netSeconds,
    breakSeconds: report.breakSeconds,
    gross: report.grossSeconds,
    late: report.lateMinutes ?? 0,
    remote: Boolean(report.hasRemote),
    leaveText: leave,
  };
}

const LOCATION_TEXT: Record<string, string> = {
  INSIDE: "ofis konumunda",
  OUTSIDE: "ofis dışında",
  UNVERIFIED: "konum doğrulanamadı",
};

export function eventText(event: PdksEvent) {
  const source = event.isRemote
    ? "uzaktan"
    : event.locationStatus
      ? `QR · ${LOCATION_TEXT[event.locationStatus] ?? event.locationStatus}`
      : "";
  const label = {
    CLOCK_IN: event.isRemote ? "Uzaktan mesai başladı" : event.locationStatus ? "QR ile giriş" : "Giriş",
    CLOCK_OUT: event.locationStatus ? "QR ile çıkış" : "Çıkış",
    BREAK_START: "Mola başladı",
    BREAK_END: "Moladan dönüldü",
  }[event.type];
  return { label, source };
}

function dayLabel(day: PdksMonthDay) {
  const [, m, d] = day.date.split("-");
  return `${d}.${m} ${WEEKDAYS[day.weekday]}`;
}

/* ------------------------------------------------------------------ */
/* Excel                                                               */
/* ------------------------------------------------------------------ */

async function downloadExcel(data: PdksMonthReport, rows: DayRow[], totals: ReturnType<typeof sumRows>) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const name = `${data.employee.firstName} ${data.employee.lastName}`;
  const header = (sheet: import("exceljs").Worksheet) => {
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07616A" } };
  };

  // Özet
  const summary = workbook.addWorksheet("Özet");
  summary.columns = [{ header: "Bilgi", key: "k", width: 32 }, { header: "Değer", key: "v", width: 34 }];
  header(summary);
  const shift = data.shift;
  [
    ["Personel", name],
    ["Departman", data.employee.departments.join(", ") || "—"],
    ["Ay", monthTitle.format(new Date(`${data.month}-01T00:00:00Z`))],
    ["Mesai", shift?.startTime ? `${shift.startTime}–${shift.endTime ?? "—"}${shift.name ? ` (${shift.name})` : ""}` : "—"],
    ["Günlük net hedef", hm(data.dailyTargetMinutes * 60)],
    ["Ay hedefi", `${hm(totals.monthTarget)} (${totals.monthWorkdays} iş günü)`],
    ["Çalışılan (net)", `${hm(totals.net)} (%${totals.progress})`],
    ["Kalan çalışma", hm(totals.remaining)],
    ["Kalan iş günü", totals.remainingWorkdays],
    ["Günde ortalama gereken", totals.remainingWorkdays ? hm(totals.perDayNeeded) : "—"],
    ["Çalışılan gün", totals.workedDays],
    ["Bugüne kadar beklenen", hm(totals.expected)],
    ["Bugüne kadar fark (fazla / eksik)", hm(totals.net - totals.expected)],
    ["Eksik kalan gün", totals.shortDays],
    ["Toplam mola", hm(totals.breakSeconds)],
    ["Geç kalınan gün", totals.lateDays],
    ["Toplam geç kalma", `${totals.lateMinutes} dk`],
    ["Gelmediği iş günü", totals.absentDays],
    ["İzinli gün", totals.leaveDays],
    ["Uzaktan çalışılan gün", totals.remoteDays],
    ["Geç kalma toleransı", `${data.lateToleranceMinutes} dk`],
  ].forEach(([k, v]) => summary.addRow({ k, v }));

  // Günlük
  const daily = workbook.addWorksheet("Günlük", { views: [{ state: "frozen", ySplit: 1 }] });
  daily.columns = [
    { header: "Tarih", key: "date", width: 12 },
    { header: "Gün", key: "weekday", width: 7 },
    { header: "Durum", key: "status", width: 15 },
    { header: "Mesai", key: "shift", width: 13 },
    { header: "İlk Giriş", key: "first", width: 10 },
    { header: "Son Çıkış", key: "last", width: 10 },
    { header: "Geç (dk)", key: "late", width: 9 },
    { header: "Net Çalışma", key: "net", width: 12 },
    { header: "Mola", key: "break", width: 10 },
    { header: "Toplam", key: "gross", width: 10 },
    { header: "Beklenen", key: "expected", width: 11 },
    { header: "Fark", key: "diff", width: 10 },
    { header: "Uzaktan", key: "remote", width: 9 },
    { header: "İzin / Tatil", key: "note", width: 30 },
  ];
  header(daily);
  for (const key of ["net", "break", "gross", "expected"]) daily.getColumn(key).numFmt = "[h]:mm";
  daily.getColumn("diff").numFmt = "[h]:mm;-[h]:mm";
  for (const row of rows) {
    const report = row.day.report;
    const past = row.kind !== "future";
    daily.addRow({
      date: row.day.date.split("-").reverse().join("."),
      weekday: WEEKDAYS[row.day.weekday],
      status: KIND_LABEL[row.kind],
      shift: report?.shift?.startTime ? `${report.shift.startTime}–${report.shift.endTime ?? ""}` : "",
      first: report?.firstClockIn ? formatPdksTime(report.firstClockIn) : "",
      last: report?.lastClockOut ? formatPdksTime(report.lastClockOut) : "",
      late: row.late || "",
      net: past ? row.net / 86400 : "",
      break: past ? row.breakSeconds / 86400 : "",
      gross: past ? row.gross / 86400 : "",
      expected: past ? row.expected / 86400 : "",
      diff: past && row.kind !== "today" ? (row.net - row.expected) / 86400 : "",
      remote: row.remote ? "Evet" : "",
      note: [
        row.day.special ? `Özel çalışma günü ${row.day.special.startTime ?? ""}–${row.day.special.endTime ?? ""}` : null,
        row.day.holiday?.name,
        row.leaveText,
      ].filter(Boolean).join(" · "),
    });
  }
  const totalRow = daily.addRow({
    date: "TOPLAM",
    net: totals.net / 86400,
    break: totals.breakSeconds / 86400,
    gross: totals.gross / 86400,
    expected: totals.expected / 86400,
    diff: (totals.net - totals.expected) / 86400,
    late: totals.lateMinutes || "",
  });
  totalRow.font = { bold: true };
  daily.autoFilter = { from: "A1", to: "N1" };

  // Hareketler
  const moves = workbook.addWorksheet("Hareketler", { views: [{ state: "frozen", ySplit: 1 }] });
  moves.columns = [
    { header: "Tarih", key: "date", width: 12 },
    { header: "Saat", key: "time", width: 9 },
    { header: "Hareket", key: "label", width: 24 },
    { header: "Kaynak / Konum", key: "source", width: 30 },
  ];
  header(moves);
  for (const row of rows) {
    for (const event of row.day.report?.events ?? []) {
      const { label, source } = eventText(event);
      moves.addRow({
        date: row.day.date.split("-").reverse().join("."),
        time: formatPdksTime(event.occurredAt),
        label,
        source,
      });
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `csys-aylik-${name.toLocaleLowerCase("tr-TR").replace(/[^a-z0-9çğıöşü]+/g, "-")}-${data.month}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function isWorkday(day: PdksMonthDay) {
  if (day.special) return true;
  return day.weekday !== 0 && day.weekday !== 6 && !(day.holiday && !day.holiday.half);
}

export function sumRows(rows: DayRow[], dailyTargetSeconds: number) {
  const counted = rows.filter((row) => row.kind !== "future" && row.kind !== "today");
  const started = rows.filter((row) => row.kind !== "future");
  const futureRows = rows.filter((row) => row.kind === "future" && isWorkday(row.day));
  const futureWorkdays = futureRows.length;
  // Gelecek özel çalışma günü kendi hedefiyle, diğer iş günleri günlük hedefle
  const futureTarget = futureRows.reduce((t, row) =>
    t + (row.day.special ? row.day.special.targetMinutes * 60 : dailyTargetSeconds), 0);
  const todayOpen = rows.some((row) => row.kind === "today");
  // Ay hedefi: geçmiş günlerin (izin düşülmüş) hedefi + bugün + kalan iş günleri
  const monthTarget = started.reduce((t, r) => t + r.expected, 0) + futureTarget;
  const net = started.reduce((t, r) => t + r.net, 0);
  const remaining = Math.max(0, monthTarget - net);
  const remainingWorkdays = futureWorkdays + (todayOpen ? 1 : 0);
  return {
    monthTarget,
    monthWorkdays: rows.filter((row) => isWorkday(row.day)).length,
    remaining,
    remainingWorkdays,
    perDayNeeded: remainingWorkdays ? remaining / remainingWorkdays : 0,
    progress: monthTarget ? Math.min(100, Math.round((net / monthTarget) * 100)) : 0,
    net,
    // Bugün henüz bitmediği için beklenene katılmaz
    expected: counted.reduce((t, r) => t + r.expected, 0),
    breakSeconds: started.reduce((t, r) => t + r.breakSeconds, 0),
    gross: started.reduce((t, r) => t + r.gross, 0),
    workedDays: started.filter((r) => r.gross > 0).length,
    lateDays: started.filter((r) => r.late > 0).length,
    lateMinutes: started.reduce((t, r) => t + r.late, 0),
    absentDays: counted.filter((r) => r.kind === "absent").length,
    shortDays: counted.filter((r) => r.kind === "short").length,
    leaveDays: started.filter((r) => r.kind === "leave").length,
    remoteDays: started.filter((r) => r.remote).length,
  };
}

/* ------------------------------------------------------------------ */
/* Ekran                                                               */
/* ------------------------------------------------------------------ */

function Tile({ icon: Icon, label, value, hint, tone = "slate" }: {
  icon: typeof Clock3;
  label: string;
  value: string | number;
  hint?: string;
  tone?: "slate" | "green" | "red" | "amber" | "violet" | "teal";
}) {
  const tones = {
    slate: "bg-slate-50 text-slate-600 dark:bg-muted dark:text-muted-foreground",
    green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400",
    red: "bg-red-50 text-red-500 dark:bg-red-950/40",
    amber: "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400",
    violet: "bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400",
    teal: "bg-teal-50 text-teal-600 dark:bg-teal-950/40 dark:text-teal-400",
  };
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-[#dce6eb] bg-white px-3 py-2.5 shadow-sm dark:border-border dark:bg-card">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${tones[tone]}`}>
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-[#526679] dark:text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-lg font-semibold leading-tight tabular-nums text-[#132c45] dark:text-foreground">{value}</p>
        {hint && <p className="text-[11px] text-[#7c8da0] dark:text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

export function PdksPersonelAylikScreen() {
  const params = useParams<{ userId: string }>();
  const userId = Number(params.userId);
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryMonth = searchParams.get("ay");
  const month = queryMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(queryMonth) ? queryMonth : istanbulMonth();

  const [data, setData] = useState<PdksMonthReport | null>(null);
  const [error, setError] = useState<{ month: string; message: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPdksEmployeeMonth(userId, month)
      .then((result) => {
        if (!cancelled) { setData(result); setError(null); }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError({ month, message: err instanceof Error ? err.message : "Rapor yüklenemedi." });
      });
    return () => { cancelled = true; };
  }, [userId, month, reload]);

  const current = data?.month === month && data.employee.id === userId ? data : null;
  const loading = !current && error?.month !== month;
  const rows = useMemo(() => current ? current.days.map((day) => buildRow(day, current.today)) : [], [current]);
  const totals = useMemo(() => sumRows(rows, (current?.dailyTargetMinutes ?? 0) * 60), [rows, current]);
  const shift = current?.shift;
  const diff = totals.net - totals.expected;

  function goMonth(next: string) {
    setOpen(new Set());
    router.replace(`/csys/personel-takibi/${userId}?ay=${next}`, { scroll: false });
  }

  function toggle(date: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date); else next.add(date);
      return next;
    });
  }

  async function exportExcel() {
    if (!current) return;
    setExporting(true);
    try {
      await downloadExcel(current, rows, totals);
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="w-full min-w-0 space-y-3 pb-6 text-[#142b43] dark:text-foreground">
      {/* Başlık */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/csys/personel-takibi"
            className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-[#07616a] hover:underline dark:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Tüm Personel Takibi
          </Link>
          <h1 className="text-xl font-semibold leading-tight">
            {current ? `${current.employee.firstName} ${current.employee.lastName}` : "Personel"} · Aylık Mesai Raporu
          </h1>
          <p className="mt-0.5 text-xs text-[#60748b] dark:text-muted-foreground">
            {[
              current?.employee.departments.join(", "),
              shift?.startTime ? `Mesai ${shift.startTime}–${shift.endTime ?? "—"}${shift.name ? ` · ${shift.name}` : ""}` : null,
              current ? `Geç kalma toleransı ${current.lateToleranceMinutes} dk` : null,
            ].filter(Boolean).join(" · ")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-[#d8e2e9] bg-white dark:border-border dark:bg-card">
            <button type="button" aria-label="Önceki ay" onClick={() => goMonth(shiftMonth(month, -1))}
              className="flex h-8 w-8 items-center justify-center text-[#07616a] hover:bg-[#e9f5f7] dark:text-primary dark:hover:bg-accent">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="month"
              aria-label="Ay seç"
              value={month}
              onChange={(e) => e.target.value && goMonth(e.target.value)}
              className="h-8 border-x border-[#d8e2e9] bg-transparent px-2 text-xs outline-none dark:border-border"
            />
            <button type="button" aria-label="Sonraki ay" onClick={() => goMonth(shiftMonth(month, 1))}
              className="flex h-8 w-8 items-center justify-center text-[#07616a] hover:bg-[#e9f5f7] dark:text-primary dark:hover:bg-accent">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            disabled={!current || exporting}
            onClick={() => void exportExcel()}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Excel Rapor
          </button>
        </div>
      </header>

      {error?.month === month && !current && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          {error.message}
          <button type="button" className="rounded-md border px-2 py-1 text-xs" onClick={() => setReload((n) => n + 1)}>
            Tekrar dene
          </button>
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#dce6eb] bg-white p-10 text-sm text-[#60748b] dark:border-border dark:bg-card">
          <Loader2 className="h-4 w-4 animate-spin" /> {monthTitle.format(new Date(`${month}-01T00:00:00Z`))} raporu hazırlanıyor…
        </div>
      )}

      {current && (
        <>
          {/* Özet */}
          <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Tile
              icon={CalendarCheck}
              label="Ay hedefi"
              value={hm(totals.monthTarget)}
              hint={`${totals.monthWorkdays} iş günü · günlük ${hm(current.dailyTargetMinutes * 60)}`}
            />
            <Tile
              icon={Clock3}
              label="Çalışılan (net)"
              value={hm(totals.net)}
              hint={`%${totals.progress} · ${totals.workedDays} gün çalışıldı`}
              tone="teal"
            />
            <Tile
              icon={Hourglass}
              label="Kalan çalışma"
              value={hm(totals.remaining)}
              hint={totals.remainingWorkdays
                ? `${totals.remainingWorkdays} iş günü kaldı · günde ort. ${hm(totals.perDayNeeded)}`
                : totals.remaining ? "Ayın iş günleri bitti" : "Ay hedefi tamamlandı"}
              tone={totals.remaining ? "amber" : "green"}
            />
            <Tile
              icon={Scale}
              label={diff >= 0 ? "Bugüne kadar fazla" : "Bugüne kadar eksik"}
              value={hm(Math.abs(diff))}
              hint={totals.shortDays ? `${totals.shortDays} gün hedefin altında` : "Bugün hariç"}
              tone={diff >= 0 ? "green" : "red"}
            />
          </section>

          {/* Ay ilerlemesi */}
          <div className="rounded-xl border border-[#dce6eb] bg-white px-3 py-2.5 shadow-sm dark:border-border dark:bg-card">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#526679] dark:text-muted-foreground">Ay hedefine ilerleme</span>
              <span className="tabular-nums text-[#132c45] dark:text-foreground">
                {hm(totals.net)} / {hm(totals.monthTarget)} · <strong>%{totals.progress}</strong>
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#eef2f5] dark:bg-muted" role="progressbar" aria-valuenow={totals.progress} aria-valuemin={0} aria-valuemax={100}>
              <div
                className={`h-full rounded-full ${totals.progress >= 100 ? "bg-emerald-500" : "bg-[#07616a] dark:bg-primary"}`}
                style={{ width: `${totals.progress}%` }}
              />
            </div>
          </div>

          <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Tile icon={AlarmClock} label="Geç kalma" value={`${totals.lateDays} gün`} hint={totals.lateMinutes ? `Toplam ${lateText(totals.lateMinutes)}` : "Geç kalma yok"} tone="amber" />
            <Tile icon={CalendarX} label="Gelmediği iş günü" value={totals.absentDays} tone="red" />
            <Tile icon={TreePalm} label="İzinli gün" value={totals.leaveDays} tone="violet" />
            <Tile icon={Home} label="Uzaktan çalışılan gün" value={totals.remoteDays} tone="teal" />
            <Tile icon={Coffee} label="Toplam mola" value={hm(totals.breakSeconds)} />
          </section>

          {/* Günlük tablo */}
          <section className="min-w-0 overflow-hidden rounded-xl border border-[#dce6eb] bg-white shadow-sm dark:border-border dark:bg-card">
            <div className="flex items-center gap-2 border-b border-[#e7edf1] px-3 py-2 dark:border-border">
              <CalendarDays className="h-4 w-4 text-[#07616a] dark:text-primary" />
              <h2 className="text-sm font-semibold capitalize">{monthTitle.format(new Date(`${month}-01T00:00:00Z`))}</h2>
              <span className="text-xs text-[#7c8da0] dark:text-muted-foreground">· Satıra basınca o günün tüm hareketleri açılır</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-xs">
                <thead className="bg-[#f6f9fb] text-left text-[11px] uppercase tracking-wide text-[#60748b] dark:bg-accent/40 dark:text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Tarih</th>
                    <th className="px-2 py-2 font-semibold">Durum</th>
                    <th className="px-2 py-2 font-semibold">Mesai</th>
                    <th className="px-2 py-2 font-semibold">İlk giriş</th>
                    <th className="px-2 py-2 font-semibold">Son çıkış</th>
                    <th className="px-2 py-2 text-right font-semibold">Net</th>
                    <th className="px-2 py-2 text-right font-semibold">Mola</th>
                    <th className="px-2 py-2 text-right font-semibold">Toplam</th>
                    <th className="px-2 py-2 text-right font-semibold">Beklenen</th>
                    <th className="px-2 py-2 text-right font-semibold">Fark</th>
                    <th className="px-3 py-2 font-semibold">Not</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const report = row.day.report;
                    const events = report?.events ?? [];
                    const expanded = open.has(row.day.date);
                    const muted = row.kind === "weekend" || row.kind === "holiday" || row.kind === "future";
                    const rowDiff = row.net - row.expected;
                    const showDiff = row.kind !== "future" && row.kind !== "today" && (row.expected > 0 || row.net > 0);
                    return (
                      <Fragment key={row.day.date}>
                        <tr
                          onClick={() => events.length && toggle(row.day.date)}
                          className={`border-t border-[#eef2f5] dark:border-border ${muted ? "bg-[#fafbfc] dark:bg-muted/30" : ""} ${events.length ? "cursor-pointer hover:bg-[#f0f8fa] dark:hover:bg-accent" : ""}`}
                        >
                          <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              {events.length > 0 && (
                                <ChevronDown className={`h-3.5 w-3.5 text-[#8b9daf] transition-transform ${expanded ? "" : "-rotate-90"}`} />
                              )}
                              {dayLabel(row.day)}
                            </span>
                          </td>
                          <td className="px-2 py-2">
                            {row.kind !== "future" && (
                              <span className={`inline-flex rounded-md px-1.5 py-0.5 font-medium ${KIND_STYLE[row.kind]}`}>
                                {KIND_LABEL[row.kind]}
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 tabular-nums text-[#60748b] dark:text-muted-foreground">
                            {report?.shift?.startTime && !muted ? `${report.shift.startTime}–${report.shift.endTime ?? ""}` : ""}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                            {report?.firstClockIn ? formatPdksTime(report.firstClockIn) : ""}
                            {row.late > 0 && (
                              <span className="ml-1 rounded bg-amber-50 px-1 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                                {lateText(row.late)} geç
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                            {report?.lastClockOut ? formatPdksTime(report.lastClockOut) : report?.firstClockIn && row.kind === "today" ? "Devam ediyor" : ""}
                          </td>
                          <td className="px-2 py-2 text-right font-medium tabular-nums">{row.net ? formatPdksDuration(row.net) : ""}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-[#60748b] dark:text-muted-foreground">{row.breakSeconds ? formatPdksDuration(row.breakSeconds) : ""}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-[#60748b] dark:text-muted-foreground">{row.gross ? formatPdksDuration(row.gross) : ""}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-[#60748b] dark:text-muted-foreground">{row.expected ? formatPdksDuration(row.expected) : ""}</td>
                          <td className={`px-2 py-2 text-right font-medium tabular-nums ${rowDiff < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                            {showDiff ? `${rowDiff < 0 ? "−" : "+"}${formatPdksDuration(Math.abs(rowDiff))}` : ""}
                          </td>
                          <td className="px-3 py-2 text-[#60748b] dark:text-muted-foreground">
                            {[
                              row.day.special ? `Özel çalışma günü${row.day.special.note ? ` (${row.day.special.note})` : ""}` : null,
                              row.remote ? "Uzaktan" : null,
                              row.day.holiday?.name,
                              row.leaveText || null,
                            ].filter(Boolean).join(" · ")}
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-[#f6fafb] dark:bg-accent/30">
                            <td colSpan={11} className="px-3 py-2">
                              <ol className="flex flex-wrap gap-x-5 gap-y-1.5">
                                {events.map((event) => {
                                  const { label, source } = eventText(event);
                                  return (
                                    <li key={event.id} className="flex items-baseline gap-1.5">
                                      <span className="font-semibold tabular-nums">{formatPdksTime(event.occurredAt)}</span>
                                      <span>{label}</span>
                                      {source && <span className="text-[#7c8da0] dark:text-muted-foreground">({source})</span>}
                                    </li>
                                  );
                                })}
                              </ol>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#dce6eb] bg-[#f6f9fb] font-semibold dark:border-border dark:bg-accent/40">
                    <td className="px-3 py-2" colSpan={5}>Toplam</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatPdksDuration(totals.net)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatPdksDuration(totals.breakSeconds)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatPdksDuration(totals.gross)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatPdksDuration(totals.expected)}</td>
                    <td className={`px-2 py-2 text-right tabular-nums ${diff < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                      {`${diff < 0 ? "−" : "+"}${formatPdksDuration(Math.abs(diff))}`}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
