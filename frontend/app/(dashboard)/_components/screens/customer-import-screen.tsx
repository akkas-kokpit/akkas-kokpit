"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  FileSpreadsheet,
  History,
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
  type CustomerImportLegacyDetails,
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
 *
 * Altta yükleme geçmişi. Bir yüklemeye tıklayınca, yükleme anındaki önizleme
 * ekranının aynısı açılır (kutucuklar, birimler, sekmeli tablolar).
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
  "Cari Kart Kodu",
];

type Tab = "new" | "updated" | "review" | "merges" | "unchanged" | "skipped";
/** preview: yüklemeden önce ("eklenecek"); history: geçmiş kaydı ("eklendi") */
type Mode = "preview" | "history";
type PreviewData = Omit<CustomerImportPreview, "fileName">;

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

const rowsText = (rows: number[]) =>
  rows.length > 4 ? `${rows.slice(0, 4).join(", ")} +${rows.length - 4}` : rows.join(", ");

const firstTab = (p: PreviewData): Tab =>
  p.counts.review ? "review" : p.counts.newFirms ? "new" : p.counts.updatedFirms ? "updated" : "unchanged";

export function CustomerImportScreen() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CustomerImportPreview | null>(null);
  const [result, setResult] = useState<{ importId: number; result: CustomerImportResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [tab, setTab] = useState<Tab>("new");
  const [history, setHistory] = useState<CustomerImportSummary[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  /** Geçmişten açılan yükleme */
  const [viewingId, setViewingId] = useState<number | null>(null);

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
      setTab(firstTab(data));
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
      setResult({ importId: data.importId, result: data.result });
      setPreview(null);
      loadHistory();
    } catch (err) {
      setError(errorText(err, "Aktarım yapılamadı."));
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  if (viewingId !== null) {
    return (
      <HistoryView
        id={viewingId}
        onBack={() => {
          setViewingId(null);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  const c = preview?.counts;
  const nothingToDo = !!c && c.newFirms === 0 && c.updatedFirms === 0 && c.userMerges === 0;
  const last = history?.[0];

  return (
    // Bilgisayarda tek ekran: listeler kendi içinde kayar (pencere çok kısaysa sayfa da)
    <div className="person-card-scale page-fit flex flex-col gap-6 lg:gap-2.5 lg:overflow-y-auto lg:p-px lg:[&>*]:shrink-0">
      <header className="flex flex-col gap-1 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0">
        <h1 className="text-xl font-semibold tracking-tight md:text-[18px]">Cari Aktarımı</h1>
        <p className="text-sm text-muted-foreground">
          Muhasebeden gelen yeni cari listesini yükleyin. Önce ne olacağı gösterilir, onaylayınca kaydedilir.
          Mevcut firmalar silinmez ve pasife alınmaz.
        </p>
        {last && (
          <p className="mt-1 text-xs text-muted-foreground lg:mt-0">
            Son yükleme: <span className="font-medium text-foreground">{formatDateTime(last.createdAt)}</span> ·{" "}
            {last.fileName} · {last.createdBy ?? "Terminal"} · {last.created} yeni, {last.updated} güncellenen
          </p>
        )}
      </header>

      {error && <ErrorNote>{error}</ErrorNote>}

      {/* 1. Dosya */}
      {!result && (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:gap-2 lg:rounded-xl lg:px-4 lg:py-2.5">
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
              fazla birimdeyse tek firma olur, birimleri birlikte tutulur. Firma önce &quot;Cari Kart
              Kodu&quot; ile (birimiyle birlikte) eşleşir; kod kayıtlı değilse vergi no / ünvanla bulunur ve kodu
              kaydedilir. Cari Kart Kodu boş satırlar yüklenmez.
            </p>
          )}
        </section>
      )}

      {/* 2. Önizleme */}
      {preview && c && (
        <>
          <PreviewBody preview={preview} mode="preview" tab={tab} onTab={setTab} />

          <section className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 shadow-sm sm:px-6 lg:bottom-0 lg:z-20 lg:rounded-xl lg:px-4 lg:py-2">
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
            <span className="flex size-10 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
              <CircleCheck className="size-5" aria-hidden />
            </span>
            <div className="flex flex-col">
              <h2 className="text-base font-semibold">Aktarım tamamlandı</h2>
              <span className="text-xs text-muted-foreground">{file?.name}</span>
            </div>
          </div>
          <ul className="grid gap-1 text-sm">
            <li>Yeni eklenen firma: <b>{result.result.created}</b></li>
            <li>
              Güncellenen firma: <b>{result.result.updated}</b>
              {result.result.addedUnits > 0 && ` (${result.result.addedUnits} firmaya yeni birim eklendi)`}
              {result.result.reactivated > 0 && `, ${result.result.reactivated} pasif firma yeniden aktif`}
            </li>
            <li>Zaten kayıtlı, değişmeyen: <b>{result.result.unchanged}</b></li>
            <li>Cari kaydına birleştirilen formdan eklenmiş firma: <b>{result.result.mergedUserFirms}</b></li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button className="h-10 px-4 font-semibold" onClick={() => setViewingId(result.importId)}>
              Ayrıntıları gör
              <ChevronRight aria-hidden />
            </Button>
            <Button variant="outline" className="h-10 px-4" onClick={reset}>
              <Upload aria-hidden />
              Yeni dosya yükle
            </Button>
          </div>
        </section>
      )}

      {!preview && <HistorySection history={history} error={historyError} onOpen={setViewingId} />}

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

/* =================================================================
 * Önizleme gövdesi: yüklemeden önce ve geçmişte aynı ekran
 * ================================================================= */

const LABELS: Record<Mode, Record<Tab, string>> = {
  preview: {
    new: "Yeni firma",
    updated: "Güncellenecek",
    review: "Kontrol edilmeli",
    merges: "Formdan eklenen, birleşecek",
    unchanged: "Zaten kayıtlı",
    skipped: "Atlanan satır",
  },
  history: {
    new: "Eklenen firma",
    updated: "Güncellenen",
    review: "Kontrol edilmeliydi",
    merges: "Formdan eklenen, birleşen",
    unchanged: "Zaten kayıtlıydı",
    skipped: "Atlanan satır",
  },
};

const TAB_TITLES: Record<Mode, Record<Tab, string>> = {
  preview: {
    new: "Yeni eklenecek firmalar",
    updated: "Güncellenecek mevcut firmalar",
    review: "Kontrol edilmeli",
    merges: "Formdan eklenmiş, cari kaydına birleşecek firmalar",
    unchanged: "Zaten kayıtlı, değişiklik yok",
    skipped: "Ünvanı boş olduğu için atlanan satırlar",
  },
  history: {
    new: "Eklenen firmalar",
    updated: "Güncellenen firmalar",
    review: "Yükleme sırasında kontrol edilmesi gereken kayıtlar",
    merges: "Cari kaydına birleşen formdan eklenmiş firmalar",
    unchanged: "Zaten kayıtlıydı, değişiklik yapılmadı",
    skipped: "Ünvanı boş olduğu için atlanan satırlar",
  },
};

function PreviewBody({
  preview,
  mode,
  tab,
  onTab,
}: {
  preview: PreviewData;
  mode: Mode;
  tab: Tab;
  onTab: (tab: Tab) => void;
}) {
  const c = preview.counts;
  const label = LABELS[mode];
  return (
    <>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:gap-2">
        <Stat label={label.new} value={c.newFirms} onClick={() => onTab("new")} active={tab === "new"} />
        <Stat
          label={label.updated}
          hint={c.addedUnits ? `${c.addedUnits} firmaya yeni birim` : undefined}
          value={c.updatedFirms}
          onClick={() => onTab("updated")}
          active={tab === "updated"}
        />
        <Stat
          label={label.review}
          value={c.review}
          tone={c.review ? "warn" : undefined}
          onClick={() => onTab("review")}
          active={tab === "review"}
        />
        <Stat label={label.merges} value={c.userMerges} onClick={() => onTab("merges")} active={tab === "merges"} />
        <Stat label={label.unchanged} value={c.unchanged} onClick={() => onTab("unchanged")} active={tab === "unchanged"} />
        <Stat
          label={label.skipped}
          hint="Ünvanı boş"
          value={c.skippedNoTitle}
          onClick={() => onTab("skipped")}
          active={tab === "skipped"}
        />
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:gap-1.5 lg:rounded-xl lg:px-4 lg:py-2.5">
        <h2 className="text-base font-semibold">Birimler</h2>
        <div className="flex flex-wrap gap-2">
          {preview.units.map((unit) => (
            <span
              key={unit.name}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs",
                unit.isNew ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300" : "border-border bg-muted/40",
              )}
            >
              <span className="font-semibold">{unit.name}</span>
              <span className="text-muted-foreground">{unit.rowCount} satır</span>
              {unit.isNew && <span className="font-semibold">· ilk kez</span>}
            </span>
          ))}
        </div>
        {mode === "preview" && preview.units.some((u) => u.isNew) && (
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
        {c.codeMatched !== undefined && (
          <p className="text-xs text-muted-foreground">
            Cari Kart Kodu ile bulunan firma: <b className="text-foreground">{c.codeMatched}</b>
            {c.newCodes ? (
              <>
                {" "}· {mode === "preview" ? "kaydedilecek" : "kaydedilen"} yeni cari kodu:{" "}
                <b className="text-foreground">{c.newCodes}</b>
              </>
            ) : null}
          </p>
        )}
        {!!c.noCode && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            <p className="font-semibold">
              Cari Kart Kodu boş {c.noCode} satır {mode === "preview" ? "yüklenmeyecek" : "yüklenmedi"}
            </p>
            <p className="mt-0.5">
              {(preview.noCodeRows ?? [])
                .slice(0, 20)
                .map((r) => `${r.row}. satır ${r.title}`)
                .join(" · ")}
              {c.noCode > 20 ? " …" : ""}
            </p>
            <p className="mt-0.5">DİA&apos;da bu carilerin kodunu tamamlayıp listeyi yeniden yükleyin.</p>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:min-h-[280px] lg:shrink! lg:gap-2 lg:overflow-y-auto lg:rounded-xl lg:p-3">
        <PreviewList preview={preview} tab={tab} title={TAB_TITLES[mode][tab]} />
      </section>
    </>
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
        // Bilgisayarda alçak kutu: sayı sağda
        "lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:content-center lg:items-center lg:gap-x-2 lg:gap-y-0 lg:rounded-xl lg:px-3 lg:py-1.5",
        active ? "border-primary ring-1 ring-primary" : "border-border",
        tone === "warn" && "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100/70",
      )}
    >
      <span className="text-2xl font-semibold tabular-nums lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:text-xl">{value.toLocaleString("tr-TR")}</span>
      <span className={cn("text-xs font-medium", !hint && "lg:row-span-2")}>{label}</span>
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
            added ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300" : "bg-muted text-foreground",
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
    <div className="overflow-x-auto lg:relative lg:min-h-0 lg:overflow-y-auto lg:rounded-lg lg:border lg:border-border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground lg:sticky lg:top-0 lg:z-10 lg:bg-secondary">
            {head.map((h) => (
              <th key={h} className="px-2 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&_td]:px-2 [&_td]:py-2 [&_td]:align-top lg:[&_td]:py-1.5">
          {children}
        </tbody>
      </table>
    </div>
  );
}

function PreviewList({ preview, tab, title }: { preview: PreviewData; tab: Tab; title: string }) {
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
        <h2 className="text-base font-semibold">{title}</h2>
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
        <Table head={["Excel satırı", "Kayıtlı firma", "Birimler", "Doldurulan", "Eşleşme"]} empty="Güncellenen firma yok.">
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
        <Table head={["Excel satırı", "Ünvan", "Ne yapıldı"]} empty="Kontrol edilmesi gereken kayıt yok.">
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
        <Table head={["Formdan eklenen firma", "Ekleyen", "Birleştiği cari firma"]} empty="Birleşen firma yok.">
          {preview.userMerges.map((m) => (
            <tr key={m.userFirmId}>
              <td>{m.userFirmName}</td>
              <td className="text-muted-foreground">{m.createdBy ?? "—"}</td>
              <td>
                {m.intoName}
                {m.intoIsNew && <span className="ml-1.5 text-xs text-emerald-700 dark:text-emerald-300">(bu dosyadan)</span>}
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
    <span className="ml-1.5 inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
      <TriangleAlert className="size-3.5" aria-hidden />
      kontrol
    </span>
  );
}

/* =================================================================
 * Geçmiş
 * ================================================================= */

function HistorySection({
  history,
  error,
  onOpen,
}: {
  history: CustomerImportSummary[] | null;
  error: string | null;
  onOpen: (id: number) => void;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:shrink! lg:gap-2 lg:rounded-xl lg:p-3",
        // Liste kısaysa kutu boş yere uzamaz
        (history?.length ?? 0) > 5 && "lg:min-h-[220px]",
      )}
    >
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
        <div className="overflow-x-auto lg:relative lg:min-h-0 lg:overflow-y-auto lg:rounded-lg lg:border lg:border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground lg:sticky lg:top-0 lg:z-10 lg:bg-secondary">
                <th className="px-2 py-2 font-medium">Tarih</th>
                <th className="px-2 py-2 font-medium">Dosya</th>
                <th className="px-2 py-2 font-medium">Yükleyen</th>
                <th className="px-2 py-2 text-right font-medium">Satır</th>
                <th className="px-2 py-2 text-right font-medium">Eklenen</th>
                <th className="px-2 py-2 text-right font-medium">Güncellenen</th>
                <th className="px-2 py-2 text-right font-medium">Birleşen</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {history.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => onOpen(item.id)}
                  className="cursor-pointer border-b last:border-0 hover:bg-muted/40 [&>td]:px-2 [&>td]:py-2.5 lg:[&>td]:py-1.5"
                >
                  <td className="whitespace-nowrap tabular-nums text-muted-foreground">{formatDateTime(item.createdAt)}</td>
                  <td>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(item.id);
                      }}
                      className="text-left font-medium hover:underline"
                    >
                      {item.fileName}
                    </button>
                  </td>
                  <td className="text-muted-foreground">{item.createdBy ?? "Terminal"}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{item.excelRows}</td>
                  <td className="text-right font-semibold tabular-nums">{item.created}</td>
                  <td className="text-right tabular-nums">
                    {item.updated}
                    {item.addedUnits > 0 && (
                      <span className="block text-xs text-muted-foreground">{item.addedUnits} yeni birim</span>
                    )}
                  </td>
                  <td className="text-right tabular-nums">{item.mergedUserFirms}</td>
                  <td>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Geçmişten açılan yükleme: yükleme anındaki önizleme ekranının aynısı */
function HistoryView({ id, onBack }: { id: number; onBack: () => void }) {
  const [detail, setDetail] = useState<CustomerImportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("new");

  useEffect(() => {
    fetchCustomerImport(id)
      .then((data) => {
        setDetail(data);
        if ("version" in data.details) setTab(firstTab(data.details.preview));
      })
      .catch((err) => setError(errorText(err, "Yükleme kaydı açılamadı.")));
  }, [id]);

  return (
    // Bilgisayarda tek ekran: listeler kendi içinde kayar (pencere çok kısaysa sayfa da)
    <div className="person-card-scale page-fit flex flex-col gap-6 lg:gap-2.5 lg:overflow-y-auto lg:p-px lg:[&>*]:shrink-0">
      <header className="flex flex-col gap-1 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Cari Aktarımı
        </button>
        <h1 className="text-xl font-semibold tracking-tight md:text-[18px]">{detail?.fileName ?? "Yükleme"}</h1>
        {detail && (
          <p className="text-sm text-muted-foreground">
            {formatDateTime(detail.createdAt)} · {detail.createdBy ?? "Terminal"}
            {detail.sheetName && ` · ${detail.sheetName} sayfası`} · {detail.excelRows} satır
          </p>
        )}
      </header>

      {error && <ErrorNote>{error}</ErrorNote>}
      {!detail && !error && (
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
          Yükleniyor…
        </div>
      )}

      {detail &&
        ("version" in detail.details ? (
          <PreviewBody preview={detail.details.preview} mode="history" tab={tab} onTab={setTab} />
        ) : (
          <LegacyDetail detail={detail} details={detail.details} />
        ))}
    </div>
  );
}

/** Önizleme saklanmadan önceki kayıtlar: sadece eklenen / güncellenen listesi */
function LegacyDetail({
  detail,
  details,
}: {
  detail: CustomerImportDetail;
  details: CustomerImportLegacyDetails;
}) {
  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <p className="text-sm text-muted-foreground">
        {detail.created} eklenen, {detail.updated} güncellenen, {detail.unchanged} zaten kayıtlı firma.
      </p>
      <div className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Eklenen firmalar ({details.created.length})</h2>
        <Table head={["Firma", "Birimler"]} empty="Yok.">
          {details.created.map((f) => (
            <tr key={f.id}>
              <td>{f.name}</td>
              <td>
                <UnitChips units={f.units} />
              </td>
            </tr>
          ))}
        </Table>
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Güncellenen firmalar ({details.updated.length})</h2>
        <Table head={["Firma", "Eklenen birim", "Doldurulan"]} empty="Yok.">
          {details.updated.map((f) => (
            <tr key={f.id}>
              <td>{f.name}</td>
              <td>
                <UnitChips units={f.addedUnits} added />
              </td>
              <td className="text-xs">
                {[...f.filledFields, ...(f.reactivated ? ["Yeniden aktif"] : [])].join(", ") || "—"}
              </td>
            </tr>
          ))}
        </Table>
      </div>
    </section>
  );
}
