"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckSquare, Eye, Pencil, Plus, Printer, RefreshCw, Trash2, X } from "lucide-react";

import { ConfirmDialog } from "../../confirm-dialog";
import { Button } from "@/components/ui/button";
import { deleteSeverances, fetchSeverances, fetchSeveranceSlip, formatAmount, MUHSGK_PERIODS, type Severance } from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { DataGrid, type GridColumn } from "./data-grid";
import { trDate } from "./ek-odeme-screen";
import { downloadGridExcel, printGrid } from "./grid-export";
import { openPrintWindow, printSeveranceSlip } from "./kidem-ihbar-print";
import { MenuButton } from "./menu-button";
import { errorText, FormField, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";

const money = (key: string, label: string, pick: (r: Severance) => string, total = true): GridColumn<Severance> => ({
  key,
  label,
  align: "right",
  numeric: "money",
  value: (r) => Number(pick(r)),
  render: (r) => (Number(pick(r)) ? formatAmount(pick(r)) : ""),
  ...(total ? { total: "sum" as const, formatTotal: (value: number) => formatAmount(value.toFixed(2)) } : {}),
});

/** DİA PER1030 sütunları (aynı sıra) */
const COLUMNS: GridColumn<Severance>[] = [
  { key: "severance", label: "Kıdem", value: (r) => (r.includeSeverance ? "Evet" : "Hayır") },
  { key: "notice", label: "İhbar", value: (r) => (r.includeNotice ? "Evet" : "Hayır") },
  { key: "sicil", label: "Sicil No", value: (r) => r.person.sicilNo },
  { key: "name", label: "Adı Soyadı", value: (r) => `${r.person.firstName} ${r.person.lastName}` },
  { key: "workplace", label: "Şube", value: (r) => r.workplace ?? "", hidden: true },
  { key: "start", label: "İşe Başlama", value: (r) => r.startDate, render: (r) => trDate(r.startDate) },
  { key: "end", label: "İşten Ayrılma", value: (r) => r.endDate, render: (r) => trDate(r.endDate) },
  { key: "ledger", label: "Cari Fiş Tarih", value: (r) => r.ledgerDate ?? "", render: (r) => trDate(r.ledgerDate) },
  { key: "accounting", label: "Muhasebeleştirme", value: (r) => r.accountingDate ?? "", render: (r) => trDate(r.accountingDate) },
  { key: "muhsgk", label: "MUHSGK Beyan Dönemi", value: (r) => (r.includeInMuhsgk ? MUHSGK_PERIODS[r.muhsgkPeriod] : "Dahil değil") },
  money("gross", "Maaş", (r) => r.localGross, false),
  money("other", "Diğer Ödemeler", (r) => r.otherPayments, false),
  money("total", "Net İhbar+Kıdem", (r) => r.totalNet),
  money("noticeGross", "İhbar Matrahı", (r) => r.noticeGross),
  money("noticeTax", "İhbar gel.ver.", (r) => r.noticeIncomeTax),
  money("noticeStamp", "İhbar dam.ver.", (r) => r.noticeStampTax),
  money("noticeNet", "Net İhbar", (r) => r.noticeNet),
  money("severanceBase", "Kıdem Hesaplanacak Ücret", (r) => r.severanceBase, false),
  money("severanceGross", "Kıdem Tutarı", (r) => r.severanceGross),
  money("severanceStamp", "Kıdem dam.ver.", (r) => r.severanceStampTax),
  money("severanceNet", "Net Kıdem", (r) => r.severanceNet),
  { key: "createdBy", label: "Ekleyen", value: (r) => r.createdBy ?? "" },
  { key: "updatedBy", label: "Son Değiştiren", value: (r) => r.updatedBy ?? "" },
];

/** Kıdem, İhbar Tazminatı Fişleri (DİA PER1030) */
export function KidemIhbarScreen() {
  const router = useRouter();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [companyId, setCompanyId] = useState("all");
  const [rows, setRows] = useState<Severance[] | null>(null);
  const [companies, setCompanies] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Silme onayı (tarayıcının kendi penceresi yerine Kokpit penceresi) */
  const [askDelete, setAskDelete] = useState(false);
  const [multi, setMulti] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [visibleRows, setVisibleRows] = useState<Severance[]>([]);

  const load = useCallback(async () => {
    try {
      const result = await fetchSeverances(year, companyId);
      setRows(result.rows);
      setCompanies(result.companies);
      setError(null);
    } catch (err) {
      setRows([]);
      setError(errorText(err, "Fişler alınamadı."));
    }
  }, [year, companyId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected(new Set());
    void load();
  }, [load]);

  const years = useMemo(() => {
    const now = new Date().getFullYear();
    return [now + 1, now, now - 1, now - 2, now - 3];
  }, []);
  const selectedRows = (rows ?? []).filter((row) => selected.has(row.id));
  const single = selectedRows.length === 1 ? selectedRows[0] : null;
  const open = (id: number, readOnly = false) => router.push(`/bordrolama/kidem-ihbar/${id}${readOnly ? "?incele=1" : ""}`);

  async function remove() {
    setAskDelete(false);
    setBusy(true);
    setError(null);
    try {
      const result = await deleteSeverances(selectedRows.map((row) => row.id));
      setSelected(new Set());
      setMessage(`${result.deleted} fiş silindi.`);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function printSlip() {
    if (!single) return;
    const win = openPrintWindow();
    try {
      const slip = await fetchSeveranceSlip(single.id);
      if (!printSeveranceSlip(slip, win)) setError("Yazdırma penceresi açılamadı; tarayıcının açılır pencere engelini kaldırın.");
    } catch (err) {
      win?.close();
      setError(errorText(err));
    }
  }

  return (
    <div className="flex min-h-full flex-1 flex-col gap-3">
      <PayrollHeader
        title="Kıdem, İhbar Tazminatı Fişleri"
        description="İşten ayrılanların kıdem ve ihbar tazminatı. Ekle ile Kıdem-İhbar Hesapla açılır; satıra çift tıklayınca fiş açılır."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <FormField label="Firma">
          <select className={cn(selectClass, "min-w-44")} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="all">GENEL (tümü)</option>
            <option value="0">Firmasız</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Dönem">
          <select className={cn(selectClass, "min-w-48")} value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>{`01.01.${y} - 31.12.${y}`}</option>
            ))}
          </select>
        </FormField>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}

      <DataGrid
        columns={COLUMNS}
        rows={rows ?? []}
        rowKey={(row) => row.id}
        selected={selected}
        onSelectedChange={setSelected}
        multiSelect={multi}
        onOpen={(row) => open(row.id)}
        storageKey="kokpit.payroll.kidem-ihbar.columns"
        loading={rows === null}
        onVisibleRowsChange={setVisibleRows}
        totalLabelKey="name"
        emptyText={<>Bu dönemde kıdem/ihbar fişi yok. Aşağıdan &quot;Ekle&quot; ile hesaplayın.</>}
        toolbar={
          <button type="button" onClick={() => void load()} className="rounded-md p-0.5 hover:bg-muted" aria-label="Yenile">
            <RefreshCw className="size-3.5" />
          </button>
        }
      />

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
        <Button className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => router.push("/bordrolama/kidem-ihbar/yeni")}>
          <Plus aria-hidden />
          Ekle
        </Button>
        <Button variant="outline" disabled={!single} onClick={() => single && open(single.id)}>
          <Pencil aria-hidden />
          Değiştir
        </Button>
        <Button variant="outline" disabled={!single} onClick={() => single && open(single.id, true)}>
          <Eye aria-hidden />
          İncele
        </Button>
        <Button variant="destructive" disabled={selected.size === 0 || busy} onClick={() => setAskDelete(true)}>
          <Trash2 aria-hidden />
          Sil
        </Button>
        <MenuButton
          label="Yazdır"
          icon={Printer}
          items={[
            { label: "Kıdem-İhbar Tazminatı Bordrosu (seçili fiş)", disabled: !single, onSelect: () => void printSlip() },
            { label: "Listeyi yazdır", onSelect: () => printGrid(`Kıdem, İhbar Tazminatı Fişleri · ${year}`, COLUMNS, visibleRows), disabled: visibleRows.length === 0 },
            {
              label: "Excel'e aktar",
              onSelect: () => void downloadGridExcel(`kidem-ihbar-fisleri-${year}.xlsx`, "Kıdem İhbar", COLUMNS, visibleRows, 4),
              disabled: visibleRows.length === 0,
            },
          ]}
        />
        <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
      <ConfirmDialog
        open={askDelete}
        title={`${selectedRows.length} kıdem/ihbar fişi silinsin mi?`}
        confirmLabel="Sil"
        busyLabel="Siliniyor…"
        isBusy={busy}
        onCancel={() => setAskDelete(false)}
        onConfirm={() => void remove()}
      >
        <p>
          {selectedRows.map((row) => `${row.person.firstName} ${row.person.lastName}`).join(", ")} için kaydedilmiş fiş silinir. Bu işlem geri alınamaz.
        </p>
      </ConfirmDialog>
    </div>
  );
}
