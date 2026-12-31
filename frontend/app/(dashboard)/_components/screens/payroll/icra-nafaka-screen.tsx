"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CheckSquare, Eye, MoreHorizontal, Pencil, Plus, Printer, RefreshCw, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { deleteGarnishments, fetchGarnishments, formatAmount, GARNISHMENT_TYPE_LABELS, type Garnishment } from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { DataGrid, type GridColumn } from "./data-grid";
import { trDate } from "./ek-odeme-screen";
import { downloadGridExcel, printGrid } from "./grid-export";
import { MenuButton } from "./menu-button";
import { errorText, FormField, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

const money = (key: string, label: string, pick: (r: Garnishment) => string, total = true): GridColumn<Garnishment> => ({
  key,
  label,
  align: "right",
  numeric: "money",
  value: (r) => Number(pick(r)),
  render: (r) => (Number(pick(r)) ? formatAmount(pick(r)) : ""),
  ...(total ? { total: "sum" as const, formatTotal: (value: number) => formatAmount(value.toFixed(2)) } : {}),
});

const COLUMNS: GridColumn<Garnishment>[] = [
  { key: "type", label: "Türü", value: (r) => GARNISHMENT_TYPE_LABELS[r.type] },
  { key: "d", label: "D", title: "Durum: A aktif, K kapatıldı", value: (r) => (r.isClosed ? "K" : "A") },
  { key: "fileNo", label: "Dosya No", value: (r) => r.fileNo },
  { key: "sequence", label: "Sıra No", align: "right", numeric: "int", value: (r) => r.sequence },
  { key: "branch", label: "Şube Adı", value: (r) => r.person.branch ?? "MERKEZ" },
  { key: "department", label: "Departman", value: (r) => r.department ?? "" },
  { key: "sicil", label: "Sicil No", value: (r) => r.person.sicilNo },
  { key: "name", label: "Adı Soyadı", value: (r) => `${r.person.firstName} ${r.person.lastName}` },
  money("total", "İcra Tutarı", (r) => r.totalAmount),
  money("monthly", "Aylık Kesinti Tutarı", (r) => r.monthlyAmount, false),
  { key: "date", label: "İşlem Tarihi", value: (r) => r.date, render: (r) => trDate(r.date) },
  { key: "endDate", label: "Bitiş Tarihi", value: (r) => r.endDate, render: (r) => trDate(r.endDate) },
  { key: "office", label: "İcra Müdürlüğü", value: (r) => r.office ?? "" },
  { key: "bank", label: "Banka Adı", value: (r) => r.bankName ?? "" },
  { key: "account", label: "Hesap No", value: (r) => r.accountNo ?? "" },
  { key: "iban", label: "IBAN No", value: (r) => r.iban ?? "" },
  { key: "note", label: "Açıklama", value: (r) => r.note ?? "" },
  money("collected", "Tahsil Edilen Tutar", (r) => r.collected),
  money("paid", "Ödenen Tutar", (r) => r.paid),
  money("remaining", "Kalan Tutar", (r) => r.remaining),
  { key: "creditor", label: "Alacaklı", value: (r) => r.creditor ?? "", hidden: true },
  { key: "ratio", label: "Oran", value: (r) => r.ratio, hidden: true },
  { key: "createdBy", label: "Ekleyen", value: (r) => r.createdBy ?? "", hidden: true },
  { key: "updatedBy", label: "Son Değiştiren", value: (r) => r.updatedBy ?? "", hidden: true },
];

/** Personel İcra/Nafaka Takibi (DİA PER1090) */
export function IcraNafakaScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const [status, setStatus] = useState<"active" | "closed" | "all">("active");
  const [companyId, setCompanyId] = useState("all");
  const [rows, setRows] = useState<Garnishment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [multi, setMulti] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [visibleRows, setVisibleRows] = useState<Garnishment[]>([]);

  const load = useCallback(async () => {
    try {
      setRows(await fetchGarnishments(status));
      setError(null);
    } catch (err) {
      setError(errorText(err, "Dosyalar alınamadı."));
    }
  }, [status]);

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
  const open = (id: number, readOnly = false) => router.push(`/bordrolama/icra-nafaka/${id}${readOnly ? "?incele=1" : ""}`);

  async function remove() {
    if (
      !(await ask({
        title: `${selectedRows.length} dosya ve bordrolardaki kesintileri silinsin mi?`,
        body: "İlgili bordrolar yeniden hesaplanır.",
        confirmLabel: "Sil",
        tone: "danger",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await deleteGarnishments(selectedRows.map((row) => row.id));
      setSelected(new Set());
      setMessage(`${result.deleted} dosya silindi.`);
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
        title="Personel İcra/Nafaka Takibi"
        description="İcra ve nafaka dosyaları bordroda otomatik kesilir: önce nafaka, sonra icra dosyaları sırayla. Satıra çift tıklayınca dosya açılır."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <FormField label="Firma">
          <select className={cn(selectClass, "min-w-44")} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="all">Genel (tümü)</option>
            {companies.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </FormField>
        <div className="ml-auto">
          <FormField label="Aktif-Pasif">
            <select className={cn(selectClass, "min-w-36")} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="active">Aktif</option>
              <option value="closed">Pasif (kapatılan)</option>
              <option value="all">Tümü</option>
            </select>
          </FormField>
        </div>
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
        storageKey="kokpit.payroll.icra-nafaka.columns"
        loading={rows === null}
        onVisibleRowsChange={setVisibleRows}
        totalLabelKey="type"
        rowClassName={(row) => (row.isClosed ? "text-muted-foreground" : undefined)}
        emptyText={<>Dosya yok. Aşağıdan &quot;Ekle&quot; ile icra ya da nafaka dosyası girin.</>}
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
          <MenuButton
            label="Ekle"
            icon={Plus}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            items={[
              { label: "İcra dosyası ekle", onSelect: () => router.push("/bordrolama/icra-nafaka/yeni?tur=ICRA") },
              { label: "Nafaka dosyası ekle", onSelect: () => router.push("/bordrolama/icra-nafaka/yeni?tur=NAFAKA") },
              { label: "Seçili dosyadan kopyala", disabled: !single, onSelect: () => single && router.push(`/bordrolama/icra-nafaka/yeni?kopya=${single.id}`) },
            ]}
          />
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
              { label: "Listeyi yazdır", onSelect: () => printGrid("Personel İcra/Nafaka Takibi", COLUMNS, visibleRows), disabled: visibleRows.length === 0 },
              {
                label: "Excel'e aktar",
                onSelect: () => void downloadGridExcel("icra-nafaka-takibi.xlsx", "İcra Nafaka", COLUMNS, visibleRows, 4),
                disabled: visibleRows.length === 0,
              },
            ]}
          />
          <Button variant="outline" onClick={() => router.push("/bordrolama/icra-nafaka/odeme")}>
            <Banknote aria-hidden />
            Aylık ödeme listesi
          </Button>
          <MenuButton
            label="Diğer"
            icon={MoreHorizontal}
            items={[
              { label: "Kesinti hareketleri (seçili dosya)", disabled: !single, onSelect: () => single && open(single.id, true) },
              { label: "Personel Puantaj Listesi'ne git", onSelect: () => router.push("/bordrolama/puantaj") },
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
