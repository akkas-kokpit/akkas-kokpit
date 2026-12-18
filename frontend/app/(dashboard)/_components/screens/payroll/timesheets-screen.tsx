"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { CheckCheck, RefreshCw, Search } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  fetchTimesheets,
  formatDays,
  formatMinutes,
  generateTimesheets,
  MONTH_NAMES,
  personName,
  setTimesheetsApproved,
  updateTimesheet,
  type PeriodStatus,
  type Timesheet,
  type TimesheetInput,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import {
  Cell,
  errorText,
  FormField,
  HeadCell,
  Notice,
  PayrollTabs,
  PeriodPicker,
  PeriodStatusBadge,
  TableCard,
  usePayrollPeriod,
} from "./payroll-shared";

/** Puantaj listesi: ÇSYS'den üretilen aylık puantajlar, düzeltme ve onay */
export function TimesheetsScreen() {
  const { year, month, setPeriod } = usePayrollPeriod();
  const [rows, setRows] = useState<Timesheet[] | null>(null);
  const [status, setStatus] = useState<PeriodStatus>("OPEN");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<Timesheet | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchTimesheets(year, month);
      setRows(data.timesheets);
      setStatus(data.periodStatus);
      setError(null);
    } catch (err) {
      setError(errorText(err, "Puantajlar alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows(null);
    setSelected(new Set());
    setMessage(null);
    void load();
  }, [load]);

  const closed = status === "CLOSED";
  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return (rows ?? []).filter((row) => !q || personName(row.person).toLocaleLowerCase("tr-TR").includes(q));
  }, [rows, query]);

  async function generate(overwrite: boolean) {
    if (overwrite && !window.confirm("Elle yapılan düzeltmeler ve onaylar silinip puantaj ÇSYS'den yeniden oluşturulacak. Devam edilsin mi?")) return;
    setBusy(true);
    setError(null);
    try {
      const result = await generateTimesheets(year, month, overwrite);
      setRows(result.timesheets);
      setMessage(
        `${result.generated} kişinin puantajı oluşturuldu.${result.kept ? ` Elle düzeltilmiş ya da onaylanmış ${result.kept} puantaj korundu.` : ""}`,
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function approve(ids: number[], approved: boolean) {
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await setTimesheetsApproved(ids, approved);
      setMessage(`${result.updated} puantaj ${approved ? "onaylandı" : "onaydan çıkarıldı"}.`);
      setSelected(new Set());
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const allSelected = visible.length > 0 && visible.every((row) => selected.has(row.id));
  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(visible.map((row) => row.id)));
  const toggle = (id: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const pending = (rows ?? []).filter((row) => row.status === "DRAFT").map((row) => row.id);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Puantaj"
        description="ÇSYS giriş-çıkışları, onaylı izinler ve fazla mesai taleplerinden üretilir."
        actions={<PeriodPicker year={year} month={month} onChange={setPeriod} />}
      >
        <PayrollTabs />
      </PageHeader>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      {closed && <Notice tone="info">Bu dönem kapatıldı; puantajlar değiştirilemez.</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{MONTH_NAMES[month - 1]} {year}</span>
        <PeriodStatusBadge status={status} />
        <div className="relative w-full max-w-60 sm:ml-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Personel ara" className="pl-8" />
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" disabled={closed || busy} onClick={() => generate(false)}>
            <RefreshCw className={cn(busy && "animate-spin")} aria-hidden />
            ÇSYS&apos;den oluştur
          </Button>
          <Button variant="ghost" disabled={closed || busy || !rows?.length} onClick={() => generate(true)}>
            Baştan oluştur
          </Button>
          <Button
            disabled={closed || busy || (selected.size === 0 && pending.length === 0)}
            onClick={() => approve(selected.size ? [...selected] : pending, true)}
          >
            <CheckCheck aria-hidden />
            {selected.size ? `Seçilenleri onayla (${selected.size})` : "Hepsini onayla"}
          </Button>
        </div>
      </div>

      <TableCard>
        <table className="w-full min-w-[1100px] border-collapse text-sm">
          <thead>
            <tr>
              <HeadCell className="w-8">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Tümünü seç" className="size-4 accent-teal-600" />
              </HeadCell>
              <HeadCell>Personel</HeadCell>
              <HeadCell className="text-right">Çalışılan</HeadCell>
              <HeadCell className="text-right">H. tatili</HeadCell>
              <HeadCell className="text-right">R. tatil</HeadCell>
              <HeadCell className="text-right">Yıllık izin</HeadCell>
              <HeadCell className="text-right">Ücretli izin</HeadCell>
              <HeadCell className="text-right">Rapor</HeadCell>
              <HeadCell className="text-right">Ücretsiz</HeadCell>
              <HeadCell className="text-right">Devamsız</HeadCell>
              <HeadCell className="text-right">Fazla mesai</HeadCell>
              <HeadCell className="text-right">Geç kalma</HeadCell>
              <HeadCell className="text-right">Prim günü</HeadCell>
              <HeadCell>Durum</HeadCell>
            </tr>
          </thead>
          <tbody>
            {rows === null ? (
              <tr><td colSpan={14} className="py-8 text-center text-muted-foreground">Yükleniyor…</td></tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={14} className="py-10 text-center text-muted-foreground">
                  Bu dönem için puantaj yok. Ücret kartı olan kişiler için &quot;ÇSYS&apos;den oluştur&quot;a basın.
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setEditing(row)}
                  className="cursor-pointer border-b border-border/60 tabular-nums last:border-0 hover:bg-muted/50"
                >
                  <Cell>
                    <input
                      type="checkbox"
                      checked={selected.has(row.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggle(row.id)}
                      aria-label={`${personName(row.person)} seç`}
                      className="size-4 accent-teal-600"
                    />
                  </Cell>
                  <Cell>
                    <div className="font-medium">{personName(row.person)}</div>
                    <div className="flex gap-1 text-xs text-muted-foreground">
                      {row.noAttendanceData && <span title="ÇSYS kaydı yok: tam ay kabul edildi">ÇSYS yok</span>}
                      {row.isManual && <span className="text-amber-700 dark:text-amber-300">elle düzeltildi</span>}
                      {!row.noAttendanceData && !row.isManual && (row.person.company ?? "")}
                    </div>
                  </Cell>
                  <Cell className="text-right">{row.workedDays}</Cell>
                  <Cell className="text-right">{row.weekendDays}</Cell>
                  <Cell className="text-right">{row.holidayDays || "—"}</Cell>
                  <Cell className="text-right">{formatDays(row.annualLeaveDays)}</Cell>
                  <Cell className="text-right">{formatDays(row.paidLeaveDays)}</Cell>
                  <Cell className={cn("text-right", row.sickDays > 0 && "text-amber-700 dark:text-amber-300")}>{formatDays(row.sickDays)}</Cell>
                  <Cell className={cn("text-right", row.unpaidLeaveDays > 0 && "text-amber-700 dark:text-amber-300")}>{formatDays(row.unpaidLeaveDays)}</Cell>
                  <Cell className={cn("text-right", row.absentDays > 0 && "font-medium text-rose-700 dark:text-rose-300")}>{formatDays(row.absentDays)}</Cell>
                  <Cell className="text-right">{formatMinutes(row.overtimeMinutes + row.weekendWorkMinutes)}</Cell>
                  <Cell className="text-right">
                    {formatMinutes(row.lateMinutes)}
                    {row.lateDeductionMinutes > 0 && <div className="text-xs text-rose-700 dark:text-rose-300">kesinti {formatMinutes(row.lateDeductionMinutes)}</div>}
                  </Cell>
                  <Cell className="text-right font-semibold">{row.premiumDays}</Cell>
                  <Cell>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        row.status === "APPROVED"
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-amber-500/10 text-amber-800 dark:text-amber-200",
                      )}
                    >
                      {row.status === "APPROVED" ? "Onaylı" : "Taslak"}
                    </span>
                  </Cell>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableCard>

      {editing && (
        <TimesheetPanel
          row={editing}
          year={year}
          month={month}
          readOnly={closed}
          onClose={() => setEditing(null)}
          onApprove={async (approved) => {
            await approve([editing.id], approved);
            setEditing(null);
          }}
          onSaved={async () => {
            setEditing(null);
            setMessage("Puantaj kaydedildi.");
            await load();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Puantaj kartı                                                             */
/* ------------------------------------------------------------------------ */

type NumberField = Exclude<keyof TimesheetInput, "note" | "premiumDays">;

const DAY_FIELDS: { key: NumberField; label: string; step?: number }[] = [
  { key: "workedDays", label: "Çalışılan gün" },
  { key: "weekendDays", label: "Hafta tatili" },
  { key: "holidayDays", label: "Resmi tatil" },
  { key: "annualLeaveDays", label: "Yıllık izin", step: 0.5 },
  { key: "paidLeaveDays", label: "Diğer ücretli izin", step: 0.5 },
  { key: "sickDays", label: "İstirahat (rapor)", step: 0.5 },
  { key: "unpaidLeaveDays", label: "Ücretsiz izin", step: 0.5 },
  { key: "absentDays", label: "Devamsızlık", step: 0.5 },
  { key: "outOfEmploymentDays", label: "Kapsam dışı (giriş öncesi / çıkış sonrası)" },
];

/** Önerilen prim günü: backend'deki kuralın aynısı */
function suggestedPremiumDays(values: Record<NumberField, number>, monthDays: number) {
  const employed = monthDays - values.outOfEmploymentDays;
  const base = employed >= monthDays ? 30 : Math.min(30, employed);
  const missing = Math.round(values.sickDays + values.unpaidLeaveDays + values.absentDays);
  return Math.max(0, base - missing);
}

function TimesheetPanel({
  row,
  year,
  month,
  readOnly,
  onClose,
  onSaved,
  onApprove,
}: {
  row: Timesheet;
  year: number;
  month: number;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
  onApprove: (approved: boolean) => void;
}) {
  const monthDays = new Date(year, month, 0).getDate();
  const hoursText = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100).replace(".", ",");
  const daysText = (value: number) => String(value).replace(".", ",");
  const [text, setText] = useState<Record<NumberField, string>>({
    workedDays: daysText(row.workedDays),
    weekendDays: daysText(row.weekendDays),
    holidayDays: daysText(row.holidayDays),
    annualLeaveDays: daysText(row.annualLeaveDays),
    paidLeaveDays: daysText(row.paidLeaveDays),
    sickDays: daysText(row.sickDays),
    unpaidLeaveDays: daysText(row.unpaidLeaveDays),
    absentDays: daysText(row.absentDays),
    outOfEmploymentDays: daysText(row.outOfEmploymentDays),
    // Mesai alanları ekranda saat olarak tutulur
    overtimeMinutes: hoursText(row.overtimeMinutes),
    weekendWorkMinutes: hoursText(row.weekendWorkMinutes),
    holidayWorkDays: daysText(row.holidayWorkDays),
    lateDeductionMinutes: daysText(row.lateDeductionMinutes),
  });
  const [premiumOverride, setPremiumOverride] = useState<string>("");
  const [note, setNote] = useState(row.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const num = (key: NumberField) => {
    const value = Number(text[key].trim().replace(",", ".") || "0");
    return Number.isFinite(value) && value >= 0 ? value : NaN;
  };
  const values = Object.fromEntries(
    (Object.keys(text) as NumberField[]).map((key) => [
      key,
      key === "overtimeMinutes" || key === "weekendWorkMinutes" ? Math.round(num(key) * 60) : num(key),
    ]),
  ) as Record<NumberField, number>;
  const suggestedValue = suggestedPremiumDays(values, monthDays);
  const suggested = Number.isNaN(suggestedValue) ? "—" : String(suggestedValue);
  const set = (key: NumberField, raw: string) => setText((current) => ({ ...current, [key]: raw }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (Object.values(values).some((value) => Number.isNaN(value))) {
      return setError("Sayılardan biri geçersiz. Gün ve saatleri 0 ya da daha büyük yazın.");
    }
    const override = premiumOverride.trim() ? Number(premiumOverride) : undefined;
    if (override !== undefined && (!Number.isInteger(override) || override < 0 || override > 30)) {
      return setError("Prim günü 0 ile 30 arasında tam sayı olmalı.");
    }
    setBusy(true);
    setError(null);
    try {
      await updateTimesheet(row.id, { ...values, premiumDays: override, note: note.trim() || null });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SidePanel label="Puantaj kartı" onClose={onClose} size="lg">
      <form onSubmit={submit} className="flex flex-col gap-5 p-5">
        <div>
          <h2 className="text-lg font-semibold">{personName(row.person)}</h2>
          <p className="text-sm text-muted-foreground">
            Puantaj kartı · {MONTH_NAMES[month - 1]} {year}
            {row.generatedAt && ` · ÇSYS'den ${new Date(row.generatedAt).toLocaleString("tr-TR")}`}
          </p>
          {row.noAttendanceData && (
            <p className="mt-2 text-sm text-amber-800 dark:text-amber-200">
              Bu kişinin ÇSYS kaydı yok; iş günleri çalışılmış kabul edildi. İzin ve raporlar yine de işlendi.
            </p>
          )}
          {row.approvedAt && (
            <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
              {row.approvedBy} onayladı · {new Date(row.approvedAt).toLocaleString("tr-TR")}
            </p>
          )}
        </div>

        <fieldset disabled={readOnly} className="flex flex-col gap-5">
          <section>
            <h3 className="mb-2 text-sm font-semibold">Günler</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {DAY_FIELDS.map((field) => (
                <FormField key={field.key} label={field.label}>
                  <Input
                    inputMode="decimal"
                    value={text[field.key]}
                    onChange={(e) => set(field.key, e.target.value)}
                  />
                </FormField>
              ))}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Mesai</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <FormField label="Fazla mesai (saat)" hint="Onaylı talep olan günler, ×1,5">
                <Input inputMode="decimal" value={text.overtimeMinutes} onChange={(e) => set("overtimeMinutes", e.target.value)} />
              </FormField>
              <FormField label="Hafta tatili çalışması (saat)" hint="×1,5">
                <Input inputMode="decimal" value={text.weekendWorkMinutes} onChange={(e) => set("weekendWorkMinutes", e.target.value)} />
              </FormField>
              <FormField label="Resmi tatilde çalışma (gün)" hint="Gün başına +1 yevmiye">
                <Input inputMode="numeric" value={text.holidayWorkDays} onChange={(e) => set("holidayWorkDays", e.target.value)} />
              </FormField>
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Geç kalma</h3>
            <div className="grid grid-cols-2 items-end gap-3">
              <FormField label="Kesintiye esas (dakika)" hint={`ÇSYS'de toplam geç kalma: ${formatMinutes(row.lateMinutes)}`}>
                <Input inputMode="numeric" value={text.lateDeductionMinutes} onChange={(e) => set("lateDeductionMinutes", e.target.value)} />
              </FormField>
              <Button
                type="button"
                variant="outline"
                disabled={!row.lateMinutes}
                onClick={() => set("lateDeductionMinutes", String(row.lateMinutes))}
              >
                Geç kalmanın tamamını kes
              </Button>
            </div>
          </section>

          <section className="grid grid-cols-2 items-end gap-3 rounded-xl bg-muted/60 p-3">
            <div>
              <div className="text-xs text-muted-foreground">Prim günü</div>
              <div className="text-2xl font-semibold tabular-nums">{premiumOverride.trim() ? premiumOverride : suggested}</div>
              <div className="text-xs text-muted-foreground">Hesaplanan: {suggested} (30 − rapor − ücretsiz − devamsız)</div>
            </div>
            <FormField label="Elle prim günü (isteğe bağlı)">
              <Input inputMode="numeric" value={premiumOverride} onChange={(e) => setPremiumOverride(e.target.value)} placeholder={suggested} />
            </FormField>
          </section>

          <FormField label="Not">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </FormField>
        </fieldset>

        {error && <Notice tone="error">{error}</Notice>}

        {!readOnly && (
          <div className="flex flex-wrap justify-end gap-2">
            {row.status === "APPROVED" ? (
              <Button type="button" variant="outline" onClick={() => onApprove(false)}>Onayı kaldır</Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => onApprove(true)}>Değiştirmeden onayla</Button>
            )}
            <Button type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
          </div>
        )}
      </form>
    </SidePanel>
  );
}
