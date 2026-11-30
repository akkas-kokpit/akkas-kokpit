"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  CircleCheck,
  History,
  FileSpreadsheet,
  RotateCcw,
  TriangleAlert,
  Upload,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  applyCustomerImport,
  fetchCustomerImport,
  fetchCustomerImports,
  previewCustomerImport,
  type CustomerImportDetail,
  type CustomerImportPreview,
  type CustomerImportResult,
  type CustomerImportSummary,
} from "@/lib/customer-import";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "../confirm-dialog";
import { ErrorNote } from "./offers/offer-ui";

/**
 * Cari Aktarımı: muhasebeden gelen cari listesi (Excel) yüklenir.
 * 1) Dosya seçilir, backend ne olacağını hesaplar (veritabanına yazmaz)
 * 2) Önizleme kontrol edilir, "Yükle" ile yazılır
 * Firma = Ünvan; "Firma Adı" sütunu birimdir (AKER, OSGB, PATENT…).
 * Hiçbir firma silinmez ya da pasife alınmaz.
 * Altta geçmiş: kim, ne zaman, hangi dosyayı yükledi; tıklayınca eklenen ve
 * güncellenen firmalar.
 */

const COLUMNS = [
  "Firma Adı",
  "Ünvan",
  "İlçe",
  "Şehir",
  "Vergi Numarası",
  "TC Kimlik No",
  "Vergi Dairesi",
  "Adres 1",
  "Adres 2",
];

type Tab = "new" | "updated" | "review" | "merges" | "unchanged" | "skipped";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

const rowsText = (rows: number[]) =>
  rows.length > 4 ? `${rows.slice(0, 4).join(", ")} +${rows.length - 4}` : rows.join(", ");

export function CustomerImportScreen() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CustomerImportPreview | null>(null);
  const [result, setResult] = useState<CustomerImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [tab, setTab] = useState<Tab>("new");
  const [history, setHistory] = useState<CustomerImportSummary[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadHistory = useCallback(() => {
    fetchCustomerImports()
      .then((list) => {
        setHistory(list);
        setHistoryError(null);
      })
      .catch((err) => setHistoryError(errorText(err, "Geçmiş yüklenemedi.")));
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  function reset() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    setTab("new");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function check(selected: File) {
    setFile(selected);
    setPreview(null);
    setResult(null);
    setError(null);
    setBusy("preview");
    try {
      const data = await previewCustomerImport(selected);
      setPreview(data);
      setTab(data.counts.review ? "review" : data.counts.newFirms ? "new" : "updated");
    } catch (err) {
      setError(errorText(err, "Dosya kontrol edilemedi."));
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    if (!file) return;
    setBusy("apply");
    setError(null);
    try {
      const data = await applyCustomerImport(file);
      setResult(data.result);
      setPreview(null);
      loadHistory();
    } catch (err) {
      setError(errorText(err, "Aktarım yapılamadı."));
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  const c = preview?.counts;
  const nothingToDo = !!c && c.newFirms === 0 && c.updatedFirms === 0 && c.userMerges === 0;
  const last = history?.[0];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Cari Aktarımı</h1>
        <p className="text-sm text-muted-foreground">
          Muhasebeden gelen yeni cari listesini yükleyin. Önce ne olacağı gösterilir, onaylayınca kaydedilir.
          Mevcut firmalar silinmez ve pasife alınmaz.
        </p>
        {last && (
          <p className="mt-1 text-xs text-muted-foreground">
            Son yükleme: <span className="font-medium text-foreground">{formatDateTime(last.createdAt)}</span> ·{" "}
            {last.fileName} · {last.createdBy ?? "Terminal"} · {last.created} yeni, {last.updated} güncellenen
          </p>
        )}
      </header>

      {error && <ErrorNote>{error}</ErrorNote>}

      {/* 1. Dosya */}
      {!result && (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <FileSpreadsheet className="size-5" aria-hidden />
              </span>
              <div className="flex flex-col">
                <span className="text-sm font-semibold">{file ? file.name : "Excel dosyası seçin (.xlsx)"}</span>
                <span className="text-xs text-muted-foreground">
                  {busy === "preview"
                    ? "Kontrol ediliyor…"
                    : preview
                      ? `${preview.sheetName} sayfası · ${preview.counts.excelRows} satır`
                      : "En fazla 20 MB"}
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              {file && (
                <Button variant="outline" className="h-10 px-4" onClick={reset} disabled={!!busy}>
                  <RotateCcw aria-hidden />
                  Vazgeç
                </Button>
              )}
              <Button
                variant={file ? "outline" : "default"}
                className="h-10 px-4 font-semibold"
                onClick={() => inputRef.current?.click()}
                disabled={!!busy}
              >
                <Upload aria-hidden />
                {file ? "Başka dosya" : "Dosya seç"}
              </Button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(event) => {
                const selected = event.target.files?.[0];
                if (selected) void check(selected);
              }}
            />
          </div>
          {!preview && (
            <p className="text-xs text-muted-foreground">
              İlk satırda şu başlıklar olmalı: {COLUMNS.join(", ")}. &quot;Firma Adı&quot; sütunu carinin
              birimidir (AKER, OSGB, PATENT…); firma &quot;Ünvan&quot; sütunundan okunur. Aynı firma birden
              fazla birimdeyse tek firma olur, birimleri birlikte tutulur.
            </p>
          )}
        </section>
      )}

      {/* 2. Önizleme */}
      {preview && c && (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Yeni firma" value={c.newFirms} onClick={() => setTab("new")} active={tab === "new"} />
            <Stat
              label="Güncellenecek"
              hint={c.addedUnits ? `${c.addedUnits} firmaya yeni birim` : undefined}
              value={c.updatedFirms}
              onClick={() => setTab("updated")}
              active={tab === "updated"}
            />
            <Stat
              label="Kontrol edilmeli"
              value={c.review}
              tone={c.review ? "warn" : undefined}
              onClick={() => setTab("review")}
              active={tab === "review"}
            />
            <Stat
              label="Formdan eklenen, birleşecek"
              value={c.userMerges}
              onClick={() => setTab("merges")}
              active={tab === "merges"}
            />
            <Stat
              label="Zaten kayıtlı"
              value={c.unchanged}
              onClick={() => setTab("unchanged")}
              active={tab === "unchanged"}
            />
            <Stat
              label="Atlanan satır"
              hint="Ünvanı boş"
              value={c.skippedNoTitle}
              onClick={() => setTab("skipped")}
              active={tab === "skipped"}
            />
          </section>

          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <h2 className="text-base font-semibold">Birimler</h2>
            <div className="flex flex-wrap gap-2">
              {preview.units.map((unit) => (
                <span
                  key={unit.name}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs",
                    unit.isNew ? "border-amber-300 bg-amber-50 text-amber-900" : "border-border bg-muted/40",
                  )}
                >
                  <span className="font-semibold">{unit.name}</span>
                  <span className="text-muted-foreground">{unit.rowCount} satır</span>
                  {unit.isNew && <span className="font-semibold">· ilk kez</span>}
                </span>
              ))}
            </div>
            {preview.units.some((u) => u.isNew) && (
              <p className="text-xs text-muted-foreground">
                &quot;İlk kez&quot; işaretli birim adı sistemde daha önce yok. Yeni bir birimse sorun yok; yazım
                hatasıysa (ör. &quot;O.S.G.B&quot;) Excel&apos;de düzeltip tekrar yükleyin.
              </p>
            )}
            {c.inFileMergedRows > 0 && (
              <p className="text-xs text-muted-foreground">
                Dosyada aynı firmanın farklı birimlerdeki {c.inFileMergedRows} satırı tek firmada birleştirildi.
              </p>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
            <PreviewList preview={preview} tab={tab} />
          </section>

          <section className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 shadow-sm sm:px-6">
            <p className="text-sm text-muted-foreground">
              {nothingToDo
                ? "Bu dosyadaki firmaların hepsi zaten kayıtlı; yüklenecek bir şey yok."
                : `${c.newFirms} yeni firma eklenecek, ${c.updatedFirms} firma güncellenecek.`}
            </p>
            <Button
              className="h-10 px-5 font-semibold"
              disabled={nothingToDo || !!busy}
              onClick={() => setConfirming(true)}
            >
              <Upload aria-hidden />
              Yükle
            </Button>
          </section>
        </>
      )}

      {/* 3. Sonuç */}
      {result && (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CircleCheck className="size-5" aria-hidden />
            </span>
            <div className="flex flex-col">
              <h2 className="text-base font-semibold">Aktarım tamamlandı</h2>
              <span className="text-xs text-muted-foreground">{file?.name}</span>
            </div>
          </div>
          <ul className="grid gap-1 text-sm">
            <li>Yeni eklenen firma: <b>{result.created}</b></li>
            <li>
              Güncellenen firma: <b>{result.updated}</b>
              {result.addedUnits > 0 && ` (${result.addedUnits} firmaya yeni birim eklendi)`}
              {result.reactivated > 0 && `, ${result.reactivated} pasif firma yeniden aktif`}
            </li>
            <li>Zaten kayıtlı, değişmeyen: <b>{result.unchanged}</b></li>
            <li>Cari kaydına birleştirilen formdan eklenmiş firma: <b>{result.mergedUserFirms}</b></li>
          </ul>
          <div>
            <Button variant="outline" className="h-10 px-4" onClick={reset}>
              <Upload aria-hidden />
              Yeni dosya yükle
            </Button>
          </div>
        </section>
      )}

      {!preview && (
        <HistorySection history={history} error={historyError} />
      )}

      <ConfirmDialog
        open={confirming}
        tone="default"
        title="Cari listesi yüklensin mi?"
        confirmLabel="Yükle"
        busyLabel="Yükleniyor…"
        isBusy={busy === "apply"}
        onConfirm={() => void apply()}
        onCancel={() => setConfirming(false)}
      >
        {c && (
          <>
            {c.newFirms} yeni firma eklenecek, {c.updatedFirms} firma güncellenecek
            {c.userMerges > 0 && `, formdan eklenmiş ${c.userMerges} firma cari kaydına birleşecek`}.
            {c.review > 0 && ` Kontrol edilmesi gereken ${c.review} kayıt var.`}
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  hint?: string;
  tone?: "warn";
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start gap-0.5 rounded-2xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/50",
        active ? "border-primary ring-1 ring-primary" : "border-border",
        tone === "warn" && "border-amber-300 bg-amber-50 hover:bg-amber-100/70",
      )}
    >
      <span className="text-2xl font-semibold tabular-nums">{value.toLocaleString("tr-TR")}</span>
      <span className="text-xs font-medium">{label}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </button>
  );
}

function UnitChips({ units, added }: { units: string[]; added?: boolean }) {
  return (
    <span className="flex flex-wrap gap-1">
      {units.map((unit) => (
        <span
          key={unit}
          className={cn(
            "rounded-md px-1.5 py-0.5 text-xs font-medium",
            added ? "bg-emerald-100 text-emerald-800" : "bg-muted text-foreground",
          )}
        >
          {added && "+ "}
          {unit}
        </span>
      ))}
    </span>
  );
}

function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
  if (children.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {head.map((h) => (
              <th key={h} className="px-2 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-2 [&_td]:py-2 [&_td]:align-top">
          {children}
        </tbody>
      </table>
    </div>
  );
}

const TAB_TITLES: Record<Tab, string> = {
  new: "Yeni eklenecek firmalar",
  updated: "Güncellenecek mevcut firmalar",
  review: "Kontrol edilmeli",
  merges: "Formdan eklenmiş, cari kaydına birleşecek firmalar",
  unchanged: "Zaten kayıtlı, değişiklik yok",
  skipped: "Ünvanı boş olduğu için atlanan satırlar",
};

function PreviewList({ preview, tab }: { preview: CustomerImportPreview; tab: Tab }) {
  const total = {
    new: preview.counts.newFirms,
    updated: preview.counts.updatedFirms,
    review: preview.counts.review,
    merges: preview.counts.userMerges,
    unchanged: preview.counts.unchanged,
    skipped: preview.counts.skippedNoTitle,
  }[tab];

  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{TAB_TITLES[tab]}</h2>
        {total > preview.listLimit && (
          <span className="text-xs text-muted-foreground">
            İlk {preview.listLimit} kayıt gösteriliyor (toplam {total.toLocaleString("tr-TR")})
          </span>
        )}
      </div>

      {tab === "new" && (
        <Table head={["Excel satırı", "Ünvan", "Birimler", "Vergi no", "İlçe / Şehir"]} empty="Yeni firma yok.">
          {preview.newFirms.map((f) => (
            <tr key={f.rows.join("-")}>
              <td className="tabular-nums text-muted-foreground">{rowsText(f.rows)}</td>
              <td>
                {f.title}
                {f.review && <WarnMark />}
              </td>
              <td>
                <UnitChips units={f.units} />
              </td>
              <td className="tabular-nums">{f.taxNumber ?? "—"}</td>
              <td>{[f.district, f.city].filter(Boolean).join(" / ") || "—"}</td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "updated" && (
        <Table head={["Excel satırı", "Kayıtlı firma", "Birimler", "Doldurulacak", "Eşleşme"]} empty="Güncellenecek firma yok.">
          {preview.updatedFirms.map((f) => (
            <tr key={f.firmId}>
              <td className="tabular-nums text-muted-foreground">{rowsText(f.rows)}</td>
              <td>
                {f.name}
                {f.excelTitle !== f.name && (
                  <span className="block text-xs text-muted-foreground">Excel&apos;de: {f.excelTitle}</span>
                )}
                {f.review && <WarnMark />}
              </td>
              <td>
                <span className="flex flex-wrap gap-1">
                  <UnitChips units={f.currentUnits} />
                  <UnitChips units={f.addedUnits} added />
                </span>
              </td>
              <td className="text-xs">
                {[...f.filledFields, ...(f.reactivated ? ["Yeniden aktif"] : [])].join(", ") || "—"}
              </td>
              <td className="text-xs text-muted-foreground">{f.reason}</td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "review" && (
        <Table head={["Excel satırı", "Ünvan", "Ne olacak"]} empty="Kontrol edilmesi gereken kayıt yok.">
          {preview.review.map((r) => (
            <tr key={r.rows.join("-") + r.title}>
              <td className="tabular-nums text-muted-foreground">{rowsText(r.rows)}</td>
              <td>{r.title}</td>
              <td className="text-xs">{r.note}</td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "merges" && (
        <Table head={["Formdan eklenen firma", "Ekleyen", "Birleşeceği cari firma"]} empty="Birleşecek firma yok.">
          {preview.userMerges.map((m) => (
            <tr key={m.userFirmId}>
              <td>{m.userFirmName}</td>
              <td className="text-muted-foreground">{m.createdBy ?? "—"}</td>
              <td>
                {m.intoName}
                {m.intoIsNew && <span className="ml-1.5 text-xs text-emerald-700">(bu dosyadan)</span>}
              </td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "unchanged" && (
        <Table head={["Excel satırı", "Kayıtlı firma", "Birimler"]} empty="Zaten kayıtlı firma yok.">
          {preview.unchangedFirms.map((f) => (
            <tr key={f.firmId}>
              <td className="tabular-nums text-muted-foreground">{rowsText(f.rows)}</td>
              <td>{f.name}</td>
              <td>
                <UnitChips units={f.units} />
              </td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "skipped" &&
        (preview.skippedRows.length ? (
          <p className="text-sm">
            Excel satırları: <span className="tabular-nums">{preview.skippedRows.join(", ")}</span>
          </p>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">Atlanan satır yok.</p>
        ))}
    </>
  );
}

function WarnMark() {
  return (
    <span className="ml-1.5 inline-flex items-center gap-1 text-xs font-medium text-amber-700">
      <TriangleAlert className="size-3.5" aria-hidden />
      kontrol
    </span>
  );
}

/* ---------- Geçmiş ---------- */

function HistorySection({
  history,
  error,
}: {
  history: CustomerImportSummary[] | null;
  error: string | null;
}) {
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <History className="size-4" aria-hidden />
        Yükleme geçmişi
      </h2>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!history ? (
        !error && <p className="py-6 text-center text-sm text-muted-foreground">Yükleniyor…</p>
      ) : history.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Henüz yükleme yapılmadı.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border">
          {history.map((item) => {
            const open = openId === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : item.id)}
                  aria-expanded={open}
                  className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left text-sm hover:bg-muted/40"
                >
                  <span className="w-32 shrink-0 tabular-nums text-muted-foreground">{formatDateTime(item.createdAt)}</span>
                  <span className="min-w-40 flex-1 font-medium">{item.fileName}</span>
                  <span className="text-muted-foreground">{item.createdBy ?? "Terminal"}</span>
                  <span className="flex gap-3 tabular-nums">
                    <span><b>{item.created}</b> yeni</span>
                    <span><b>{item.updated}</b> güncellenen</span>
                    {item.mergedUserFirms > 0 && <span><b>{item.mergedUserFirms}</b> birleşen</span>}
                  </span>
                  <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
                </button>
                {open && <HistoryDetail id={item.id} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function HistoryDetail({ id }: { id: number }) {
  const [detail, setDetail] = useState<CustomerImportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchCustomerImport(id)
      .then(setDetail)
      .catch((err) => setError(errorText(err, "Ayrıntı yüklenemedi.")));
  }, [id]);

  if (error) return <div className="px-4 pb-4"><ErrorNote>{error}</ErrorNote></div>;
  if (!detail) return <p className="px-4 pb-4 text-sm text-muted-foreground">Yükleniyor…</p>;

  const { created, updated, userMerges } = detail.details;
  return (
    <div className="flex flex-col gap-4 bg-muted/20 px-4 py-4">
      <p className="text-xs text-muted-foreground">
        {detail.sheetName && `${detail.sheetName} sayfası · `}
        {detail.excelRows} satır · {detail.unchanged} firma zaten kayıtlıydı
        {detail.reactivated > 0 && ` · ${detail.reactivated} pasif firma yeniden aktif oldu`}
      </p>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Eklenen firmalar ({created.length})</h3>
        {created.length === 0 ? (
          <p className="text-sm text-muted-foreground">Yok.</p>
        ) : (
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {created.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-2">
                <span>{f.name}</span>
                <UnitChips units={f.units} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Güncellenen firmalar ({updated.length})</h3>
        {updated.length === 0 ? (
          <p className="text-sm text-muted-foreground">Yok.</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {updated.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-2">
                <span>{f.name}</span>
                <UnitChips units={f.addedUnits} added />
                {(f.filledFields.length > 0 || f.reactivated) && (
                  <span className="text-xs text-muted-foreground">
                    {[...f.filledFields.map((x) => `${x} dolduruldu`), ...(f.reactivated ? ["yeniden aktif"] : [])].join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {userMerges.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Cari kaydına birleşen formdan eklenmiş firmalar ({userMerges.length})</h3>
          <ul className="grid gap-1 text-sm">
            {userMerges.map((m) => (
              <li key={m.userFirmName + m.intoName}>
                {m.userFirmName} → {m.intoName}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
