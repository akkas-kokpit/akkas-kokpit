"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarRange, Download, Loader2 } from "lucide-react";

import { formatPdksTime, getPdksEmployeeMonth, type PdksMonthReport } from "@/lib/pdks";

import {
  buildRow,
  eventText,
  istanbulMonth,
  KIND_LABEL,
  monthTitle,
  sumRows,
  WEEKDAYS,
  type DayRow,
} from "./pdks-personel-aylik-screen";

type Person = { userId: number; firstName: string; lastName: string; departments?: string[] };

/** Aynı anda en fazla bu kadar kişinin raporu istenir (sunucuyu yormamak için) */
const PARALLEL = 4;
const DAY = 86400;

type Loaded = { person: Person; report: PdksMonthReport | null };

async function loadAll(people: Person[], month: string, onProgress: (done: number) => void): Promise<Loaded[]> {
  const results: Loaded[] = new Array(people.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < people.length) {
      const index = next++;
      const person = people[index];
      try {
        results[index] = { person, report: await getPdksEmployeeMonth(person.userId, month) };
      } catch {
        results[index] = { person, report: null };
      }
      onProgress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, people.length) }, worker));
  return results;
}

/** İlk giriş mesai başlangıcından kaç dakika önce (İstanbul saati); erken değilse 0 */
function earlyMinutes(firstClockIn: string | null | undefined, shiftStart: string | null | undefined): number {
  if (!firstClockIn || !shiftStart) return 0;
  const [h, m] = formatPdksTime(firstClockIn).split(":").map(Number);
  const [sh, sm] = shiftStart.split(":").map(Number);
  const diff = sh * 60 + sm - (h * 60 + m);
  return diff > 0 ? diff : 0;
}

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
const trDate = (date: string) => date.split("-").reverse().join(".");

/**
 * Tüm personelin aylık çalışma süresi raporu (Excel). Her kişi için kişi bazlı
 * Aylık Rapor'daki hesaplar kullanılır.
 * Sayfalar: Özet (kişi başına bir satır), Günlük (kişi x gün), Hareketler (giriş/çıkış/mola).
 */
export async function buildWorkbook(month: string, loaded: Loaded[]) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const header = (sheet: import("exceljs").Worksheet) => {
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07616A" } };
    sheet.getRow(1).alignment = { vertical: "middle", wrapText: true };
  };

  /* ---------- Özet ---------- */
  const summary = workbook.addWorksheet("Özet", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  summary.columns = [
    { header: "Personel", key: "name", width: 26 },
    { header: "Departman", key: "dept", width: 22 },
    { header: "Mesai", key: "shift", width: 14 },
    { header: "İş Günü", key: "workdays", width: 9 },
    { header: "Ay Hedefi", key: "target", width: 11 },
    { header: "Bugüne Kadar Beklenen", key: "expected", width: 13 },
    { header: "Çalışılan (Net)", key: "net", width: 12 },
    { header: "Fark (Fazla / Eksik)", key: "diff", width: 12 },
    { header: "İlerleme %", key: "progress", width: 10 },
    { header: "Çalışılan Gün", key: "worked", width: 10 },
    { header: "Eksik Gün", key: "short", width: 9 },
    { header: "Gelmediği Gün", key: "absent", width: 10 },
    { header: "İzinli Gün", key: "leave", width: 9 },
    { header: "Uzaktan Gün", key: "remote", width: 9 },
    { header: "Geç Kalınan Gün", key: "lateDays", width: 10 },
    { header: "Geç Kalma (dk)", key: "lateMin", width: 10 },
    { header: "Erken Gelinen Gün", key: "earlyDays", width: 10 },
    { header: "Toplam Mola", key: "break", width: 11 },
    { header: "Not", key: "note", width: 24 },
  ];
  header(summary);
  summary.getRow(1).height = 32;
  for (const key of ["target", "expected", "net", "break"]) summary.getColumn(key).numFmt = "[h]:mm";
  summary.getColumn("diff").numFmt = "[h]:mm;-[h]:mm";

  /* ---------- Günlük ---------- */
  const daily = workbook.addWorksheet("Günlük", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  daily.columns = [
    { header: "Personel", key: "name", width: 26 },
    { header: "Departman", key: "dept", width: 20 },
    { header: "Tarih", key: "date", width: 11 },
    { header: "Gün", key: "weekday", width: 6 },
    { header: "Durum", key: "status", width: 13 },
    { header: "Mesai", key: "shift", width: 12 },
    { header: "İlk Giriş", key: "first", width: 9 },
    { header: "Son Çıkış", key: "last", width: 9 },
    { header: "Geç (dk)", key: "late", width: 8 },
    { header: "Erken (dk)", key: "early", width: 8 },
    { header: "Net Çalışma", key: "net", width: 11 },
    { header: "Mola", key: "break", width: 9 },
    { header: "Toplam", key: "gross", width: 9 },
    { header: "Beklenen", key: "expected", width: 10 },
    { header: "Fark", key: "diff", width: 9 },
    { header: "Uzaktan", key: "remote", width: 8 },
    { header: "İzin / Tatil", key: "note", width: 28 },
  ];
  header(daily);
  for (const key of ["net", "break", "gross", "expected"]) daily.getColumn(key).numFmt = "[h]:mm";
  daily.getColumn("diff").numFmt = "[h]:mm;-[h]:mm";

  /* ---------- Hareketler ---------- */
  const moves = workbook.addWorksheet("Hareketler", { views: [{ state: "frozen", ySplit: 1 }] });
  moves.columns = [
    { header: "Personel", key: "name", width: 26 },
    { header: "Tarih", key: "date", width: 11 },
    { header: "Saat", key: "time", width: 8 },
    { header: "Hareket", key: "label", width: 24 },
    { header: "Kaynak / Konum", key: "source", width: 28 },
  ];
  header(moves);

  const sorted = [...loaded].sort((a, b) =>
    (a.person.departments?.[0] ?? "").localeCompare(b.person.departments?.[0] ?? "", "tr") ||
    fullName(a.person).localeCompare(fullName(b.person), "tr"));

  for (const { person, report } of sorted) {
    const name = fullName(person);
    if (!report) {
      summary.addRow({ name, dept: (person.departments ?? []).join(", "), note: "Rapor alınamadı" });
      continue;
    }
    const dept = report.employee.departments.join(", ");
    const rows: DayRow[] = report.days.map((day) => buildRow(day, report.today));
    const t = sumRows(rows, report.dailyTargetMinutes * 60);
    const shift = report.shift?.startTime ? `${report.shift.startTime}–${report.shift.endTime ?? ""}` : "";
    const earlyOf = (row: DayRow) =>
      earlyMinutes(row.day.report?.firstClockIn, row.day.report?.shift?.startTime ?? report.shift?.startTime);
    const earlyDays = rows.filter((row) => row.kind !== "future" && earlyOf(row) > 0).length;

    const summaryRow = summary.addRow({
      name, dept, shift,
      workdays: t.monthWorkdays,
      target: t.monthTarget / DAY,
      expected: t.expected / DAY,
      net: t.net / DAY,
      diff: (t.net - t.expected) / DAY,
      progress: t.progress,
      worked: t.workedDays,
      short: t.shortDays,
      absent: t.absentDays,
      leave: t.leaveDays,
      remote: t.remoteDays,
      lateDays: t.lateDays,
      lateMin: t.lateMinutes,
      earlyDays,
      break: t.breakSeconds / DAY,
    });
    if (t.net < t.expected) summaryRow.getCell("diff").font = { color: { argb: "FFB91C1C" } };

    for (const row of rows) {
      // Gelecek günler ve çalışılmamış hafta sonu / tatil satırları yazılmaz
      if (row.kind === "future" || row.kind === "weekend" || row.kind === "holiday") continue;
      const r = row.day.report;
      const dayRow = daily.addRow({
        name, dept,
        date: trDate(row.day.date),
        weekday: WEEKDAYS[row.day.weekday],
        status: KIND_LABEL[row.kind],
        shift: r?.shift?.startTime ? `${r.shift.startTime}–${r.shift.endTime ?? ""}` : "",
        first: r?.firstClockIn ? formatPdksTime(r.firstClockIn) : "",
        last: r?.lastClockOut ? formatPdksTime(r.lastClockOut) : "",
        late: row.late || "",
        early: earlyOf(row) || "",
        net: row.net / DAY,
        break: row.breakSeconds / DAY,
        gross: row.gross / DAY,
        expected: row.expected / DAY,
        diff: row.kind !== "today" ? (row.net - row.expected) / DAY : "",
        remote: row.remote ? "Evet" : "",
        note: [row.day.holiday?.name, row.leaveText].filter(Boolean).join(" · "),
      });
      if (row.kind === "absent" || row.kind === "short") {
        dayRow.getCell("status").font = { color: { argb: "FFB91C1C" } };
      }
      if (row.late) dayRow.getCell("late").font = { color: { argb: "FFB45309" } };

      for (const event of r?.events ?? []) {
        const { label, source } = eventText(event);
        moves.addRow({ name, date: trDate(row.day.date), time: formatPdksTime(event.occurredAt), label, source });
      }
    }
  }

  summary.autoFilter = { from: "A1", to: "S1" };
  daily.autoFilter = { from: "A1", to: "Q1" };
  moves.autoFilter = { from: "A1", to: "E1" };

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `tum-personel-aylik-calisma-${month}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Tüm Personel Takibi'ndeki "Aylık Excel" düğmesi: ay seçilir, herkesin aylık raporu tek dosyada iner */
export function PdksAylikExcelButton({ people, disabled = false }: { people: Person[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(istanbulMonth);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // Dışarı tıklayınca kapansın
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const busy = progress !== null;

  async function download() {
    if (busy || people.length === 0) return;
    setError(null);
    setProgress({ done: 0, total: people.length });
    try {
      const loaded = await loadAll(people, month, (done) => setProgress({ done, total: people.length }));
      if (loaded.every((item) => !item.report)) throw new Error("no-data");
      await buildWorkbook(month, loaded);
      setOpen(false);
    } catch {
      setError("Aylık rapor hazırlanamadı. Tekrar deneyin.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CalendarRange className="h-4 w-4" aria-hidden="true" />}
        {busy ? `Hazırlanıyor ${progress.done}/${progress.total}` : <>Aylık Excel<span className="hidden sm:inline"> İndir</span></>}
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-1 w-64 rounded-xl border border-[#dce6eb] bg-white p-3 text-xs shadow-lg dark:border-border dark:bg-card">
          <p className="font-semibold">Aylık çalışma raporu</p>
          <p className="mt-0.5 text-[#60748b] dark:text-muted-foreground">
            {people.length} personelin günlük giriş-çıkış, çalışma ve mola süreleri tek dosyada.
          </p>
          <label className="mt-2 block">
            <span className="text-[#60748b] dark:text-muted-foreground">Ay</span>
            <input
              type="month"
              value={month}
              max={istanbulMonth()}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="mt-1 h-8 w-full rounded-lg border border-[#dce6eb] bg-white px-2 text-sm dark:border-border dark:bg-card"
            />
          </label>
          <p className="mt-1 text-[11px] text-[#60748b] dark:text-muted-foreground">
            {monthTitle.format(new Date(`${month}-01T00:00:00Z`))}
          </p>
          {error && <p className="mt-2 text-red-600 dark:text-red-400">{error}</p>}
          <button
            type="button"
            disabled={busy || people.length === 0}
            onClick={() => void download()}
            className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#07616a] font-semibold text-white hover:bg-[#064e56] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {busy ? `Hazırlanıyor ${progress.done}/${progress.total}` : "Excel İndir"}
          </button>
        </div>
      )}
    </div>
  );
}
