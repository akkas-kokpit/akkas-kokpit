"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FilePlus2, FileText, MoreHorizontal, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  bulkCreateTimesheets,
  bulkDeleteTimesheets,
  fetchBulkScreen,
  formatAmount,
  MISSING_DAY_REASONS,
  MONTH_NAMES,
  periodLabel,
  personName,
  type BulkDefaults,
  type BulkPerson,
  type BulkScreen,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { DataGrid, type GridColumn } from "./data-grid";
import { downloadGridExcel, printGrid } from "./grid-export";
import { MenuButton } from "./menu-button";
import { errorText, Notice, PayrollActionBar, PayrollHeader, selectClass, usePayrollPeriod } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";


const dateText = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("tr-TR") : "");

/* ------------------------------------------------------------------------ */
/* Personel tablosu sütunları (DİA PER2100 sırası)                           */
/* ------------------------------------------------------------------------ */

/** Sigorta grubu etiketinden (Personel Kartı) */
const isRetired = (p: { insuranceGroup: string }) => p.insuranceGroup.startsWith("Emekli");
const isTrainee = (p: { insuranceGroup: string }) => p.insuranceGroup.startsWith("Çırak") || p.insuranceGroup.startsWith("Stajyer");

const COLUMNS: GridColumn<BulkPerson>[] = [
  { key: "sicil", label: "Sicil No", value: (p) => p.sicilNo },
  { key: "name", label: "Adı Soyadı", className: "min-w-40 font-medium", value: (p) => personName(p) },
  {
    key: "department",
    label: "Departmanı",
    value: (p) => (p.department ? `${p.department}${p.departmentCode ? ` (${p.departmentCode})` : ""}` : ""),
  },
  { key: "job", label: "Görevi", value: (p) => p.jobTitle ?? "" },
  { key: "start", label: "İşe Başlama", value: (p) => p.startDate, render: (p) => dateText(p.startDate) },
  { key: "leave", label: "İşten Ayrılma", value: (p) => p.leaveDate, render: (p) => dateText(p.leaveDate) },
  { key: "status", label: "Durum", value: (p) => p.status },
  {
    key: "wage",
    label: "Maaş",
    align: "right",
    numeric: "money",
    value: (p) => Number(p.wage),
    render: (p) => (p.hasCard ? formatAmount(p.wage) : "0,00"),
  },
  { key: "method", label: "Net/Brüt", value: (p) => (p.method === "NET" ? "Net" : "Brüt") },
  { key: "lastPayroll", label: "Son Bordro", value: (p) => p.lastPayroll ?? "" },
  { key: "disability", label: "Sakatlık Derecesi", value: (p) => p.disability },
  { key: "agi", label: "A.G.İ.", title: "Asgari geçim indirimi 2022'den beri uygulanmıyor", value: () => "Hayır" },
  { key: "unemployment", label: "İşsizlik", value: (p) => (isRetired(p) || isTrainee(p) ? "Hayır" : "Evet") },
  {
    key: "incomeTax",
    label: "Gelir Vergisi",
    title: "Çırak / stajyer: asgari ücreti aşmayan ücret istisna",
    value: (p) => (isTrainee(p) ? "İstisna" : "Evet"),
  },
  { key: "stampTax", label: "Damga Vergisi", value: (p) => (isTrainee(p) ? "İstisna" : "Evet") },
  { key: "law", label: "Kanun No", title: "5510: hazine yardımı (ücret kartındaki hazine indirimi)", value: (p) => p.lawNo },
  { key: "insurance", label: "Sigorta Grubu", value: (p) => p.insuranceGroup },
  { key: "branch", label: "Şube", value: (p) => p.branch ?? "MERKEZ" },
  { key: "group", label: "Grup Kodu", value: (p) => p.groupCode ?? "" },
  { key: "special", label: "Özel Kodu", value: (p) => p.specialCode ?? "" },
  { key: "marital", label: "Medeni Hali", value: (p) => p.maritalStatus ?? "" },
  { key: "spouse", label: "Eş Çalışıyor", value: (p) => (p.spouseWorking === null ? "" : p.spouseWorking ? "E" : "H") },
  { key: "children", label: "AGİ Çocuk", align: "right", value: (p) => p.childrenCount },
  { key: "gender", label: "Cinsiyet", value: (p) => p.gender ?? "" },
  { key: "account", label: "Cari Kodu", value: (p) => p.accountCode ?? "" },
  { key: "agency", label: "Cari Acente Kodu", value: (p) => p.agencyAccount ?? "" },
  { key: "bes", label: "BES", value: (p) => (p.bes ? "Evet" : "Hayır") },
  {
    key: "timesheet",
    label: "Puantaj",
    value: (p) => (p.timesheetId ? "Var" : ""),
    render: (p) =>
      p.timesheetId ? (
        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Var</span>
      ) : (
        ""
      ),
  },
];

/* ------------------------------------------------------------------------ */
/* Öndeğerler                                                                 */
/* ------------------------------------------------------------------------ */

type NormalKey = "workedDays" | "weekendDays" | "holidayDays" | "annualLeaveDays" | "unpaidLeaveDays" | "sickDays";

const NORMAL_ROWS: { key: NormalKey; label: string }[] = [
  { key: "workedDays", label: "Normal Mesai" },
  { key: "weekendDays", label: "Hafta Sonu" },
  { key: "holidayDays", label: "Resmi Tatil" },
  { key: "annualLeaveDays", label: "Ücretli İzin (Yıllık)" },
  { key: "unpaidLeaveDays", label: "Ücretsiz İzin" },
  { key: "sickDays", label: "Doktor Raporu" },
];

type Defaults = {
  normal: Record<NormalKey, { mode: "system" | "value"; days: string }>;
  holidayWorkDays: string;
  weekendWorkHours: string;
  nightWorkHours: string;
  overtime1Hours: string;
  overtime2Hours: string;
  missingDayReason: string;
  premiumDays: string;
  shortWorkDays: string;
  remoteWorkDays: string;
  costCenter: string;
  projectCode: string;
  authCode: string;
  includeRecurring: boolean;
};

const emptyDefaults = (): Defaults => ({
  normal: Object.fromEntries(NORMAL_ROWS.map((row) => [row.key, { mode: "system", days: "" }])) as Defaults["normal"],
  holidayWorkDays: "",
  weekendWorkHours: "",
  nightWorkHours: "",
  overtime1Hours: "",
  overtime2Hours: "",
  missingDayReason: "",
  premiumDays: "",
  shortWorkDays: "",
  remoteWorkDays: "",
  costCenter: "",
  projectCode: "",
  authCode: "",
  includeRecurring: true,
});

/** "6,5" → 6.5; boş → null; geçersiz → NaN */
function parse(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text);
  return Number.isFinite(value) && value >= 0 ? value : NaN;
}

const fmt = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

function toBody(d: Defaults): BulkDefaults | string {
  const normal = {} as Record<NormalKey, { mode: "system" | "value"; days: number }>;
  for (const row of NORMAL_ROWS) {
    const item = d.normal[row.key];
    const days = parse(item.days);
    if (Number.isNaN(days)) return `${row.label} günü geçersiz.`;
    if (days !== null && (days > 31 || (days * 2) % 1 !== 0)) return `${row.label} günü 0–31 arasında, yarım gün adımlarıyla olmalı.`;
    normal[row.key] = { mode: item.mode, days: days ?? 0 };
  }
  const minutes = (raw: string, label: string) => {
    const value = parse(raw);
    if (Number.isNaN(value)) throw new Error(`${label} geçersiz.`);
    return value === null ? null : Math.round(value * 60);
  };
  const whole = (raw: string, label: string, maxValue: number) => {
    const value = parse(raw);
    if (value === null) return null;
    if (Number.isNaN(value) || !Number.isInteger(value) || value > maxValue) throw new Error(`${label} 0–${maxValue} arasında tam sayı olmalı.`);
    return value;
  };
  try {
    return {
      ...normal,
      holidayWorkDays: whole(d.holidayWorkDays, "Resmi tatil mesaisi günü", 31),
      weekendWorkMinutes: minutes(d.weekendWorkHours, "Hafta sonu mesaisi saati"),
      nightWorkMinutes: minutes(d.nightWorkHours, "Gece mesaisi saati"),
      overtimeMinutes: minutes(d.overtime1Hours, "Fazla mesai 1 saati"),
      overtime2Minutes: minutes(d.overtime2Hours, "Fazla mesai 2 saati"),
      missingDayReason: d.missingDayReason || null,
      premiumDays: whole(d.premiumDays, "Sigorta günü", 30) || null,
      shortWorkDays: whole(d.shortWorkDays, "Kısa çalışma günü", 31) ?? 0,
      remoteWorkDays: whole(d.remoteWorkDays, "Uzaktan çalışma günü", 31) ?? 0,
      costCenter: d.costCenter.trim() || null,
      projectCode: d.projectCode.trim() || null,
      authCode: d.authCode.trim() || null,
      includeRecurring: d.includeRecurring,
    };
  } catch (err) {
    return err instanceof Error ? err.message : "Öndeğerlerden biri geçersiz.";
  }
}

/* ------------------------------------------------------------------------ */
/* Küçük parçalar                                                             */
/* ------------------------------------------------------------------------ */

function Group({ title, hint, children, className }: { title: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cn("min-w-0 rounded-xl border border-border px-3 pt-1 pb-2", className)} title={hint}>
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function NumberBox({ value, onChange, label, placeholder, disabled }: { value: string; onChange?: (value: string) => void; label: string; placeholder?: string; disabled?: boolean }) {
  return (
    <Input
      inputMode="decimal"
      aria-label={label}
      value={value}
      placeholder={placeholder}
      disabled={disabled || !onChange}
      onChange={(e) => onChange?.(e.target.value)}
      className="h-7 w-20 text-right text-[13px] tabular-nums"
    />
  );
}

/* ------------------------------------------------------------------------ */
/* Ekran                                                                      */
/* ------------------------------------------------------------------------ */

/** Toplu Puantaj Girişi (DİA PER2100) */
export function TopluPuantajScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [data, setData] = useState<BulkScreen | null>(null);
  /** Günlük çalışma saati (Personel Parametreleri; yüklenmeden önce 7,5) */
  const dailyHours = data?.dailyHours ?? 7.5;
  const [company, setCompany] = useState("all");
  const [branch, setBranch] = useState("all");
  const [hidePrepared, setHidePrepared] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [visible, setVisible] = useState<BulkPerson[]>([]);
  const [defaults, setDefaults] = useState<Defaults>(emptyDefaults);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await fetchBulkScreen(year, month));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Personel listesi alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected(new Set());
    void load();
  }, [load]);

  const companies = useMemo(
    () => [...new Set((data?.people ?? []).map((p) => p.company).filter((name): name is string => Boolean(name)))].sort(),
    [data],
  );
  const branches = useMemo(
    () => [...new Set((data?.people ?? []).map((p) => p.branch ?? "MERKEZ"))].sort((a, b) => a.localeCompare(b, "tr")),
    [data],
  );
  const people = useMemo(
    () =>
      (data?.people ?? []).filter((p) => {
        if (company !== "all" && p.company !== company) return false;
        if (branch !== "all" && (p.branch ?? "MERKEZ") !== branch) return false;
        if (hidePrepared && p.timesheetId) return false;
        return true;
      }),
    [data, company, branch, hidePrepared],
  );

  const closed = data?.period.status === "CLOSED";
  const setNormal = (key: NormalKey, patch: Partial<Defaults["normal"][NormalKey]>) =>
    setDefaults((d) => ({ ...d, normal: { ...d.normal, [key]: { ...d.normal[key], ...patch } } }));
  const set = (key: Exclude<keyof Defaults, "normal" | "includeRecurring">) => (value: string) =>
    setDefaults((d) => ({ ...d, [key]: value }));

  const monthDays = new Date(year, month, 0).getDate();
  const premiumValue = parse(defaults.premiumDays);
  const overtimeHours = (parse(defaults.overtime1Hours) || 0) + (parse(defaults.overtime2Hours) || 0);

  async function create(overwrite: boolean) {
    const ids = [...selected];
    if (ids.length === 0) return setError("Puantaj hesaplanacak personeli seçin (satıra tıklayın ya da boşluk tuşuna basın).");
    const body = toBody(defaults);
    if (typeof body === "string") return setError(body);
    if (
      overwrite &&
      !(await ask({
        title: `${ids.length} kişinin ${periodLabel(year, month)} puantajı öndeğerlerle yeniden oluşturulacak`,
        body: "Elle yapılan düzeltmeler silinir. Devam edilsin mi?",
        confirmLabel: "Yeniden oluştur",
        tone: "danger",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await bulkCreateTimesheets({ year, month, userIds: ids, overwrite, defaults: body });
      setMessage({
        tone: result.warnings.length ? "info" : "success",
        text: `${result.created} kişinin ${periodLabel(year, month)} puantajı oluşturuldu ve hesaplandı.${result.warnings.length ? ` ${result.warnings.join(" ")}` : ""}`,
      });
      setSelected(new Set());
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ids = [...selected].filter((id) => data?.people.find((p) => p.id === id)?.timesheetId);
    if (ids.length === 0) return setError("Seçilenlerin bu ay puantajı yok.");
    if (
      !(await ask({
        title: `${ids.length} kişinin ${periodLabel(year, month)} puantaj fişi silinsin mi?`,
        body: "Ek ödeme/kesintileri ve bordrosuyla birlikte silinir.",
        confirmLabel: "Sil",
        tone: "danger",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await bulkDeleteTimesheets(year, month, ids);
      setMessage({ tone: "success", text: `${result.deleted} puantaj fişi silindi.` });
      setSelected(new Set());
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="Toplu Puantaj Girişi"
        description="Seçilen kişiler için ayın puantajını toplu oluşturur. Satıra çift tıklayınca personel kartı açılır."
      />

      {/* Firma · Şube ··· sayaçlar */}
      <div className="flex shrink-0 flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Firma
          <select className={cn(selectClass, "min-w-44 text-foreground")} value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="all">Genel (tümü)</option>
            {companies.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Şube
          <select className={cn(selectClass, "min-w-40 text-foreground")} value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="all">Tüm şubeler</option>
            {branches.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        {data && (
          <p className="ml-auto text-sm font-medium text-slate-600 dark:text-slate-300">
            6 Aylık Sigortalı Ortalaması: <b>{data.stats.sixMonthAverage}</b> · Düzenleme Ay Başı: <b>{data.stats.monthStart}</b> · İşe Giren:{" "}
            <b>{data.stats.joined}</b> · İşten Ayrılan: <b>{data.stats.left}</b> · Düzenleme Ay Sonu: <b>{data.stats.monthEnd}</b>
          </p>
        )}
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {closed && <Notice tone="info">{periodLabel(year, month)} dönemi kapatıldı; puantaj oluşturulamaz ve silinemez.</Notice>}

      <div className="h-[22rem] md:h-[26rem]">
      <DataGrid
        fill
        columns={COLUMNS}
        rows={people}
        rowKey={(p) => p.id}
        selected={selected}
        onSelectedChange={setSelected}
        multiSelect
        onOpen={(p) => router.push(`/bordrolama/personel/${p.id}`)}
        rowClassName={(p) => (!p.hasCard ? "text-emerald-700 dark:text-emerald-400" : undefined)}
        storageKey="kokpit.payroll.toplu-puantaj.columns"
        loading={data === null}
        onVisibleRowsChange={setVisible}
        emptyText="Listede personel yok."
        toolbar={
          <span className="hidden sm:inline">
            <b className="font-semibold text-foreground">Puantaj Hesaplanacak Personeli Seçiniz</b> (filtreleyin ya da boşluk tuşunu kullanın) ·{" "}
            <span className="text-emerald-700 dark:text-emerald-400">yeşil: ücret kartı yok</span> · çift tıklayınca personel kartı
          </span>
        }
      />
      </div>

      {/* Hazırlanan sayıları ve düzenleme ayı */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2">
        {data && (
          <p className="text-sm font-semibold">
            <span className="text-rose-700 dark:text-rose-300">Bordrosu Hazırlanmayan: {data.notPrepared}</span>, Hazırlanan: {data.prepared}
          </p>
        )}
        <label className="flex items-center gap-2 text-sm font-semibold">
          Puantaj Düzenleme Ayını Seçiniz
          <select className={cn(selectClass, "w-36 font-normal")} value={month} onChange={(e) => setPeriod(year, Number(e.target.value))}>
            {MONTH_NAMES.map((name, index) => (
              <option key={name} value={index + 1}>{name}-{year}</option>
            ))}
          </select>
          <select className={cn(selectClass, "w-24 font-normal")} value={year} onChange={(e) => setPeriod(Number(e.target.value), month)} aria-label="Yıl">
            {[year - 1, year, year + 1].map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hidePrepared} onChange={(e) => setHidePrepared(e.target.checked)} className="size-4 accent-teal-600" />
          Puantajı Yapılan Personeli Gösterme
        </label>
      </div>

      {/* Öndeğerler */}
      <section className="flex shrink-0 flex-col gap-1.5 rounded-2xl border border-border bg-card px-4 py-2">
        <h2 className="text-sm font-semibold">Öndeğerler</h2>
        {/* Kutular yan yana sığmazsa alt satıra geçer (dar ekran, büyük yazı) */}
        <fieldset disabled={closed || busy} className="flex min-w-0 flex-wrap gap-3">
          <Group className="flex-[1.2_1_31rem]" title="Normal Kazanç" hint="Sistemden Al: ÇSYS, onaylı izinler ve tatil takvimi. Öndeğeri Kullan: yazılan gün herkese uygulanır.">
            <table className="text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th />
                  <th className="pb-1 text-right font-medium">Gün</th>
                  <th className="pb-1 text-right font-medium">Saat</th>
                  <th className="pb-1 pl-2 text-left font-medium">Kaynak</th>
                </tr>
              </thead>
              <tbody>
                {NORMAL_ROWS.map((row) => {
                  const item = defaults.normal[row.key];
                  const days = parse(item.days);
                  return (
                    <tr key={row.key}>
                      <td className="py-px pr-2 text-right whitespace-nowrap">{row.label}</td>
                      <td className="py-px text-right">
                        <NumberBox
                          label={`${row.label} gün`}
                          value={item.days}
                          placeholder="0,00"
                          onChange={(value) => setNormal(row.key, { days: value, mode: value.trim() ? "value" : "system" })}
                        />
                      </td>
                      <td className="py-px pl-1 text-right">
                        <NumberBox label={`${row.label} saat`} value={days && !Number.isNaN(days) ? fmt(days * dailyHours) : ""} placeholder="0,00" />
                      </td>
                      <td className="py-px pl-2">
                        <select
                          className={cn(selectClass, "h-7 w-36 text-[13px]")}
                          value={item.mode}
                          onChange={(e) => setNormal(row.key, { mode: e.target.value as "system" | "value" })}
                        >
                          <option value="system">Sistemden Al</option>
                          <option value="value">Öndeğeri Kullan</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

          </Group>

          <Group className="flex-[1_1_22rem]" title="Ek Çalışmalar" hint="Boş bırakılanlar sistemden alınır (onaylı fazla mesai talepleri, hafta sonu ve tatil girişleri).">
            <table className="text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th />
                  <th className="pb-1 text-right font-medium">Gün</th>
                  <th className="pb-1 text-right font-medium">Saat</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-px pr-2 text-right whitespace-nowrap">Resmi Tatil Mesaisi</td>
                  <td className="py-px text-right"><NumberBox label="Resmi tatil mesaisi gün" value={defaults.holidayWorkDays} placeholder="0,00" onChange={set("holidayWorkDays")} /></td>
                  <td className="py-px pl-1 text-right">
                    <NumberBox label="Resmi tatil mesaisi saat" value={parse(defaults.holidayWorkDays) ? fmt((parse(defaults.holidayWorkDays) || 0) * dailyHours) : ""} placeholder="0,00" />
                  </td>
                </tr>
                <tr>
                  <td className="py-px pr-2 text-right whitespace-nowrap">Hafta Sonu Mesaisi</td>
                  <td className="py-px text-right">
                    <NumberBox label="Hafta sonu mesaisi gün" value={parse(defaults.weekendWorkHours) ? fmt((parse(defaults.weekendWorkHours) || 0) / dailyHours) : ""} placeholder="0,00" />
                  </td>
                  <td className="py-px pl-1 text-right"><NumberBox label="Hafta sonu mesaisi saat" value={defaults.weekendWorkHours} placeholder="0,00" onChange={set("weekendWorkHours")} /></td>
                </tr>
                {(
                  [
                    ["Gece Mesaisi", "nightWorkHours"],
                    ["Fazla Mesai 1", "overtime1Hours"],
                    ["Fazla Mesai 2", "overtime2Hours"],
                  ] as const
                ).map(([label, key]) => (
                  <tr key={key}>
                    <td className="py-px pr-2 text-right whitespace-nowrap">{label}</td>
                    <td />
                    <td className="py-px pl-1 text-right"><NumberBox label={`${label} saat`} value={defaults[key]} placeholder="0,00" onChange={set(key)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>

          </Group>

          <Group className="flex-[0.9_1_18rem]" title="Bağlantılar">
            <div className="flex flex-col gap-1.5 text-sm">
              {(
                [
                  ["Masraf Merkezi", "costCenter"],
                  ["Proje", "projectCode"],
                  ["Yetki Kodu", "authCode"],
                ] as const
              ).map(([label, key]) => (
                <label key={key} className="flex items-center gap-2">
                  <span className="w-28 shrink-0 text-right">{label}</span>
                  <Input value={defaults[key]} maxLength={60} onChange={(e) => set(key)(e.target.value)} className="h-7" />
                </label>
              ))}
            </div>
          </Group>
        </fieldset>

        <fieldset disabled={closed || busy} className="flex flex-wrap items-center gap-3">
          <label className="flex min-w-80 flex-1 items-center gap-2 text-sm">
            <span className="shrink-0">Eksik Gün Nedeni</span>
            <select className={selectClass} value={defaults.missingDayReason} onChange={(e) => set("missingDayReason")(e.target.value)}>
              <option value="">Otomatik (puantajdaki eksik güne göre)</option>
              {MISSING_DAY_REASONS.map(([code, label]) => <option key={code} value={code}>{code} · {label}</option>)}
            </select>
          </label>
          <select className={cn(selectClass, "w-36")} value="premium" disabled aria-label="Hesaplama türü">
            <option value="premium">Sigorta Günü</option>
          </select>
          <label
            className="flex items-center gap-2 text-sm"
            title="Personel Kartı F sekmesindeki sabit kalemler fişe eklenir. Ek Ödeme ve Kesinti Fişleri'ndeki (hareketli) kalemler zaten o ayın bordrosuna girer."
          >
            <input
              type="checkbox"
              checked={defaults.includeRecurring}
              onChange={(e) => setDefaults((d) => ({ ...d, includeRecurring: e.target.checked }))}
              className="size-4 accent-teal-600"
            />
            Sabit ve Hareketli Ek Kazanç-Kesinti-Sosyal Yardımları Bordroya Ekle
          </label>
        </fieldset>

        <fieldset disabled={closed || busy} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-muted/50 px-3 py-2 text-sm">
          <span className="font-semibold">Toplamlar</span>
          <label className="flex items-center gap-2">
            Sigorta Gün <NumberBox label="Sigorta günü" value={defaults.premiumDays} placeholder="oto" onChange={set("premiumDays")} />
            <NumberBox label="Sigorta saat" value={premiumValue && !Number.isNaN(premiumValue) ? fmt(premiumValue * dailyHours) : ""} placeholder="0,00" />
          </label>
          <label className="flex items-center gap-2">Bordro Gün <NumberBox label="Bordro günü" value={String(monthDays)} /></label>
          <label className="flex items-center gap-2">Fazla Mesai (Saat) <NumberBox label="Fazla mesai saat" value={overtimeHours ? fmt(overtimeHours) : ""} placeholder="0,00" /></label>
          <label className="flex items-center gap-2">Kısa Çalışma Gün <NumberBox label="Kısa çalışma günü" value={defaults.shortWorkDays} placeholder="0" onChange={set("shortWorkDays")} /></label>
          <label className="flex items-center gap-2">Uzaktan Çalışma Gün <NumberBox label="Uzaktan çalışma günü" value={defaults.remoteWorkDays} placeholder="0" onChange={set("remoteWorkDays")} /></label>

        </fieldset>
      </section>

      <PayrollActionBar>
          <Button onClick={() => void create(false)} disabled={busy || closed}>
            <FilePlus2 aria-hidden />
            {busy ? "İşleniyor…" : `Puantajları Oluştur${selected.size ? ` (${selected.size})` : ""}`}
          </Button>
          <Button variant="destructive" onClick={() => void remove()} disabled={busy || closed || selected.size === 0}>
            <Trash2 aria-hidden />
            Puantajları Sil
          </Button>
          <MenuButton
            label="Diğer"
            icon={MoreHorizontal}
            disabled={busy}
            items={[
              { label: "Seçilenlerin puantajını yeniden oluştur (üzerine yaz)", disabled: closed || selected.size === 0, onSelect: () => void create(true) },
              { label: "Listedekilerin hepsini seç", onSelect: () => setSelected(new Set(visible.map((p) => p.id))) },
              { label: "Puantajı olmayanları seç", onSelect: () => setSelected(new Set(visible.filter((p) => !p.timesheetId && p.hasCard).map((p) => p.id))) },
              { label: "Seçimi kaldır", onSelect: () => setSelected(new Set()) },
              { label: "Öndeğerleri temizle", onSelect: () => setDefaults(emptyDefaults()) },
              { label: "Personel Puantaj Listesi'ne git", onSelect: () => router.push("/bordrolama/puantaj") },
            ]}
          />
          <MenuButton
            label="Raporlar"
            icon={FileText}
            items={[
              {
                label: "Personel listesini yazdır",
                disabled: visible.length === 0,
                onSelect: () => printGrid(`Toplu Puantaj Girişi · ${periodLabel(year, month)}`, COLUMNS, visible),
              },
              {
                label: "Excel'e aktar",
                disabled: visible.length === 0,
                onSelect: () => void downloadGridExcel(`toplu-puantaj-${year}-${String(month).padStart(2, "0")}.xlsx`, "Toplu Puantaj", COLUMNS, visible),
              },
            ]}
          />
          <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
            <X aria-hidden />
            Vazgeç
          </Button>
      </PayrollActionBar>
      {confirmDialog}
    </div>
  );
}
