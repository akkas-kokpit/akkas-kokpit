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
  Search,
  Trash2,
  X,
} from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  calculateTimesheets,
  createTimesheet,
  deleteTimesheets,
  fetchPuantajFisleri,
  fetchSlip,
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
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { MenuButton } from "./menu-button";
import { errorText, FormField, Notice, PayrollTabs, selectClass, usePayrollPeriod } from "./payroll-shared";
import { printSlip } from "./slip-print";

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
  { key: "flagB", label: "B", group: "kimlik", center: true, title: "Banka maaş ödeme listesine aktarıldı", text: () => "-" },
  { key: "flagE", label: "[E]", group: "kimlik", center: true, title: "E-Bildirge'ye aktarıldı", text: () => "-" },
  { key: "flagM", label: "M", group: "kimlik", center: true, title: "Muhasebeleşti", text: () => "-" },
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
  { key: "taxExempt", label: "G.V. İstisna", group: "vergi", money: () => null },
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
    money: fromSlip((s) => add(s.employerCost, s.treasuryDiscount)),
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
  { key: "files", label: "Ek Dosya Sayısı", group: "diger", center: true, text: () => "0" },
  { key: "voucher", label: "Cari Fiş No", group: "diger", text: () => "" },
  { key: "mealExempt", label: "Yemek Yardımı (İstisna)", group: "diger", title: "D sekmesindeki yemek kalemleri", money: (r) => r.extras.mealExempt },
  { key: "mealTaxable", label: "Yemek Yardımı (Vergili)", group: "diger", title: "B sekmesindeki yemek kalemleri", money: (r) => r.extras.mealTaxable },
  { key: "createdBy", label: "Ekleyen", group: "diger", text: (r) => r.timesheet.createdBy ?? "ÇSYS" },
  { key: "updatedBy", label: "Son Değiştiren", group: "diger", text: (r) => r.timesheet.updatedBy ?? "" },
  { key: "bes", label: "BES", group: "kokpit", money: fromSlip((s) => s.besDeduction) },
  { key: "netEarn", label: "Sosyal Yardım", group: "kokpit", money: fromSlip((s) => s.netEarnings) },
  { key: "netDed", label: "Kesintiler", group: "kokpit", money: fromSlip((s) => s.netDeductions) },
  { key: "payable", label: "Ödenecek", group: "kokpit", money: fromSlip((s) => s.payable) },
  { key: "discount", label: "Hazine İndirimi", group: "kokpit", money: fromSlip((s) => s.treasuryDiscount) },
];

function moneyText(raw: string | null | undefined) {
  if (raw === null || raw === undefined || Number(raw) === 0) return "";
  return formatAmount(raw);
}

const STATUS_LABEL = { DRAFT: "Taslak", APPROVED: "Onaylı" } as const;

/* ------------------------------------------------------------------------ */
/* Ekran                                                                      */
/* ------------------------------------------------------------------------ */

/** Personel Puantaj Listesi (DİA PER2000): her kişinin her ayı için bir puantaj fişi */
export function TimesheetsScreen() {
  const router = useRouter();
  const { year, month: sharedMonth, setPeriod } = usePayrollPeriod();
  const [monthFilter, setMonthFilter] = useState<number | "all">("all");
  const [companyId, setCompanyId] = useState("all");
  const [branch, setBranch] = useState("all");
  const [query, setQuery] = useState("");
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
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return (data?.rows ?? []).filter(({ timesheet }) => {
      if (companyId !== "all" && String(timesheet.person.companyId) !== companyId) return false;
      if (branch !== "all" && timesheet.person.branch !== branch) return false;
      if (!q) return true;
      return `${timesheet.person.sicilNo} ${personName(timesheet.person)}`.toLocaleLowerCase("tr-TR").includes(q);
    });
  }, [data, companyId, branch, query]);

  const totals = useMemo(() => {
    const sums: Record<string, number> = {};
    for (const column of COLUMNS) {
      const getter = column.money;
      if (!getter) continue;
      sums[column.key] = rows.reduce((total, row) => total + Math.round(Number(getter(row) ?? 0) * 100), 0) / 100;
    }
    return sums;
  }, [rows]);

  const selectedRows = rows.filter((row) => selected.has(row.timesheet.id));
  const single = selectedRows.length === 1 ? selectedRows[0] : null;
  const closedMonths = new Set((data?.periods ?? []).filter((p) => p.status === "CLOSED").map((p) => p.month));

  function clickRow(id: number) {
    if (multi) {
      setSelected((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    } else {
      setSelected(new Set([id]));
    }
  }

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
    <div className="flex flex-col gap-3">
      <PageHeader title="Personel Puantaj Listesi" description="Her kişinin her ayı için bir puantaj fişi. Satıra çift tıklayınca puantaj kartı açılır.">
        <PayrollTabs />
      </PageHeader>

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
        <FormField label="Ara">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Sicil no, ad soyad" className="w-56 pl-8" />
          </div>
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

      {/* Tablo */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
          <span>
            {rows.length} fiş{selected.size > 0 && ` · ${selected.size} seçili`}
            {multi && " · çoklu seçim açık"}
          </span>
          <span className="hidden gap-3 sm:flex">
            {(Object.keys(GROUPS) as Group[]).filter((g) => GROUPS[g].tone).map((group) => (
              <span key={group} className="flex items-center gap-1">
                <span className={cn("inline-block size-3 rounded-sm border border-border saturate-200", GROUPS[group].tone)} />
                {GROUPS[group].label}
              </span>
            ))}
          </span>
          <button type="button" onClick={() => void load()} className="rounded-md p-1 hover:bg-muted" aria-label="Yenile">
            <RefreshCw className="size-3.5" />
          </button>
        </div>
        <div className="max-h-[calc(100vh-330px)] min-h-72 overflow-auto">
          <table className="w-max min-w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-20 w-9 bg-card px-2 py-2 shadow-[inset_0_-1px_0_var(--border)]">
                  {multi && (
                    <input
                      type="checkbox"
                      aria-label="Tümünü seç"
                      className="size-4 accent-teal-600"
                      checked={rows.length > 0 && rows.every((row) => selected.has(row.timesheet.id))}
                      onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((row) => row.timesheet.id)) : new Set())}
                    />
                  )}
                </th>
                {COLUMNS.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      "sticky top-0 z-10 whitespace-nowrap bg-card px-2.5 py-2 text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]",
                      column.money || column.key === "days" ? "text-right" : column.center ? "text-center" : "text-left",
                    )}
                    title={column.title}
                  >
                    {column.label}
                  </th>
                ))}
                <th className="sticky top-0 z-10 bg-card px-2.5 py-2 text-left text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">Durum</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data === null ? (
                <tr><td colSpan={COLUMNS.length + 2} className="py-10 text-center text-muted-foreground">Yükleniyor…</td></tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length + 2} className="py-12 text-center text-muted-foreground">
                    Puantaj fişi yok. Aşağıdan &quot;Ekle&quot; ile tek kişi, &quot;Diğer → Toplu puantaj hazırla&quot; ile ücret kartı olan herkes için oluşturun.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const id = row.timesheet.id;
                  const isSelected = selected.has(id);
                  return (
                    <tr
                      key={id}
                      onClick={() => clickRow(id)}
                      onDoubleClick={() => open(id)}
                      onKeyDown={(e) => e.key === "Enter" && open(id)}
                      tabIndex={0}
                      aria-selected={isSelected}
                      className={cn(
                        "cursor-default border-b border-border/50 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        isSelected ? "bg-amber-300/40 dark:bg-amber-400/20" : "hover:bg-muted/60",
                      )}
                    >
                      <td className="sticky left-0 z-[1] bg-inherit px-2 py-1.5">
                        {multi && (
                          <input
                            type="checkbox"
                            tabIndex={-1}
                            readOnly
                            checked={isSelected}
                            aria-label={`${personName(row.timesheet.person)} seç`}
                            className="pointer-events-none size-4 accent-teal-600"
                          />
                        )}
                      </td>
                      {COLUMNS.map((column) => (
                        <td
                          key={column.key}
                          className={cn(
                            "px-2.5 py-1.5 whitespace-nowrap",
                            !isSelected && GROUPS[column.group].tone,
                            column.width,
                            column.money || column.key === "days" ? "text-right" : column.center ? "text-center" : "text-left",
                            column.key === "days" && row.timesheet.premiumDays < 30 && "font-semibold text-amber-700 dark:text-amber-300",
                          )}
                        >
                          {column.money ? moneyText(column.money(row)) : column.text?.(row)}
                        </td>
                      ))}
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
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
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="tabular-nums">
                <tr className="font-semibold">
                  <td className="sticky bottom-0 left-0 z-20 bg-card shadow-[inset_0_1px_0_var(--border)]" />
                  {COLUMNS.map((column) => (
                    <td
                      key={column.key}
                      className={cn(
                        "sticky bottom-0 z-10 whitespace-nowrap bg-card px-2.5 py-2 shadow-[inset_0_1px_0_var(--border)]",
                        column.money || column.key === "days" ? "text-right" : "text-left",
                      )}
                    >
                      {column.key === "name"
                        ? `Toplam · ${rows.length} fiş`
                        : column.key === "days"
                          ? rows.reduce((sum, row) => sum + row.timesheet.premiumDays, 0)
                          : column.money
                            ? moneyText(String(totals[column.key]))
                            : ""}
                    </td>
                  ))}
                  <td className="sticky bottom-0 bg-card shadow-[inset_0_1px_0_var(--border)]" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Alt düğmeler: DİA'daki gibi */}
      <div className="sticky bottom-2 z-30 rounded-2xl border border-border bg-card/95 shadow-lg backdrop-blur">
        <div className="flex flex-wrap items-center justify-center gap-2 px-4 py-2.5">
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
            onClick={() => {
              if (!window.confirm(`${selected.size} puantaj fişi, ek ödeme/kesintileri ve bordrolarıyla birlikte silinsin mi?`)) return;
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
              { label: "Listeyi yazdır", onSelect: () => printList(rows, year, month), disabled: rows.length === 0 },
              {
                label: "Ücret pusulası (seçili fiş)",
                disabled: !single?.slip,
                onSelect: () => {
                  if (single?.slip) void fetchSlip(single.slip.id).then(printSlip).catch((err) => setError(errorText(err)));
                },
              },
              { label: "Excel'e aktar", onSelect: () => void downloadExcel(rows, year, month), disabled: rows.length === 0 },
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
        </div>
      </div>

      {adding && (
        <AddPanel
          year={year}
          month={month ?? sharedMonth}
          existing={new Set((data?.rows ?? []).map((row) => `${row.timesheet.month}|${row.timesheet.person.id}`))}
          onClose={() => setAdding(false)}
          onCreated={(id) => router.push(`/bordrolama/puantaj/${id}`)}
        />
      )}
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

/* ------------------------------------------------------------------------ */
/* Yazdır ve Excel                                                             */
/* ------------------------------------------------------------------------ */

function cellText(column: Column, row: PuantajRow): string {
  if (column.money) return moneyText(column.money(row));
  const content = column.key === "name" ? personName(row.timesheet.person) : column.text?.(row);
  return content === null || content === undefined ? "" : String(content);
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function printList(rows: PuantajRow[], year: number, month: number | null) {
  const head = COLUMNS.map((c) => `<th>${escapeHtml(c.label)}</th>`).join("");
  const body = rows
    .map((row) => `<tr>${COLUMNS.map((c) => `<td class="${c.money ? "r" : ""}">${escapeHtml(cellText(c, row))}</td>`).join("")}</tr>`)
    .join("");
  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>Personel Puantaj Listesi</title>
<style>@page{size:A4 landscape;margin:10mm}body{font:9px/1.3 system-ui,Segoe UI,Arial,sans-serif;color:#111}
h1{font-size:13px;margin:0 0 6px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:2px 3px;white-space:nowrap}
th{background:#eef5f6;text-align:left}.r{text-align:right;font-variant-numeric:tabular-nums}</style></head><body>
<h1>Personel Puantaj Listesi · ${month ? `${MONTH_NAMES[month - 1]} ` : ""}${year}</h1>
<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
<script>window.onload=function(){window.print()}</script></body></html>`;
  const win = window.open("", "_blank", "width=1200,height=800");
  if (!win) return;
  win.document.write(html);
  win.document.close();
}

async function downloadExcel(rows: PuantajRow[], year: number, month: number | null) {
  // Kütüphane büyük; yalnızca Excel'e aktar'a basılınca yüklenir
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Puantaj Listesi", { views: [{ state: "frozen", ySplit: 1, xSplit: 3 }] });
  sheet.columns = COLUMNS.map((column) => ({ header: column.label, width: column.key === "name" ? 26 : 14 }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(
      COLUMNS.map((column) => {
        if (column.money) {
          const raw = column.money(row);
          return raw === null ? null : Number(raw);
        }
        if (column.key === "days") return row.timesheet.premiumDays;
        return cellText(column, row);
      }),
    );
  }
  COLUMNS.forEach((column, index) => {
    if (column.money) sheet.getColumn(index + 1).numFmt = "#,##0.00";
  });
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `puantaj-listesi-${year}${month ? `-${String(month).padStart(2, "0")}` : ""}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
