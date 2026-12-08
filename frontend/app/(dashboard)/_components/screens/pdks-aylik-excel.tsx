"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarRange, Download, Loader2 } from "lucide-react";

import { getPdksEmployeeMonth, type PdksMonthReport } from "@/lib/pdks";

import {
  buildRow,
  istanbulMonth,
  monthTitle,
  sumRows,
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

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

/**
 * Tüm personelin aylık çalışma özeti (Excel). Her kişi için kişi bazlı Aylık
 * Rapor'daki hesaplar kullanılır. Tek sayfa, kişi başına bir satır: aylık hedef,
 * tamamlanan, eksik saat, iş günü ve gelmediği gün.
 */
export async function buildWorkbook(month: string, loaded: Loaded[]) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  const sheet = workbook.addWorksheet("Aylık Özet", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  sheet.columns = [
    { header: "Personel", key: "name", width: 26 },
    { header: "Departman", key: "dept", width: 22 },
    { header: "Aylık Hedef", key: "target", width: 12 },
    { header: "Tamamlanan", key: "net", width: 12 },
    { header: "Eksik Saat", key: "missing", width: 12 },
    { header: "İş Günü", key: "workdays", width: 9 },
    { header: "Gelmediği Gün", key: "absent", width: 13 },
  ];
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF07616A" } };
  sheet.getRow(1).alignment = { vertical: "middle" };
  sheet.getRow(1).height = 22;
  for (const key of ["target", "net", "missing"]) sheet.getColumn(key).numFmt = "[h]:mm";

  const sorted = [...loaded].sort((a, b) =>
    (a.person.departments?.[0] ?? "").localeCompare(b.person.departments?.[0] ?? "", "tr") ||
    fullName(a.person).localeCompare(fullName(b.person), "tr"));

  for (const { person, report } of sorted) {
    const name = fullName(person);
    if (!report) {
      sheet.addRow({ name, dept: (person.departments ?? []).join(", ") });
      continue;
    }
    const rows: DayRow[] = report.days.map((day) => buildRow(day, report.today));
    const t = sumRows(rows, report.dailyTargetMinutes * 60);
    const missing = Math.max(0, t.monthTarget - t.net);

    const row = sheet.addRow({
      name,
      dept: report.employee.departments.join(", "),
      target: t.monthTarget / DAY,
      net: t.net / DAY,
      missing: missing / DAY,
      workdays: t.monthWorkdays,
      absent: t.absentDays,
    });
    if (missing > 0) row.getCell("missing").font = { color: { argb: "FFB91C1C" } };
    if (t.absentDays > 0) row.getCell("absent").font = { color: { argb: "FFB91C1C" } };
  }

  sheet.autoFilter = { from: "A1", to: "G1" };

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
            {people.length} personelin aylık hedefi, tamamlanan ve eksik saati, iş günü ve gelmediği günleri tek sayfada.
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
