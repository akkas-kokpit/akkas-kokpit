"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckSquare, Eye, MoreHorizontal, Pencil, Plus, Printer, RefreshCw, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import {
  deleteFisler,
  fetchFisler,
  FIS_CATEGORY_LABELS,
  FIS_UNIT_LABELS,
  formatAmount,
  type Fis,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { DataGrid, type GridColumn } from "./data-grid";
import { downloadGridExcel, printGrid } from "./grid-export";
import { FisTypesPanel } from "./fis-types-panel";
import { MenuButton } from "./menu-button";
import { BackLink, errorText, FormField, Notice, PayrollTabs, selectClass, usePayrollPeriod } from "./payroll-shared";

/** "2026-02-08" → "08.02.2026" */
export function trDate(iso: string | null) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

const COLUMNS: GridColumn<Fis>[] = [
  { key: "category", label: "Türü", value: (r) => FIS_CATEGORY_LABELS[r.category] },
  // Sıralama için ISO tarih, gösterimde gg.aa.yyyy
  { key: "date", label: "Tarih", value: (r) => r.date, render: (r) => trDate(r.date) },
  { key: "sicil", label: "Sicil No", value: (r) => r.person.sicilNo },
  { key: "name", label: "Adı Soyadı", value: (r) => `${r.person.firstName} ${r.person.lastName}` },
  { key: "code", label: "İşlem Kodu", value: (r) => r.code ?? "" },
  { key: "codeName", label: "İşlem Açıklaması", value: (r) => r.codeName },
  { key: "note", label: "Açıklama", value: (r) => r.note ?? "" },
  {
    key: "quantity",
    label: "Birim",
    align: "right",
    numeric: "int",
    value: (r) => (r.quantity ? r.quantity : null),
    render: (r) => (r.quantity ? r.quantity.toLocaleString("tr-TR", { maximumFractionDigits: 2 }) : ""),
  },
  { key: "unit", label: "Ödeme Türü", value: (r) => FIS_UNIT_LABELS[r.paymentUnit] },
  {
    key: "amount",
    label: "Tutar",
    align: "right",
    numeric: "money",
    value: (r) => Number(r.amount),
    render: (r) => formatAmount(r.amount),
    total: "sum",
    formatTotal: (value) => formatAmount(value.toFixed(2)),
  },
  { key: "net", label: "Net/Brüt", value: (r) => (r.isNet ? "Net" : "Brüt") },
  { key: "include", label: "Bordroya Aktar", value: (r) => (r.includeInPayroll ? "Evet" : "Hayır") },
  { key: "createdBy", label: "Ekleyen", value: (r) => r.createdBy ?? "" },
  { key: "updatedBy", label: "Son Değiştiren", value: (r) => r.updatedBy ?? "" },
];

/** Ek Ödeme ve Kesinti Fişleri (DİA PER1300) */
export function EkOdemeScreen() {
  const router = useRouter();
  const { year, month, setPeriod } = usePayrollPeriod();
  const [companyId, setCompanyId] = useState("all");
  const [rows, setRows] = useState<Fis[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [multi, setMulti] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [visibleRows, setVisibleRows] = useState<Fis[]>([]);
  const [typesOpen, setTypesOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await fetchFisler(year));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Fişler alınamadı."));
    }
  }, [year]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected(new Set());
    void load();
  }, [load]);

  const companies = useMemo(() => {
    const map = new Map<number, string>();
    for (const row of rows ?? []) if (row.person.companyId) map.set(row.person.companyId, row.person.company ?? "");
    return [...map].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [rows]);

  const filtered = useMemo(
    () => (rows ?? []).filter((row) => companyId === "all" || String(row.person.companyId) === companyId),
    [rows, companyId],
  );
  const selectedRows = filtered.filter((row) => selected.has(row.id));
  const single = selectedRows.length === 1 ? selectedRows[0] : null;

  const open = (id: number, readOnly = false) => router.push(`/bordrolama/ek-odeme/${id}${readOnly ? "?incele=1" : ""}`);

  async function remove() {
    const closed = selectedRows.filter((row) => row.periodStatus === "CLOSED").length;
    if (closed) {
      setError(`${closed} fiş kapalı dönemde; önce dönemi açın.`);
      return;
    }
    if (!window.confirm(`${selectedRows.length} fiş silinsin mi? İlgili bordrolar yeniden hesaplanır.`)) return;
    setBusy(true);
    setError(null);
    try {
      const result = await deleteFisler(selectedRows.map((row) => row.id));
      setSelected(new Set());
      setMessage(`${result.deleted} fiş silindi.`);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        back={<BackLink />} title="Ek Ödeme ve Kesinti Fişleri" description="Ek kazanç, kesinti ve yardım fişleri. Fiş, tarihinin ayındaki bordroya yansır. Satıra çift tıklayınca fiş açılır.">
        <PayrollTabs />
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <FormField label="Firma">
          <select className={cn(selectClass, "min-w-44")} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="all">Genel (tümü)</option>
            {companies.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Dönem">
          <select className={cn(selectClass, "min-w-56")} value={year} onChange={(e) => setPeriod(Number(e.target.value), month)}>
            {[year - 1, year, year + 1].map((item) => (
              <option key={item} value={item}>{item} (01.01.{item} - 31.12.{item})</option>
            ))}
          </select>
        </FormField>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}

      <DataGrid
        columns={COLUMNS}
        rows={filtered}
        rowKey={(row) => row.id}
        selected={selected}
        onSelectedChange={setSelected}
        multiSelect={multi}
        onOpen={(row) => open(row.id)}
        storageKey="kokpit.payroll.ek-odeme.columns"
        loading={rows === null}
        onVisibleRowsChange={setVisibleRows}
        totalLabelKey="category"
        emptyText={<>Fiş yok. Aşağıdan &quot;Ekle&quot; ile ek kazanç, kesinti ya da yardım fişi girin.</>}
        toolbar={
          <button type="button" onClick={() => void load()} className="rounded-md p-0.5 hover:bg-muted" aria-label="Yenile">
            <RefreshCw className="size-3.5" />
          </button>
        }
      />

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
          <Button onClick={() => router.push("/bordrolama/ek-odeme/yeni")} disabled={busy}>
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
          <Button variant="destructive" disabled={selected.size === 0 || busy} onClick={() => void remove()}>
            <Trash2 aria-hidden />
            Sil
          </Button>
          <MenuButton
            label="Yazdır"
            icon={Printer}
            items={[
              {
                label: "Listeyi yazdır",
                onSelect: () => printGrid(`Ek Ödeme ve Kesinti Fişleri · ${year}`, COLUMNS, visibleRows),
                disabled: visibleRows.length === 0,
              },
              {
                label: "Excel'e aktar",
                onSelect: () => void downloadGridExcel(`ek-odeme-kesinti-${year}.xlsx`, "Ek Ödeme ve Kesinti", COLUMNS, visibleRows, 4),
                disabled: visibleRows.length === 0,
              },
            ]}
          />
          <MenuButton
            label="Diğer"
            icon={MoreHorizontal}
            items={[
              { label: "Kazanç / kesinti / yardım türleri (işlem kodları)", onSelect: () => setTypesOpen(true) },
              { label: "Kopyala (seçili fişten yeni fiş)", disabled: !single, onSelect: () => single && router.push(`/bordrolama/ek-odeme/yeni?kopya=${single.id}`) },
              { label: "Personel Puantaj Listesi'ne git", onSelect: () => router.push("/bordrolama/puantaj") },
            ]}
          />
          <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
            <X aria-hidden />
            Vazgeç
          </Button>
        </div>
      </div>

      {typesOpen && <FisTypesPanel onClose={() => setTypesOpen(false)} />}
    </div>
  );
}
