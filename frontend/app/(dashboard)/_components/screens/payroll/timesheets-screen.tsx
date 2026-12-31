"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  CheckSquare,
  Eye,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  calculateTimesheets,
  createTimesheet,
  deleteTimesheets,
  fetchPuantajFisleri,
  fetchSlip,
  fetchSlipDetails,
  fetchWageCards,
  formatAmount,
  generateTimesheets,
  MONTH_NAMES,
  PAYMENT_METHOD_LABELS,
  parseAmount,
  periodEndDate,
  personName,
  runPayroll,
  saveWageCard,
  setTimesheetsApproved,
  type PaymentMethod,
  type PuantajRow,
  type Slip,
  type WageCardRow,
  fetchTimesheetChart,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { bordroGaps } from "./workplace-panel";
import { DataGrid, type GridColumn } from "./data-grid";
import { printGrid, downloadGridExcel } from "./grid-export";
import { MenuButton } from "./menu-button";
import { errorText, FormField, Notice, PayrollActionBar, PayrollHeader, selectClass, usePayrollPeriod } from "./payroll-shared";
import { printSlip } from "./slip-print";
import { downloadTimesheetChart } from "./puantaj-cetveli";
import { useConfirm } from "../../use-confirm";

/* ------------------------------------------------------------------------ */
/* Sütunlar: DİA'daki Personel Puantaj Listesi sırasıyla                      */
/* ------------------------------------------------------------------------ */

type Group = "kimlik" | "kazanc" | "vergi" | "net" | "isveren" | "diger" | "kokpit";

const GROUPS: Record<Group, { label: string; tone: string }> = {
  kimlik: { label: "Kimlik", tone: "" },
  kazanc: { label: "Kazanç ve SGK", tone: "bg-teal-500/[0.08]" },
  vergi: { label: "Vergiler", tone: "bg-sky-500/[0.08]" },
  net: { label: "Net", tone: "bg-emerald-500/[0.10]" },
  isveren: { label: "İşveren", tone: "bg-violet-500/[0.08]" },
  diger: { label: "Diğer", tone: "" },
  kokpit: { label: "Ödeme (Kokpit)", tone: "bg-amber-500/[0.07]" },
};

type Column = {
  key: string;
  label: string;
  group: Group;
  /** Açılır başlık ipucu */
  title?: string;
  /** Tutar sütunu: sağa yaslı, toplamı alınır */
  money?: (row: PuantajRow) => string | null;
  text?: (row: PuantajRow) => ReactNode;
  width?: string;
  center?: boolean;
};

const fromSlip = (getter: (slip: Slip) => string | null | undefined) => (row: PuantajRow) =>
  row.slip ? (getter(row.slip) ?? null) : null;
const sub = (a: string, b: string) => String(Math.round((Number(a) - Number(b)) * 100) / 100);
const add = (a: string, b: string) => String(Math.round((Number(a) + Number(b)) * 100) / 100);

/** DİA PER2000 sütunları, aynı sırayla; sonda Kokpit'in ödeme sütunları */
const COLUMNS: Column[] = [
  {
    key: "flagB",
    label: "B",
    group: "kimlik",
    center: true,
    title: "Banka maaş ödeme listesine aktarıldı (D: bankadan döndü)",
    text: (r) =>
      r.slip?.paymentStatus === "RETURNED" ? (
        <span className="font-semibold text-amber-700 dark:text-amber-300" title="Bankadan döndü, yeniden ödenmeli">D</span>
      ) : r.slip?.bankExportId ? (
        <span className="font-semibold text-emerald-700 dark:text-emerald-300">✓</span>
      ) : (
        "-"
      ),
  },
  {
    key: "flagE",
    label: "[E]",
    group: "kimlik",
    center: true,
    title: "E-Bildirge'ye aktarıldı (✓ SGK'ya verildi ya da tahakkuk etti, K: dosyası kaydedildi)",
    text: (r) =>
      !r.sgk ? (
        "-"
      ) : r.sgk.status === "SAVED" ? (
        <span className="font-semibold text-sky-700 dark:text-sky-300" title="E-Bildirge dosyası kaydedildi, SGK'ya verildi olarak işaretlenmedi">K</span>
      ) : (
        <span
          className="font-semibold text-emerald-700 dark:text-emerald-300"
          title={r.sgk.status === "ACCRUED" ? "Tahakkuk etti" : "SGK'ya verildi"}
        >
          ✓
        </span>
      ),
  },
  {
    key: "flagM",
    label: "M",
    group: "kimlik",
    center: true,
    title: "Muhasebeleşti (Muhasebe Fişi'ne alındı)",
    text: (r) => (r.slip?.accountingExportedAt ? <span className="font-semibold text-emerald-700 dark:text-emerald-300">✓</span> : "-"),
  },
  { key: "sicil", label: "Sicil No", group: "kimlik", text: (r) => r.timesheet.person.sicilNo },
  {
    key: "name",
    label: "Adı Soyadı",
    group: "kimlik",
    width: "min-w-44",
    text: (r) => <span className="font-medium">{personName(r.timesheet.person)}</span>,
  },
  { key: "branch", label: "Şube", group: "kimlik", text: (r) => r.timesheet.person.branch ?? "MERKEZ" },
  { key: "date", label: "Düzenleme T.", group: "kimlik", text: (r) => periodEndDate(r.timesheet.year, r.timesheet.month) },
  {
    key: "method",
    label: "Yöntem",
    group: "kimlik",
    text: (r) => PAYMENT_METHOD_LABELS[r.slip?.paymentMethod ?? r.timesheet.paymentMethod ?? "GROSS"],
  },
  { key: "days", label: "SSK Gün", group: "kazanc", text: (r) => r.timesheet.premiumDays },
  { key: "gross", label: "Brüt Kazanç", group: "kazanc", money: fromSlip((s) => s.grossEarnings) },
  { key: "sgk", label: "İşçi SSK", group: "kazanc", money: fromSlip((s) => s.employeeSgk) },
  { key: "unemp", label: "İşsizlik İşçi", group: "kazanc", money: fromSlip((s) => s.employeeUnemployment) },
  { key: "taxBase", label: "G.V. Matrahı", group: "vergi", money: fromSlip((s) => s.taxBaseAboveMinimum) },
  { key: "cumulative", label: "+ G.V. Matrahı", group: "vergi", title: "Kümülatif gelir vergisi matrahı", money: fromSlip((s) => s.cumulativeTaxBaseAfter) },
  { key: "tax", label: "Gelir Vergisi", group: "vergi", money: fromSlip((s) => sub(s.incomeTaxCalculated, s.minimumWageIncomeTaxExemption)) },
  {
    key: "taxExempt",
    label: "G.V. İstisna",
    group: "vergi",
    title: "Gelir vergisinden istisna: yemek ve sağlık sigortası istisnası, engellilik indirimi",
    money: (r) =>
      r.slip
        ? String(
            Math.round(
              (Number(r.extras.mealExempt) + Number(r.extras.healthInsuranceExempt) + Number(r.slip.disabilityDeduction)) * 100,
            ) / 100,
          )
        : null,
  },
  { key: "mwTax", label: "Asgari Ücret G.V.", group: "vergi", money: fromSlip((s) => s.minimumWageIncomeTaxExemption) },
  { key: "mwStamp", label: "Asgari Ücret D.V.", group: "vergi", money: fromSlip((s) => s.minimumWageStampExemption) },
  { key: "taxPay", label: "Ödenecek G.V.", group: "vergi", money: fromSlip((s) => s.incomeTaxPayable) },
  { key: "stamp", label: "Damga Vergisi", group: "vergi", money: fromSlip((s) => sub(s.stampTaxCalculated, s.minimumWageStampExemption)) },
  { key: "stampPay", label: "Ödenecek D.V.", group: "vergi", money: fromSlip((s) => s.stampTaxPayable) },
  { key: "net", label: "Net Kazanç", group: "net", money: fromSlip((s) => s.netPay) },
  { key: "agi", label: "Ödenecek A.G.İ.", group: "net", title: "Asgari geçim indirimi (2022'den beri uygulanmıyor)", money: () => null },
  { key: "empUnemp", label: "İşsizlik İşv.", group: "isveren", money: fromSlip((s) => s.employerUnemployment) },
  { key: "empSgk", label: "SSK İşv.", group: "isveren", money: fromSlip((s) => s.employerSgk) },
  {
    key: "costNoIncentive",
    label: "İşv. Maliyeti (Teşviksiz)",
    group: "isveren",
    money: fromSlip((s) => add(add(s.employerCost, s.treasuryDiscount), s.incentiveDiscount ?? "0")),
  },
  { key: "cost", label: "İşv. Maliyeti (Teşvikli)", group: "isveren", money: fromSlip((s) => s.employerCost) },
  { key: "health", label: "İşv. Sağlık Sigortası (Tutar)", group: "isveren", money: (r) => r.extras.healthInsurance },
  {
    key: "healthExempt",
    label: "İşv. Sağlık Sigortası (İstisna)",
    group: "isveren",
    title: "Ücretin %15'ine kadar gelir vergisi istisnası",
    money: (r) => r.extras.healthInsuranceExempt,
  },
  { key: "mealExempt", label: "Yemek Yardımı (İstisna)", group: "diger", title: "D sekmesindeki yemek kalemleri", money: (r) => r.extras.mealExempt },
  { key: "mealTaxable", label: "Yemek Yardımı (Vergili)", group: "diger", title: "B sekmesindeki yemek kalemleri", money: (r) => r.extras.mealTaxable },
  { key: "createdBy", label: "Ekleyen", group: "diger", text: (r) => r.timesheet.createdBy ?? "ÇSYS" },
  { key: "updatedBy", label: "Son Değiştiren", group: "diger", text: (r) => r.timesheet.updatedBy ?? "" },
  { key: "bes", label: "BES", group: "kokpit", money: fromSlip((s) => s.besDeduction) },
  { key: "netEarn", label: "Sosyal Yardım", group: "kokpit", money: fromSlip((s) => s.netEarnings) },
  { key: "netDed", label: "Kesintiler", group: "kokpit", money: fromSlip((s) => s.netDeductions) },
  { key: "garnish", label: "İcra/Nafaka", group: "kokpit", money: fromSlip((s) => s.garnishmentDeduction ?? "0") },
  { key: "payable", label: "Ödenecek", group: "kokpit", money: fromSlip((s) => s.payable) },
  { key: "discount", label: "Hazine İndirimi", group: "kokpit", money: fromSlip((s) => s.treasuryDiscount) },
  {
    key: "incentive",
    label: "Teşvik İndirimi",
    group: "kokpit",
    title: "SGK teşviki (Ücret Kartı → kanun no 06111 / 14857)",
    money: fromSlip((s) => s.incentiveDiscount ?? "0"),
  },
];

function moneyText(raw: string | null | undefined) {
  if (raw === null || raw === undefined || Number(raw) === 0) return "";
  return formatAmount(raw);
}

const STATUS_LABEL = { DRAFT: "Taslak", APPROVED: "Onaylı" } as const;

/** Tablo sütunları: tutarlar sayı olarak süzülür, sıralanır ve toplanır */
function gridColumns(closedMonths: Set<number>): GridColumn<PuantajRow>[] {
  const columns: GridColumn<PuantajRow>[] = COLUMNS.map((column) => {
    const getter = column.money;
    const align = getter || column.key === "days" ? ("right" as const) : column.center ? ("center" as const) : ("left" as const);
    if (getter) {
      return {
        key: column.key,
        label: column.label,
        title: column.title,
        align,
        tone: GROUPS[column.group].tone,
        value: (row: PuantajRow) => {
          const raw = getter(row);
          return raw === null || Number(raw) === 0 ? null : Number(raw);
        },
        render: (row: PuantajRow) => moneyText(getter(row)),
        numeric: "money" as const,
        total: "sum" as const,
        formatTotal: (value: number) => moneyText(String(value)),
      };
    }
    return {
      key: column.key,
      label: column.label,
      title: column.title,
      align,
      tone: GROUPS[column.group].tone,
      className: column.width,
      value: (row: PuantajRow) =>
        column.key === "days"
          ? row.timesheet.premiumDays
          : column.key === "flagB"
            ? (row.slip?.paymentStatus === "RETURNED" ? "D" : row.slip?.bankExportId ? "✓" : "-")
            : column.key === "flagM"
            ? (row.slip?.accountingExportedAt ? "✓" : "-")
            : column.key === "name"
            ? personName(row.timesheet.person)
            : String(column.text?.(row) ?? ""),
      render: column.key === "days"
        ? (row: PuantajRow) => (
            <span className={cn(row.timesheet.premiumDays < 30 && "font-semibold text-amber-700 dark:text-amber-300")}>
              {row.timesheet.premiumDays}
            </span>
          )
        : column.text,
      total: column.key === "days" ? ("sum" as const) : undefined,
      numeric: column.key === "days" ? ("int" as const) : undefined,
    };
  });
  columns.push({
    key: "status",
    label: "Durum",
    value: (row) =>
      closedMonths.has(row.timesheet.month) ? "Kapalı" : `${STATUS_LABEL[row.timesheet.status]}${row.slip ? "" : " hesaplanmadı"}`,
    render: (row) => (
      <>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium",
            closedMonths.has(row.timesheet.month)
              ? "bg-zinc-500/15"
              : row.timesheet.status === "APPROVED"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/10 text-amber-800 dark:text-amber-200",
          )}
        >
          {closedMonths.has(row.timesheet.month) ? "Kapalı" : STATUS_LABEL[row.timesheet.status]}
        </span>
        {!row.slip && <span className="ml-1 text-[11px] text-rose-700 dark:text-rose-300">hesaplanmadı</span>}
      </>
    ),
  });
  return columns;
}

/* ------------------------------------------------------------------------ */
/* Ekran                                                                      */
/* ------------------------------------------------------------------------ */

/** Personel Puantaj Listesi (DİA PER2000): her kişinin her ayı için bir puantaj fişi */
export function TimesheetsScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const { year, month: sharedMonth, setPeriod } = usePayrollPeriod();
  const [monthFilter, setMonthFilter] = useState<number | "all">("all");
  const [companyId, setCompanyId] = useState("all");
  const [branch, setBranch] = useState("all");
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchPuantajFisleri>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [multi, setMulti] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);

  const month = monthFilter === "all" ? null : monthFilter;

  const load = useCallback(async () => {
    try {
      setData(await fetchPuantajFisleri(year, month));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Puantaj listesi alınamadı."));
    }
  }, [year, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected(new Set());
    void load();
  }, [load]);

  const rows = useMemo(() => {
    return (data?.rows ?? []).filter(({ timesheet }) => {
      if (companyId !== "all" && String(timesheet.person.companyId) !== companyId) return false;
      if (branch !== "all" && timesheet.person.branch !== branch) return false;
      return true;
    });
  }, [data, companyId, branch]);
  const [visibleRows, setVisibleRows] = useState<PuantajRow[]>([]);

  const selectedRows = rows.filter((row) => selected.has(row.timesheet.id));
  const single = selectedRows.length === 1 ? selectedRows[0] : null;
  /** Bordrosu hesaplanmış satırların bordro numaraları (PDF için) */
  const selectedSlips = selectedRows.flatMap((row) => (row.slip ? [row.slip.id] : []));
  const visibleSlips = visibleRows.flatMap((row) => (row.slip ? [row.slip.id] : []));
  const visibleMonths = new Set(visibleRows.filter((row) => row.slip).map((row) => `${row.timesheet.year}-${row.timesheet.month}`)).size;

  async function downloadPdf(kind: "slips" | "register" | "carsaf", slipIds: number[]) {
    setBusy(true);
    setError(null);
    try {
      const details = await fetchSlipDetails(slipIds);
      if (kind === "carsaf") await (await import("./carsaf-bordro")).downloadCarsafExcel(details);
      else {
        const pdfs = await import("./payroll-pdf");
        if (kind === "slips") await pdfs.downloadPayslipsPdf(details);
        else await pdfs.downloadPayrollRegisterPdf(details);
      }
      const gaps = bordroGaps(details);
      setMessage(gaps ? { tone: "info", text: `${kind === "carsaf" ? "Excel" : "PDF"} indirildi. Eksik bilgi: ${gaps}` } : null);
    } catch (err) {
      setError(errorText(err, "PDF oluşturulamadı."));
    } finally {
      setBusy(false);
    }
  }
  const closedMonths = useMemo(
    () => new Set((data?.periods ?? []).filter((p) => p.status === "CLOSED").map((p) => p.month)),
    [data],
  );
  const columns = useMemo(() => gridColumns(closedMonths), [closedMonths]);

  const open = (id: number, readOnly = false) =>
    router.push(`/bordrolama/puantaj/${id}${readOnly ? "?incele=1" : ""}`);

  async function run(action: () => Promise<{ tone: "success" | "info"; text: string } | void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await action();
      if (result) setMessage(result);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const ids = selectedRows.map((row) => row.timesheet.id);
  const needMonth = (verb: string) => {
    if (month) return month;
    setError(`${verb} için sağ üstteki "Aylar" listesinden bir ay seçin.`);
    return null;
  };

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="Personel Puantaj Listesi" description="Her kişinin her ayı için bir puantaj fişi. Satıra çift tıklayınca puantaj kartı açılır."
      />

      {/* Filtreler: Firma · Dönem · Şube · Ara ··· Aylar */}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <FormField label="Firma">
          <select className={cn(selectClass, "min-w-44")} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="all">Genel (tümü)</option>
            {data?.companies.map((company) => (
              <option key={company.id} value={company.id}>{company.name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Dönem">
          <select
            className={cn(selectClass, "min-w-56")}
            value={year}
            onChange={(e) => setPeriod(Number(e.target.value), sharedMonth)}
          >
            {[year - 1, year, year + 1].map((item) => (
              <option key={item} value={item}>
                {item} (01.01.{item} - 31.12.{item})
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Şube">
          <select className={cn(selectClass, "min-w-40")} value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="all">Tüm şubeler</option>
            {data?.branches.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </FormField>
        <div className="ml-auto">
          <FormField label="Aylar">
            <select
              className={cn(selectClass, "min-w-36")}
              value={monthFilter}
              onChange={(e) => {
                const next = e.target.value === "all" ? "all" : Number(e.target.value);
                setMonthFilter(next);
                if (next !== "all") setPeriod(year, next);
              }}
            >
              <option value="all">Tüm Aylar</option>
              {MONTH_NAMES.map((name, index) => (
                <option key={name} value={index + 1}>{name}</option>
              ))}
            </select>
          </FormField>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {/* Tablo: başlık üstündeki satırda sütun filtreleri */}
      <DataGrid
        columns={columns}
        rows={rows}
        rowKey={(row) => row.timesheet.id}
        selected={selected}
        onSelectedChange={setSelected}
        multiSelect={multi}
        onOpen={(row) => open(row.timesheet.id)}
        storageKey="kokpit.payroll.puantaj-listesi.columns"
        loading={data === null}
        onVisibleRowsChange={setVisibleRows}
        totalLabelKey="name"
        emptyText={
          <>Puantaj fişi yok. Aşağıdan &quot;Ekle&quot; ile tek kişi, &quot;Diğer → Toplu puantaj hazırla&quot; ile ücret kartı olan herkes için oluşturun.</>
        }
        toolbar={
          <span className="hidden gap-3 lg:flex">
            {(Object.keys(GROUPS) as Group[]).filter((g) => GROUPS[g].tone).map((group) => (
              <span key={group} className="flex items-center gap-1">
                <span className={cn("inline-block size-3 rounded-sm border border-border saturate-200", GROUPS[group].tone)} />
                {GROUPS[group].label}
              </span>
            ))}
            <button type="button" onClick={() => void load()} className="rounded-md p-0.5 hover:bg-muted" aria-label="Yenile">
              <RefreshCw className="size-3.5" />
            </button>
          </span>
        }
      />

      {/* Alt düğmeler: DİA'daki gibi */}
      <PayrollActionBar>
          <Button
            variant={multi ? "secondary" : "outline"}
            onClick={() => {
              setMulti((value) => !value);
              setSelected(new Set());
            }}
          >
            <CheckSquare aria-hidden />
            Seç
          </Button>
          <Button onClick={() => setAdding(true)} disabled={busy}>
            <Plus aria-hidden />
            Ekle
          </Button>
          <Button variant="outline" disabled={!single} onClick={() => single && open(single.timesheet.id)}>
            <Pencil aria-hidden />
            Değiştir
          </Button>
          <Button variant="outline" disabled={!single} onClick={() => single && open(single.timesheet.id, true)}>
            <Eye aria-hidden />
            İncele
          </Button>
          <Button
            variant="destructive"
            disabled={selected.size === 0 || busy}
            onClick={async () => {
              if (
                !(await ask({
                  title: `${selected.size} puantaj fişi silinsin mi?`,
                  body: "Ek ödeme/kesintileri ve bordrolarıyla birlikte silinir.",
                  confirmLabel: "Sil",
                  tone: "danger",
                }))
              ) {
                return;
              }
              void run(async () => {
                const result = await deleteTimesheets(ids);
                setSelected(new Set());
                return { tone: "success", text: `${result.deleted} fiş silindi.` };
              });
            }}
          >
            <Trash2 aria-hidden />
            Sil
          </Button>
          <MenuButton
            label="Yazdır"
            icon={Printer}
            items={[
              {
                label: "Listeyi yazdır",
                onSelect: () => printGrid(`Personel Puantaj Listesi · ${month ? `${MONTH_NAMES[month - 1]} ` : ""}${year}`, columns, visibleRows),
                disabled: visibleRows.length === 0,
              },
              {
                label: `Ücret pusulası PDF (seçilenler${selectedSlips.length ? `: ${selectedSlips.length}` : ""})`,
                disabled: selectedSlips.length === 0 || busy,
                onSelect: () => void downloadPdf("slips", selectedSlips),
              },
              {
                label: `Ücret pusulaları PDF (listedeki ${visibleSlips.length} bordro)`,
                disabled: visibleSlips.length === 0 || busy,
                onSelect: () => void downloadPdf("slips", visibleSlips),
              },
              {
                label: visibleMonths > 1 ? "Çarşaf bordro Excel (önce bir ay seçin)" : "Çarşaf bordro Excel (bu ay)",
                disabled: visibleSlips.length === 0 || visibleMonths > 1 || busy,
                onSelect: () => void downloadPdf("carsaf", visibleSlips),
              },
              {
                label: visibleMonths > 1 ? "Çarşaf bordro PDF (önce bir ay seçin)" : "Çarşaf bordro PDF (bu ay)",
                disabled: visibleSlips.length === 0 || visibleMonths > 1 || busy,
                onSelect: () => void downloadPdf("register", visibleSlips),
              },
              {
                label: "Ücret pusulası yazdır (seçili fiş)",
                disabled: !single?.slip,
                onSelect: () => {
                  if (single?.slip) void fetchSlip(single.slip.id).then(printSlip).catch((err) => setError(errorText(err)));
                },
              },
              {
                label: "Aylık puantaj cetveli (ÇSYS'den, Excel)",
                onSelect: () => {
                  const chartMonth = month ?? sharedMonth;
                  void fetchTimesheetChart(year, chartMonth)
                    .then(async (chart) => {
                      if (chart.rows.length === 0) {
                        setError(`${MONTH_NAMES[chartMonth - 1]} ${year}: ÇSYS'de verisi olan puantaj fişi yok.`);
                        return;
                      }
                      await downloadTimesheetChart(chart);
                      setMessage({
                        tone: "info",
                        text: `${chart.rows.length} kişilik cetvel indirildi${chart.skipped ? `; ÇSYS'de verisi olmayan ${chart.skipped} kişi alınmadı` : ""}.`,
                      });
                    })
                    .catch((err) => setError(errorText(err)));
                },
              },
              {
                label: "Excel'e aktar",
                onSelect: () =>
                  void downloadGridExcel(
                    `puantaj-listesi-${year}${month ? `-${String(month).padStart(2, "0")}` : ""}.xlsx`,
                    "Puantaj Listesi",
                    columns,
                    visibleRows,
                    6,
                  ),
                disabled: visibleRows.length === 0,
              },
            ]}
          />
          <MenuButton
            label="Diğer"
            icon={MoreHorizontal}
            disabled={busy}
            items={[
              {
                label: "Seçilenleri hesapla",
                disabled: selected.size === 0,
                onSelect: () =>
                  void run(async () => {
                    const result = await calculateTimesheets(ids);
                    return {
                      tone: result.warnings.length ? "info" : "success",
                      text: `${result.calculated} fiş hesaplandı.${result.warnings.length ? ` ${result.warnings.join(" ")}` : ""}`,
                    };
                  }),
              },
              {
                label: "Seçilenleri onayla",
                disabled: selected.size === 0,
                onSelect: () =>
                  void run(async () => {
                    const result = await setTimesheetsApproved(ids, true);
                    return { tone: "success", text: `${result.updated} fiş onaylandı.` };
                  }),
              },
              {
                label: "Onayı kaldır",
                disabled: selected.size === 0,
                onSelect: () =>
                  void run(async () => {
                    const result = await setTimesheetsApproved(ids, false);
                    return { tone: "success", text: `${result.updated} fişin onayı kaldırıldı.` };
                  }),
              },
              {
                label: "Toplu puantaj hazırla (ÇSYS'den)",
                onSelect: () => {
                  const m = needMonth("Toplu puantaj");
                  if (!m) return;
                  void run(async () => {
                    const result = await generateTimesheets(year, m, false);
                    return {
                      tone: "success",
                      text: `${MONTH_NAMES[m - 1]} ${year}: ${result.generated} kişinin puantajı ÇSYS'den hazırlandı ve hesaplandı.${result.kept ? ` Elle düzeltilmiş ya da onaylı ${result.kept} fiş korundu.` : ""}`,
                    };
                  });
                },
              },
              {
                label: "Ayın bütün bordrosunu hesapla",
                onSelect: () => {
                  const m = needMonth("Hesap");
                  if (!m) return;
                  void run(async () => {
                    const result = await runPayroll(year, m);
                    return {
                      tone: result.warnings.length ? "info" : "success",
                      text: `${result.calculated} bordro hesaplandı.${result.warnings.length ? ` Dikkat: ${result.warnings.join(" ")}` : ""}`,
                    };
                  });
                },
              },
            ]}
          />
          <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
            <X aria-hidden />
            Vazgeç
          </Button>
          <span className="sr-only" aria-live="polite">{busy ? "İşlem yapılıyor" : ""}</span>
          {busy && <ListChecks className="size-4 animate-pulse text-muted-foreground" aria-hidden />}
      </PayrollActionBar>

      {adding && (
        <AddPanel
          year={year}
          month={month ?? sharedMonth}
          existing={new Set((data?.rows ?? []).map((row) => `${row.timesheet.month}|${row.timesheet.person.id}`))}
          onClose={() => setAdding(false)}
          onCreated={(id) => router.push(`/bordrolama/puantaj/${id}`)}
        />
      )}
      {confirmDialog}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Ekle: ay ve personel seçip fiş açar                                         */
/* ------------------------------------------------------------------------ */

function AddPanel({
  year,
  month,
  existing,
  onClose,
  onCreated,
}: {
  year: number;
  month: number;
  existing: Set<string>;
  onClose: () => void;
  onCreated: (id: number) => void;
}) {
  const [people, setPeople] = useState<WageCardRow[] | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(month);
  const [userId, setUserId] = useState("");
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("GROSS");
  const [wage, setWage] = useState("");
  const [bes, setBes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchWageCards()
      // Aktif herkes; ücret kartı pasif olanlar hariç
      .then((rows) => setPeople(rows.filter((row) => row.person.isActive && row.card?.isActive !== false)))
      .catch((err) => setError(errorText(err, "Personel listesi alınamadı.")));
  }, []);

  const q = search.trim().toLocaleLowerCase("tr-TR");
  const available = (people ?? []).filter(
    (row) =>
      !existing.has(`${selectedMonth}|${row.person.id}`) &&
      (!q || `${row.person.sicilNo} ${personName(row.person)}`.toLocaleLowerCase("tr-TR").includes(q)),
  );
  const chosen = (people ?? []).find((row) => String(row.person.id) === userId) ?? null;
  const needsCard = Boolean(chosen && !chosen.card);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!chosen) return setError("Personel seçin.");
    setBusy(true);
    setError(null);
    try {
      if (needsCard) {
        const amount = parseAmount(wage);
        if (!amount || Number(amount) <= 0) {
          setBusy(false);
          return setError(`Aylık ${method === "NET" ? "net" : "brüt"} ücreti yazın (ör. 45.000,00).`);
        }
        await saveWageCard(chosen.person.id, {
          paymentMethod: method,
          monthlyGross: method === "GROSS" ? amount : "0",
          monthlyNet: method === "NET" ? amount : null,
          besEnrolled: bes,
          disabilityDegree: 0,
          treasuryDiscount: "STANDARD",
          openingTaxBase: "0",
          openingYear: null,
          openingMonth: null,
          note: null,
          isActive: true,
        });
      }
      const created = await createTimesheet(year, selectedMonth, chosen.person.id);
      onCreated(created.id);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <SidePanel label="Puantaj fişi ekle" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-semibold">Puantaj fişi ekle</h2>
          <p className="text-sm text-muted-foreground">
            Fiş ÇSYS giriş-çıkışları ve izinlerden doldurulur, sonra puantaj kartında düzeltebilirsiniz.
          </p>
        </div>
        <FormField label="Puantaj düzenleme ayı">
          <select className={selectClass} value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))}>
            {MONTH_NAMES.map((name, index) => (
              <option key={name} value={index + 1}>{name}-{year}</option>
            ))}
          </select>
        </FormField>

        <div className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Sicil no · Adı soyadı</span>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ara" />
          <div className="max-h-64 overflow-auto rounded-xl border border-border">
            {people === null ? (
              <p className="p-3 text-muted-foreground">Yükleniyor…</p>
            ) : available.length === 0 ? (
              <p className="p-3 text-muted-foreground">Bu ay için eklenecek kişi yok.</p>
            ) : (
              available.map((row) => (
                <label
                  key={row.person.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 border-b border-border/60 px-3 py-2 last:border-0 hover:bg-muted/50",
                    userId === String(row.person.id) && "bg-teal-500/10",
                  )}
                >
                  <input
                    type="radio"
                    name="person"
                    value={row.person.id}
                    checked={userId === String(row.person.id)}
                    onChange={(e) => setUserId(e.target.value)}
                    className="accent-teal-600"
                  />
                  <span className="tabular-nums text-muted-foreground">{row.person.sicilNo}</span>
                  <span className="flex-1">{personName(row.person)}</span>
                  {!row.card && <span className="text-xs text-amber-700 dark:text-amber-300">ücret kartı yok</span>}
                </label>
              ))
            )}
          </div>
        </div>

        {needsCard && (
          <fieldset className="flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
            <legend className="px-1 text-sm font-medium">Ücret kartı da açılacak</legend>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Yöntem">
                <select className={selectClass} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  <option value="GROSS">{PAYMENT_METHOD_LABELS.GROSS}</option>
                  <option value="NET">{PAYMENT_METHOD_LABELS.NET}</option>
                </select>
              </FormField>
              <FormField label={method === "NET" ? "Aylık net (TL)" : "Aylık brüt (TL)"}>
                <Input inputMode="decimal" value={wage} onChange={(e) => setWage(e.target.value)} placeholder="45.000,00" />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={bes} onChange={(e) => setBes(e.target.checked)} className="size-4 accent-teal-600" />
              BES&apos;e dahil
            </label>
            <p className="text-xs text-muted-foreground">Engellilik, hazine indirimi ve devreden matrah sonradan Ücret Kartları&apos;ndan girilebilir.</p>
          </fieldset>
        )}

        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={busy || !chosen}>{busy ? "Hazırlanıyor…" : "Ekle ve kartı aç"}</Button>
        </div>
      </form>
    </SidePanel>
  );
}


