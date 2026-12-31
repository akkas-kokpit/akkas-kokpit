"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Eye, Pencil, Plus, Printer, RefreshCw, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { deleteParameterSets, fetchParameterSets, type ParameterListData, type ParameterSet } from "@/lib/payroll";
import { cn } from "@/lib/utils";

import { DataGrid, type GridColumn } from "./data-grid";
import { downloadGridExcel, printGrid } from "./grid-export";
import { MenuButton } from "./menu-button";
import { errorText, FormField, Notice, PayrollActionBar, PayrollHeader, selectClass } from "./payroll-shared";
import { useConfirm } from "../../use-confirm";

const dateTime = (iso: string) => new Date(iso).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

/** DİA PER3000 sütunları; Yıl Kokpit'e özel (DİA'da çalışma dönemi seçilir) */
const COLUMNS: GridColumn<ParameterSet>[] = [
  { key: "year", label: "Yıl", align: "center", value: (r) => r.year },
  { key: "description", label: "Açıklama", value: (r) => r.description },
  { key: "company", label: "Firma", value: (r) => r.company ?? "GENEL" },
  { key: "workplace", label: "Şube", value: (r) => r.workplace ?? "Tümü" },
  { key: "department", label: "Departman", value: (r) => r.department ?? "" },
  { key: "status", label: "Durum", value: (r) => (r.isActive ? "Aktif" : "Pasif") },
  { key: "createdBy", label: "Ekleyen", value: (r) => r.createdBy ?? "" },
  { key: "updatedBy", label: "Son Değiştiren", value: (r) => r.updatedBy ?? "" },
  { key: "updatedAt", label: "Son Değişiklik", value: (r) => r.updatedAt, render: (r) => dateTime(r.updatedAt), hidden: true },
];

/** Personel Parametre Listesi (DİA PER3000) */
export function ParametrelerScreen() {
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  const [companyId, setCompanyId] = useState("all");
  const [status, setStatus] = useState<"active" | "passive" | "all">("active");
  const [data, setData] = useState<ParameterListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [visibleRows, setVisibleRows] = useState<ParameterSet[]>([]);

  const load = useCallback(async () => {
    try {
      setData(await fetchParameterSets({ companyId, status }));
      setError(null);
    } catch (err) {
      setData({ rows: [], companies: [], workplaces: [], departments: [] });
      setError(errorText(err, "Parametreler alınamadı."));
    }
  }, [companyId, status]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected(new Set());
    void load();
  }, [load]);

  const rows = data?.rows ?? [];
  const selectedRows = rows.filter((row) => selected.has(row.id));
  const single = selectedRows.length === 1 ? selectedRows[0] : null;
  const open = (id: number, readOnly = false) => router.push(`/bordrolama/parametreler/${id}${readOnly ? "?incele=1" : ""}`);

  async function remove() {
    if (
      !(await ask({
        title: `${selectedRows.length} parametre tanımı silinsin mi?`,
        body: "Bu tanımla hesaplanan kişiler bir sonraki hesapta GENEL tanıma (ya da üst kapsama) düşer.",
        confirmLabel: "Sil",
        tone: "danger",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await deleteParameterSets(selectedRows.map((row) => row.id));
      setSelected(new Set());
      setMessage(`${result.deleted} tanım silindi.`);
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
        title="Personel Parametre Listesi"
        description="Bordro hesabının yasal rakamları (asgari ücret, SGK tavanı, prim oranları, vergi dilimleri, kıdem tavanı, ihbar süreleri). Firma, şube ve departmana göre yıl yıl tanımlanır."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <FormField label="Firma">
          <select className={cn(selectClass, "min-w-44")} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="all">Tümü</option>
            <option value="0">GENEL</option>
            {(data?.companies ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </FormField>
        <p className="max-w-2xl text-xs text-muted-foreground">
          Hesap, kişiye uyan en özel aktif tanımla yapılır: firma + şube + departman, firma + şube, firma, en son GENEL. Bir yıl için hiç tanım yoksa o yılın bordrosu hesaplanmaz.
        </p>
        <div className="ml-auto">
          <FormField label="Aktif-Pasif">
            <select className={cn(selectClass, "min-w-32")} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="active">Aktif</option>
              <option value="passive">Pasif</option>
              <option value="all">Tümü</option>
            </select>
          </FormField>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}

      <DataGrid
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.id}
        selected={selected}
        onSelectedChange={setSelected}
        onOpen={(row) => open(row.id)}
        storageKey="kokpit.payroll.parametreler.columns"
        loading={data === null}
        onVisibleRowsChange={setVisibleRows}
        totalLabelKey="description"
        rowClassName={(row) => (row.isActive ? undefined : "text-muted-foreground")}
        emptyText={<>Parametre tanımı yok. Aşağıdan &quot;Ekle&quot; ile girin.</>}
        toolbar={
          <button type="button" onClick={() => void load()} className="rounded-md p-0.5 hover:bg-muted" aria-label="Yenile">
            <RefreshCw className="size-3.5" />
          </button>
        }
      />

      <PayrollActionBar>
        <MenuButton
          label="Ekle"
          icon={Plus}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
          items={[
            { label: "Yeni tanım", onSelect: () => router.push("/bordrolama/parametreler/yeni") },
            {
              label: "Seçili tanımdan kopyala (sonraki yıl)",
              disabled: !single,
              onSelect: () => single && router.push(`/bordrolama/parametreler/yeni?kopya=${single.id}&yil=${single.year + 1}`),
            },
            { label: "Seçili tanımdan kopyala (aynı yıl)", disabled: !single, onSelect: () => single && router.push(`/bordrolama/parametreler/yeni?kopya=${single.id}`) },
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
            { label: "Listeyi yazdır", onSelect: () => printGrid("Personel Parametre Listesi", COLUMNS, visibleRows), disabled: visibleRows.length === 0 },
            {
              label: "Excel'e aktar",
              onSelect: () => void downloadGridExcel("personel-parametreleri.xlsx", "Parametreler", COLUMNS, visibleRows, 2),
              disabled: visibleRows.length === 0,
            },
          ]}
        />
        <Button variant="outline" disabled={!single} onClick={() => single && router.push(`/bordrolama/parametreler/yeni?kopya=${single.id}&yil=${single.year + 1}`)}>
          <Copy aria-hidden />
          Sonraki Yıla Kopyala
        </Button>
        <Button variant="ghost" onClick={() => router.push("/bordrolama")}>
          <X aria-hidden />
          Vazgeç
        </Button>
      </PayrollActionBar>
      {confirmDialog}
    </div>
  );
}
